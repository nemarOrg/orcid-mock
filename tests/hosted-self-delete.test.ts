// A hosted tenant deletes itself in workerd (step C12): `DELETE {base URL}/__admin/tenant` with the
// tenant's own admin token deletes its storage and its registry row at once and frees its live
// place, under its owner's caps or the probe pool's, while every daily creation count stays as it
// was; any other token answers 401. The entry is bundled with wrangler.hosted.toml as a deploy
// bundles it, and tokens come from the test issuer (tests/helpers/oidc-issuer.ts). Test-only
// settings lower the caps so that a full one is quick to reach.
// The deletion writes a tombstone first (step C14): the test-only fault TEST_ONLY_FAIL_SELF_DELETE
// makes the tombstone write fail (nothing changes, and a retry deletes) or the tenant's registry
// calls fail (the tenant answers 404 from then on, and its alarm removes the row once it can).
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { deriveTenantKeys, ownerPseudonym, tenantDigest } from "../src/hosted/ids";
import { PROBE_WORKFLOW_REF } from "../src/hosted/quotas";
import { readHostedSettings, selfDeleteFault } from "../src/hosted/settings";
import { startTestIssuer, type TestIssuer } from "./helpers/oidc-issuer";
import {
  bundleWorker,
  type RunningWorker,
  rateLimitsOf,
  readWranglerConfig,
  startWorker,
  type WorkerResponse,
  type WranglerConfig,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://hosted.example.test";
/** Test values, never real secrets. */
const OPERATOR_TOKEN = "hosted-test-operator-token-0123456789abcdef";
const TENANT_ID_KEY = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const AUDIENCE = "orcid-mock-hosted";
/** Made-up GitHub owner and repository ids, long enough that none turns up in a log by chance. */
const OWNER_A = "9061000013";
const OWNER_B = "9061000025";
const PROBE_REPOSITORY = "9063000017";

let workDir: string;
let bundle: string;
let wrangler: WranglerConfig;
let issuer: TestIssuer;
const workers: RunningWorker[] = [];
/** The lines of the Workers stopped before the end, for the same scan. */
const retired: string[] = [];
/** Every tenant id and admin token this file was handed, which no log line may hold. */
const issued: string[] = [];

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-self-delete-"));
  wrangler = await readWranglerConfig("wrangler.hosted.toml");
  bundle = await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" });
  issuer = await startTestIssuer(AUDIENCE);
});

afterAll(async () => {
  try {
    const logs = [...retired, ...workers.flatMap((worker) => worker.logs)].join("\n");
    for (const secret of [...issued, OPERATOR_TOKEN, TENANT_ID_KEY, OWNER_A, OWNER_B]) {
      expect(logs.includes(secret)).toBe(false);
    }
    expect(logs).toContain('"event":"tenant_deleted"');
  } finally {
    for (const worker of workers) await worker.stop();
    issuer?.stop();
    await rm(workDir, { recursive: true, force: true });
  }
});

/**
 * A Worker with the production bindings, owners A and B allowed, and `vars` added; `limits`
 * replaces burst guard limits by binding name, and `persistDir` keeps the objects' storage.
 */
async function start(
  vars: Record<string, Json> = {},
  opts: { limits?: Record<string, number>; persistDir?: string } = {},
): Promise<RunningWorker> {
  const worker = await startWorker({
    bundle,
    compatibilityDate: wrangler.compatibility_date as string,
    workerName: wrangler.name as string,
    durableObjects: {
      HOSTED_TENANT: "OrcidMockHostedTenant",
      DIRECTORY: "OrcidMockDirectory",
      LIMITER: "OrcidMockLimiter",
    },
    ratelimits: rateLimitsOf(wrangler, opts.limits),
    ...(opts.persistDir === undefined ? {} : { persistDir: opts.persistDir }),
    bindings: {
      ...(wrangler.vars as Record<string, Json>),
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      TEST_ONLY_OIDC_ISSUER: issuer.url,
      ALLOWED_OWNER_IDS: `${OWNER_A},${OWNER_B}`,
      PROBE_REPOSITORY_ID: PROBE_REPOSITORY,
      ...vars,
    },
    quiet: true,
  });
  workers.push(worker);
  return worker;
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

interface Tenant {
  path: string;
  id: string;
  adminToken: string;
}

/** A fresh repository id per creation, so that no test meets the hourly creator quota. */
let nextRepository = 9_062_000_000;

interface Creation {
  ownerId?: string;
  repositoryId?: string;
  workflowRef?: string;
}

async function create(
  worker: RunningWorker,
  opts: Creation = {},
): Promise<{ response: WorkerResponse; body: Record<string, unknown>; tenant?: Tenant }> {
  const token = await issuer.token({
    repositoryId: opts.repositoryId ?? String(nextRepository++),
    ownerId: opts.ownerId ?? OWNER_A,
    ...(opts.workflowRef === undefined ? {} : { workflowRef: opts.workflowRef }),
  });
  const response = await worker.fetch("/tenants", { method: "POST", headers: bearer(token) });
  const body = (await response.json()) as Record<string, unknown>;
  if (response.status !== 201) return { response, body };
  const path = new URL(body.base_url as string).pathname;
  const id = path.slice("/t/".length);
  issued.push(id, body.admin_token as string);
  return { response, body, tenant: { path, id, adminToken: body.admin_token as string } };
}

async function created(worker: RunningWorker, opts: Creation = {}): Promise<Tenant> {
  const { response, body, tenant } = await create(worker, opts);
  expect({ status: response.status, body }).toMatchObject({ status: 201 });
  return tenant as Tenant;
}

/** The tenant's deletion of itself, with `token` (its own admin token unless said otherwise). */
const selfDelete = (worker: RunningWorker, tenant: Tenant, token = tenant.adminToken) =>
  worker.fetch(`${tenant.path}/__admin/tenant`, { method: "DELETE", headers: bearer(token) });

const renew = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/renew`, {
    method: "POST",
    headers: bearer(tenant.adminToken),
  });

const users = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/users`, { headers: bearer(tenant.adminToken) });

interface Metrics {
  live_tenants: number;
  creations_today: number;
  pool_live_tenants: number;
  pool_creations_today: number;
}

async function metrics(worker: RunningWorker): Promise<Metrics> {
  const response = await worker.fetch("/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) });
  expect(response.status).toBe(200);
  return (await response.json()) as Metrics;
}

async function listedDigests(worker: RunningWorker): Promise<string[]> {
  const response = await worker.fetch("/tenants", { headers: bearer(OPERATOR_TOKEN) });
  expect(response.status).toBe(200);
  return ((await response.json()) as { tenants: { digest: string }[] }).tenants.map(
    (row) => row.digest,
  );
}

/** Not within a few seconds of 00:00 UTC, so that the day cannot change under a daily count. */
async function awayFromMidnight(): Promise<void> {
  const toMidnight = 86_400_000 - (Date.now() % 86_400_000);
  if (toMidnight < 10_000) await Bun.sleep(toMidnight + 100);
}

describe("a tenant that deletes itself", () => {
  test("answers 204, then 404; leaves the registry; frees its owner's live place, not a daily one", async () => {
    await awayFromMidnight();
    // Owner A may hold 2 live tenants and make 3 a day.
    const worker = await start({
      TEST_ONLY_OWNER_LIVE_TENANTS: "2",
      TEST_ONLY_OWNER_DAILY_CREATIONS: "3",
    });
    const first = await created(worker);
    const second = await created(worker);
    const full = await create(worker);
    expect(full.response.status).toBe(429);
    expect(full.body).toEqual({ error: "quota_exceeded", scope: "owner_live" });
    const before = await metrics(worker);
    expect(before.live_tenants).toBe(2);

    const deleted = await selfDelete(worker, first);
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");
    expect(deleted.headers.get("cache-control")).toBe("no-store");
    // Its URL answers 404 on every route, and a second deletion with the same token does too.
    expect((await users(worker, first)).status).toBe(404);
    expect((await worker.fetch(`${first.path}/oauth/authorize`)).status).toBe(404);
    expect((await selfDelete(worker, first)).status).toBe(404);
    // The registry no longer lists it, and the other tenant goes on.
    const digests = await listedDigests(worker);
    expect(digests).not.toContain(await tenantDigest(first.id));
    expect(digests).toContain(await tenantDigest(second.id));
    expect((await users(worker, second)).status).toBe(200);

    // The live count fell by one and the day's creations did not.
    const after = await metrics(worker);
    expect(after.live_tenants).toBe(before.live_tenants - 1);
    expect(after.creations_today).toBe(before.creations_today);
    // So owner A creates again, its third of the day; once that one deletes itself too, owner A
    // holds 1 live tenant, under its live cap, and a fourth creation meets its daily cap, which
    // neither deletion lowered.
    const third = await created(worker);
    expect((await selfDelete(worker, third)).status).toBe(204);
    const refused = await create(worker);
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "quota_exceeded", scope: "owner_daily" });
    expect((await metrics(worker)).creations_today).toBe(3);
    expect((await users(worker, second)).status).toBe(200);

    // One line per deletion, with the digest and the owner's pseudonym, never the id.
    const owner = await ownerPseudonym(await deriveTenantKeys(TENANT_ID_KEY), OWNER_A);
    const lines = worker.logs.filter(
      (line) => line.includes('"event":"tenant_deleted"') && line.includes('"by":"tenant"'),
    );
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain(`"tenant":"${await tenantDigest(first.id)}"`);
    expect(lines[0]).toContain(`"owner":"${owner}"`);
  });

  test("another tenant's token and the operator token answer 401, and the tenant lives on", async () => {
    const worker = await start();
    const tenant = await created(worker);
    const other = await created(worker, { ownerId: OWNER_B });
    for (const token of [other.adminToken, OPERATOR_TOKEN, "not-a-token"]) {
      const refused = await selfDelete(worker, tenant, token);
      expect(refused.status).toBe(401);
      expect(await refused.json()).toEqual({ error: "unauthorized" });
      expect(refused.headers.get("www-authenticate")).toBe('Bearer realm="orcid-mock-admin"');
    }
    const anonymous = await worker.fetch(`${tenant.path}/__admin/tenant`, { method: "DELETE" });
    expect(anonymous.status).toBe(401);
    // An Origin other than the service's is the admin gate's 403, as for every admin route.
    const crossOrigin = await worker.fetch(`${tenant.path}/__admin/tenant`, {
      method: "DELETE",
      headers: { ...bearer(tenant.adminToken), origin: "https://elsewhere.example" },
    });
    expect(crossOrigin.status).toBe(403);
    expect((await users(worker, tenant)).status).toBe(200);
    expect((await metrics(worker)).live_tenants).toBe(2);
    // The operator's own deletion, by digest, is unchanged.
    const operator = await worker.fetch(`/tenants/${await tenantDigest(other.id)}`, {
      method: "DELETE",
      headers: bearer(OPERATOR_TOKEN),
    });
    expect(operator.status).toBe(204);
    expect((await users(worker, other)).status).toBe(404);
  });

  test("a probe tenant frees its pool place only, and the pool's day count stays", async () => {
    const worker = await start();
    const probe = { repositoryId: PROBE_REPOSITORY, workflowRef: PROBE_WORKFLOW_REF };
    const first = await created(worker, probe);
    await created(worker, probe);
    expect((await create(worker, probe)).body).toEqual({
      error: "quota_exceeded",
      scope: "pool_live",
    });
    const owners = await created(worker);
    const before = await metrics(worker);
    expect(before.pool_live_tenants).toBe(2);

    expect((await selfDelete(worker, first)).status).toBe(204);
    const after = await metrics(worker);
    expect(after.pool_live_tenants).toBe(1);
    expect(after.live_tenants).toBe(before.live_tenants - 1);
    expect(after.pool_creations_today).toBe(before.pool_creations_today);
    expect(after.creations_today).toBe(before.creations_today);
    // The pool has a place again; the owner's tenant was untouched.
    await created(worker, probe);
    expect((await users(worker, owners)).status).toBe(200);
  });

  test("a tenant that spent its budget can still delete itself, and nothing else gets past it", async () => {
    const worker = await start({ TEST_ONLY_TENANT_DAILY_REQUESTS: "3" });
    const tenant = await created(worker);
    for (let i = 0; i < 3; i++) expect((await users(worker, tenant)).status).toBe(200);
    expect((await users(worker, tenant)).status).toBe(429);
    // A deletion without the token meets the budget, as any other request does.
    expect((await selfDelete(worker, tenant, OPERATOR_TOKEN)).status).toBe(429);
    expect((await selfDelete(worker, tenant)).status).toBe(204);
    expect((await metrics(worker)).live_tenants).toBe(0);
  });

  test("a foreign Host answers the admin gate's 403, and the tenant lives on", async () => {
    const worker = await start();
    const tenant = await created(worker);
    // Under `.test`, because a Worker with a test-only issuer answers 500 to any other host.
    const refused = await worker.fetch(`${tenant.path}/__admin/tenant`, {
      method: "DELETE",
      headers: { ...bearer(tenant.adminToken), host: "evil.example.test" },
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "forbidden_host" });
    expect((await users(worker, tenant)).status).toBe(200);
  });

  test("unauthorized deletions spend the budget like any request", async () => {
    const worker = await start({ TEST_ONLY_TENANT_DAILY_REQUESTS: "3" });
    const tenant = await created(worker);
    for (let i = 0; i < 3; i++) {
      expect((await selfDelete(worker, tenant, OPERATOR_TOKEN)).status).toBe(401);
    }
    expect((await users(worker, tenant)).status).toBe(429);
  });

  test("the tenant's burst guard still refuses a deletion", async () => {
    const worker = await start({}, { limits: { TENANT_BURST: 3 } });
    const tenant = await created(worker);
    for (let i = 0; i < 3; i++) expect((await users(worker, tenant)).status).toBe(200);
    const refused = await selfDelete(worker, tenant);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect((await metrics(worker)).live_tenants).toBe(1);
  });

  test("a renewal queued behind a deletion answers 404 and registers nothing", async () => {
    const worker = await start();
    const tenant = await created(worker);
    // A first renewal makes this isolate remember the tenant's owner, so the next one goes to the
    // object without asking the directory, right behind the deletion, which is sent first.
    expect((await renew(worker, tenant)).status).toBe(200);
    const [deleted, renewed] = await Promise.all([
      selfDelete(worker, tenant),
      renew(worker, tenant),
    ]);
    expect(deleted.status).toBe(204);
    expect(renewed.status).toBe(404);
    expect(await listedDigests(worker)).not.toContain(await tenantDigest(tenant.id));
    expect((await metrics(worker)).live_tenants).toBe(0);
  });

  test("a tenant whose owner was taken off the list can still delete itself", async () => {
    const persistDir = await mkdtemp(join(workDir, "persist-"));
    const before = await start({}, { persistDir });
    const tenant = await created(before);
    await before.stop();
    workers.splice(workers.indexOf(before), 1);
    retired.push(...before.logs);
    const after = await start({ ALLOWED_OWNER_IDS: OWNER_B }, { persistDir });
    // Its renewal is refused for its owner, and its deletion is not.
    expect((await renew(after, tenant)).status).toBe(403);
    expect((await selfDelete(after, tenant)).status).toBe(204);
    expect((await users(after, tenant)).status).toBe(404);
    expect((await metrics(after)).live_tenants).toBe(0);
  });

  test("a tombstone that cannot be written answers 500 and changes nothing; a retry deletes", async () => {
    // The tombstone comes first (step C14): with its write made to fail, the registry row and the
    // tenant are left as they were, so no instance can serve a tenant the registry no longer counts.
    const persistDir = await mkdtemp(join(workDir, "persist-"));
    const failing = await start({ TEST_ONLY_FAIL_SELF_DELETE: "tombstone" }, { persistDir });
    const tenant = await created(failing);
    const digest = await tenantDigest(tenant.id);
    const refused = await selfDelete(failing, tenant);
    expect(refused.status).toBe(500);
    expect(await refused.json()).toEqual({ error: "internal_error" });
    expect(await listedDigests(failing)).toContain(digest);
    expect((await metrics(failing)).live_tenants).toBe(1);
    expect((await users(failing, tenant)).status).toBe(200);
    expect(
      failing.logs.some(
        (line) =>
          line.includes('"event":"tenant_delete_failed"') && line.includes('"step":"tombstone"'),
      ),
    ).toBe(true);
    await failing.stop();
    workers.splice(workers.indexOf(failing), 1);
    retired.push(...failing.logs);

    // With the fault cleared, the same request deletes the tenant whole.
    const cleared = await start({}, { persistDir });
    expect((await users(cleared, tenant)).status).toBe(200);
    expect((await selfDelete(cleared, tenant)).status).toBe(204);
    expect((await users(cleared, tenant)).status).toBe(404);
    expect(await listedDigests(cleared)).not.toContain(digest);
    expect((await metrics(cleared)).live_tenants).toBe(0);
  });

  test("a registry that cannot be told after the tombstone: 404 from then on, and the alarm removes the row", async () => {
    const persistDir = await mkdtemp(join(workDir, "persist-"));
    const failing = await start({ TEST_ONLY_FAIL_SELF_DELETE: "registry" }, { persistDir });
    const tenant = await created(failing);
    const digest = await tenantDigest(tenant.id);
    const refused = await selfDelete(failing, tenant);
    expect(refused.status).toBe(500);
    expect(await refused.json()).toEqual({ error: "internal_error" });
    // The tombstone is written, so the tenant is dead, and a retry finds it gone.
    expect((await users(failing, tenant)).status).toBe(404);
    expect((await selfDelete(failing, tenant)).status).toBe(404);
    // The alarm, set to now by the tombstone, cannot tell the directory either, so the row stays.
    expect(await listedDigests(failing)).toContain(digest);
    await failing.stop();
    workers.splice(workers.indexOf(failing), 1);
    retired.push(...failing.logs);

    // With the fault cleared, a new instance reads the tombstone: still 404, and the alarm, which
    // survived because it told the directory before deleting the storage, removes the row.
    const cleared = await start({}, { persistDir });
    expect((await users(cleared, tenant)).status).toBe(404);
    const deadline = Date.now() + 45_000;
    while ((await listedDigests(cleared)).includes(digest) && Date.now() < deadline) {
      await Bun.sleep(500);
    }
    expect(await listedDigests(cleared)).not.toContain(digest);
    expect((await metrics(cleared)).live_tenants).toBe(0);
    expect((await users(cleared, tenant)).status).toBe(404);
  });

  test("the self-delete fault is a test-only setting, refused outside a test host", () => {
    const base = {
      PUBLIC_BASE_URL: "https://hosted.example.org",
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      OIDC_AUDIENCE: AUDIENCE,
      TEST_ONLY_FAIL_SELF_DELETE: "tombstone",
    };
    const checked = readHostedSettings(base);
    expect(checked.ok ? "" : checked.message).toContain(
      "TEST_ONLY_FAIL_SELF_DELETE is set, but PUBLIC_BASE_URL is not localhost, 127.0.0.1, [::1], or a name under .test",
    );
    expect(selfDeleteFault(base)).toBeNull();
    expect(selfDeleteFault({ ...base, PUBLIC_BASE_URL })).toBe("tombstone");
    expect(
      selfDeleteFault({ ...base, PUBLIC_BASE_URL, TEST_ONLY_FAIL_SELF_DELETE: "registry" }),
    ).toBe("registry");
    for (const value of ["yes", "true", "storage"]) {
      const env = { ...base, PUBLIC_BASE_URL, TEST_ONLY_FAIL_SELF_DELETE: value };
      expect(selfDeleteFault(env)).toBeNull();
      const other = readHostedSettings(env);
      expect(other.ok ? "" : other.message).toContain(
        "TEST_ONLY_FAIL_SELF_DELETE variable must be",
      );
    }
  });
});
