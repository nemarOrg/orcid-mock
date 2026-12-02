// Creation by owner allowlist in workerd (Architecture Decision Record (ADR) 0024, which amends
// ADR 0015): only a token whose `repository_owner_id` is in `ALLOWED_OWNER_IDS` creates, each owner
// within its own caps, with the creation burst guard keyed by the owner; the probe's reserved pool;
// renewal that rechecks the owner; the operator's bulk deletion by owner or creator; and the
// directory written by step C3's code, which directory migration 2 opens. The entry is bundled with
// wrangler.hosted.toml as a deploy bundles it, and tokens come from the test issuer
// (tests/helpers/oidc-issuer.ts). A test-only setting lowers an owner's cap where the shipped value
// would take too long to reach.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import {
  creatorPseudonym,
  deriveTenantKeys,
  ownerPseudonym,
  type TenantKeys,
  tenantDigest,
} from "../src/hosted/ids";
import {
  CREATOR_HOURLY_CREATIONS,
  OWNER_DAILY_CREATIONS,
  OWNER_LIVE_TENANTS,
  POOL_DAILY_CREATIONS,
  POOL_LIVE_TENANTS,
  PROBE_WORKFLOW_REF,
  SHARED_DAILY_CREATIONS,
  SHARED_LIVE_TENANTS,
} from "../src/hosted/quotas";
import { readHostedSettings } from "../src/hosted/settings";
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
const DAY_SECONDS = 24 * 60 * 60;
const HOUR_MS = 60 * 60 * 1000;
/** Made-up GitHub owner ids, long enough that none can turn up in a log line by chance. */
const OWNER_A = "9051000017";
const OWNER_B = "9051000029";
const OUTSIDER = "9059999993";
const PROBE_REPOSITORY = "9053000011";
const ISSUES = "https://github.com/nemarOrg/orcid-mock/issues";
const FIXTURE = join(import.meta.dir, "fixtures", "hosted-directory-v1");

let workDir: string;
let bundle: string;
let wrangler: WranglerConfig;
let issuer: TestIssuer;
let keys: TenantKeys;
/** Every Worker started here, for the scan of their logs and to stop them. */
const workers: RunningWorker[] = [];
/** Every tenant id and admin token this file was handed, which no log line may hold. */
const issued: string[] = [];
/** The tenant ids of the directory written by C3's code, which no log line may hold either. */
const fixtureIds: string[] = [];
/** Every repository id this file created with, which no log line may hold either (ADR 0015). */
const repositories = new Set<string>([PROBE_REPOSITORY]);
/** The lines of the Workers stopped before the end, for the same scan. */
const retiredLogs: string[] = [];

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-allowlist-"));
  wrangler = await readWranglerConfig("wrangler.hosted.toml");
  bundle = await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" });
  issuer = await startTestIssuer(AUDIENCE);
  keys = await deriveTenantKeys(TENANT_ID_KEY);
});

afterAll(async () => {
  try {
    // No log line holds a raw owner id or repository id, only their pseudonyms (ADR 0024), and
    // none holds a tenant id, an admin token, or a secret.
    const logs = [...retiredLogs, ...workers.flatMap((worker) => worker.logs)].join("\n");
    const raw = [OWNER_A, OWNER_B, OUTSIDER, ...repositories];
    const found = raw.filter((id) => logs.includes(id));
    expect(found).toEqual([]);
    for (const secret of [...issued, ...fixtureIds, OPERATOR_TOKEN, TENANT_ID_KEY]) {
      expect(logs.includes(secret)).toBe(false);
    }
    // The scan read something: each tenant handed out was logged by its digest.
    if (issued.length > 0) expect(logs).toContain('"event":"tenant_created"');
  } finally {
    for (const worker of workers) await worker.stop();
    issuer?.stop();
    await rm(workDir, { recursive: true, force: true });
  }
});

interface StartOptions {
  /** Variables added to the production ones; `undefined` removes one. */
  vars?: Record<string, Json | undefined>;
  /** Burst guard limits that replace the shipped ones, by binding name. */
  limits?: Record<string, number>;
  /** A directory for the objects' storage, kept across instances. */
  persistDir?: string;
}

/** A Worker with the production bindings, owners A and B allowed, changed as `opts` says. */
async function start(opts: StartOptions = {}): Promise<RunningWorker> {
  const bindings: Record<string, Json | undefined> = {
    ...wrangler.vars,
    PUBLIC_BASE_URL,
    ADMIN_TOKEN: OPERATOR_TOKEN,
    TENANT_ID_KEY,
    TEST_ONLY_OIDC_ISSUER: issuer.url,
    ALLOWED_OWNER_IDS: `${OWNER_A},${OWNER_B}`,
    ...opts.vars,
  };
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
    bindings: Object.fromEntries(
      Object.entries(bindings).filter((entry): entry is [string, Json] => entry[1] !== undefined),
    ),
    quiet: true,
  });
  workers.push(worker);
  return worker;
}

/** A fresh repository id per call, so that no test meets another's hourly creator quota. */
let nextRepository = 9_052_000_000;
const newRepository = () => {
  const id = String(nextRepository++);
  repositories.add(id);
  return id;
};

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

interface Tenant {
  path: string;
  id: string;
  adminToken: string;
}

interface Creation {
  /** The owner id; owner A unless said otherwise. */
  ownerId?: string;
  repositoryId?: string;
  workflowRef?: string;
  /** Claims to leave out of the token. */
  omit?: string[];
  claims?: Record<string, unknown>;
}

/** A creation; the answer, with its tenant when it was created. */
async function create(
  worker: RunningWorker,
  opts: Creation = {},
): Promise<{ response: WorkerResponse; tenant?: Tenant; body: Record<string, unknown> }> {
  const repositoryId = opts.repositoryId ?? newRepository();
  const token = await issuer.token({
    repositoryId,
    ownerId: opts.ownerId ?? OWNER_A,
    ...(opts.workflowRef === undefined ? {} : { workflowRef: opts.workflowRef }),
    ...(opts.omit === undefined ? {} : { omit: opts.omit }),
    ...(opts.claims === undefined ? {} : { claims: opts.claims }),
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
  const { response, tenant, body } = await create(worker, opts);
  expect({ status: response.status, body }).toMatchObject({ status: 201 });
  return tenant as Tenant;
}

/** The refusal of an owner not on the list (ADR 0024). */
function expectOwnerNotAllowed(response: WorkerResponse, body: Record<string, unknown>): void {
  expect(response.status).toBe(403);
  expect(Object.keys(body).sort()).toEqual(["error", "how_to_ask"]);
  expect(body.error).toBe("owner_not_allowed");
  expect(body.how_to_ask).toContain(ISSUES);
}

interface Metrics {
  live_tenants: number;
  creations_today: number;
  refusals_today: Record<string, number>;
  pool_live_tenants: number;
  pool_creations_today: number;
}

async function metrics(worker: RunningWorker): Promise<Metrics> {
  const response = await worker.fetch("/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) });
  expect(response.status).toBe(200);
  return (await response.json()) as Metrics;
}

interface Listed {
  digest: string;
  creator: string;
  owner: string | null;
  pool: boolean;
  state: string;
}

async function listed(worker: RunningWorker): Promise<Listed[]> {
  const response = await worker.fetch("/tenants", { headers: bearer(OPERATOR_TOKEN) });
  expect(response.status).toBe(200);
  return ((await response.json()) as { tenants: Listed[] }).tenants;
}

async function deleteTenant(worker: RunningWorker, tenant: Tenant): Promise<void> {
  const response = await worker.fetch(`/tenants/${await tenantDigest(tenant.id)}`, {
    method: "DELETE",
    headers: bearer(OPERATOR_TOKEN),
  });
  expect(response.status).toBe(204);
}

const health = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/health`);

const renew = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/renew`, {
    method: "POST",
    headers: bearer(tenant.adminToken),
  });

const retryAfter = (response: WorkerResponse) => Number(response.headers.get("retry-after"));

/**
 * Waits for the next minute when fewer than 15 seconds of this one are left: the local rate-limit
 * binding counts in windows aligned to the clock, so a test that fills a guard near a minute's end
 * would see it empty halfway.
 */
async function freshMinute(): Promise<void> {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 15_000) await Bun.sleep(left + 100);
}

/** Whether any object of a class was ever addressed in a persist directory. */
async function addressed(persistDir: string, className: string): Promise<boolean> {
  const files = await readdir(join(persistDir, `${wrangler.name}-${className}`)).catch(
    () => [] as string[],
  );
  return files.some((file) => /^[0-9a-f]{64}\.sqlite$/.test(file));
}

describe("the settings of the allowlist and the pool", () => {
  const base = {
    PUBLIC_BASE_URL,
    ADMIN_TOKEN: OPERATOR_TOKEN,
    TENANT_ID_KEY,
    OIDC_AUDIENCE: AUDIENCE,
  };

  test("a malformed ALLOWED_OWNER_IDS or PROBE_REPOSITORY_ID is refused, its value not shown", () => {
    for (const [name, value] of [
      ["ALLOWED_OWNER_IDS", "nemarOrg"],
      ["ALLOWED_OWNER_IDS", `${OWNER_A};${OWNER_B}`],
      ["ALLOWED_OWNER_IDS", `${OWNER_A},,${OWNER_B}`],
      ["ALLOWED_OWNER_IDS", `${OWNER_A},`],
      ["ALLOWED_OWNER_IDS", "-1"],
      ["ALLOWED_OWNER_IDS", "1".repeat(21)],
      ["ALLOWED_OWNER_IDS", true],
      ["ALLOWED_OWNER_IDS", [OWNER_A]],
      ["PROBE_REPOSITORY_ID", "orcid-mock"],
      ["PROBE_REPOSITORY_ID", `${PROBE_REPOSITORY},1`],
      ["PROBE_REPOSITORY_ID", 1.5],
    ] as const) {
      const checked = readHostedSettings({ ...base, [name]: value });
      expect({ name, value, ok: checked.ok }).toEqual({ name, value, ok: false });
      const message = checked.ok ? "" : checked.message;
      expect(message).toContain(name);
      if (typeof value === "string" && value !== "") expect(message).not.toContain(value);
    }
  });

  test("a test-only setting may lower an owner's cap, or the cap for everyone, never raise it", () => {
    // ADR 0024's numbers: the global 300 and 100 split into 292 and 98 for everyone, and the
    // probe's pool of 8 and 2; 60 and 20 per owner.
    expect([SHARED_DAILY_CREATIONS, SHARED_LIVE_TENANTS]).toEqual([292, 98]);
    expect([POOL_DAILY_CREATIONS, POOL_LIVE_TENANTS]).toEqual([8, 2]);
    expect([OWNER_DAILY_CREATIONS, OWNER_LIVE_TENANTS]).toEqual([60, 20]);
    for (const [name, shipped] of [
      ["TEST_ONLY_OWNER_DAILY_CREATIONS", OWNER_DAILY_CREATIONS],
      ["TEST_ONLY_OWNER_LIVE_TENANTS", OWNER_LIVE_TENANTS],
      ["TEST_ONLY_DAILY_CREATIONS", SHARED_DAILY_CREATIONS],
      ["TEST_ONLY_LIVE_TENANTS", SHARED_LIVE_TENANTS],
    ] as const) {
      const raised = readHostedSettings({ ...base, [name]: String(shipped + 1) });
      expect(raised.ok).toBe(false);
      expect(raised.ok ? "" : raised.message).toContain(`${name} variable must be`);
      // The shipped value itself passes this check, and the next one, a missing binding, refuses.
      const atShipped = readHostedSettings({ ...base, [name]: String(shipped) });
      expect(atShipped.ok ? "" : atShipped.message).toContain("HOSTED_TENANT");
    }
    // Test-only settings are refused outside a test host, as every other one is.
    const production = readHostedSettings({
      ...base,
      PUBLIC_BASE_URL: "https://hosted.example.org",
      TEST_ONLY_OWNER_LIVE_TENANTS: "1",
    });
    expect(production.ok ? "" : production.message).toContain("TEST_ONLY_OWNER_LIVE_TENANTS");
  });
});

describe("the owner allowlist", () => {
  test("an allowed owner creates; another answers 403 owner_not_allowed before any object or guard", async () => {
    const persistDir = join(workDir, "outsider");
    // A burst guard of 1 a minute: the outsider's refusals must not reach it at all.
    const worker = await start({ persistDir, limits: { CREATION_BURST: 1 } });
    await freshMinute();
    const outsiderRepository = newRepository();
    for (let i = 0; i < 3; i++) {
      const { response, body } = await create(worker, {
        ownerId: OUTSIDER,
        repositoryId: outsiderRepository,
      });
      expectOwnerNotAllowed(response, body);
    }
    // No quota or tenant object was addressed. The directory may be, for the isolate's batch of
    // refusal counts, which every refusal with a verified token joins (src/hosted/refusals.ts).
    for (const className of ["OrcidMockLimiter", "OrcidMockHostedTenant"]) {
      expect({ className, addressed: await addressed(persistDir, className) }).toEqual({
        className,
        addressed: false,
      });
    }
    // Owner A's first creation still has the burst guard's one place.
    const tenant = await created(worker);
    expect((await health(worker, tenant)).status).toBe(200);
    const after = await metrics(worker);
    expect(after.live_tenants).toBe(1);
    expect(after.creations_today).toBe(1);
    expect(after.refusals_today.owner_not_allowed).toBe(3);
    // The refusal's line names the owner by pseudonym.
    const outsider = await ownerPseudonym(keys, OUTSIDER);
    expect(
      worker.logs.filter(
        (line) =>
          line.includes('"event":"tenant_creation_refused"') &&
          line.includes('"reason":"owner_not_allowed"') &&
          line.includes(`"owner":"${outsider}"`),
      ),
    ).toHaveLength(3);
  });

  test("the list is decimal ids separated by commas, with spaces or leading zeros, or a number", async () => {
    const spaced = await start({ vars: { ALLOWED_OWNER_IDS: ` 00${OWNER_B} ,${OWNER_A} ` } });
    await created(spaced);
    await created(spaced, { ownerId: OWNER_B });
    const outsider = await create(spaced, { ownerId: OUTSIDER });
    expectOwnerNotAllowed(outsider.response, outsider.body);
    // A [vars] entry written without quotes arrives as a number.
    const numeric = await start({ vars: { ALLOWED_OWNER_IDS: Number(OWNER_B) } });
    await created(numeric, { ownerId: OWNER_B });
    const other = await create(numeric);
    expectOwnerNotAllowed(other.response, other.body);
  });

  test("a token without a decimal repository_owner_id answers 401 and counts as invalid", async () => {
    const worker = await start();
    const cases: Array<[string, Creation]> = [
      ["no repository_owner_id", { omit: ["repository_owner_id"] }],
      ["a repository_owner_id that is not decimal", { ownerId: "12ab" }],
      ["a negative one", { ownerId: "-1" }],
      ["an empty one", { ownerId: "" }],
      ["a fraction", { claims: { repository_owner_id: 1.5 } }],
      ["a list", { claims: { repository_owner_id: [OWNER_A] } }],
      ["one of 21 digits", { ownerId: "1".repeat(21) }],
    ];
    for (const [name, opts] of cases) {
      const { response, body } = await create(worker, opts);
      expect({ name, status: response.status, body }).toEqual({
        name,
        status: 401,
        body: { error: "invalid_token" },
      });
      expect(response.headers.get("www-authenticate")).toStartWith("Bearer");
    }
    // A number that is a whole decimal id is the same owner as its string.
    await created(worker, { claims: { repository_owner_id: Number(OWNER_A) } });
    const after = await metrics(worker);
    expect(after.refusals_today.invalid_token).toBe(cases.length);
    expect(after.live_tenants).toBe(1);
  });

  for (const [name, value] of [
    ["empty", ""],
    ["unset", undefined],
  ] as const) {
    test(`with ALLOWED_OWNER_IDS ${name}, every creation answers 403`, async () => {
      const worker = await start({ vars: { ALLOWED_OWNER_IDS: value } });
      for (const ownerId of [OWNER_A, OWNER_B, OUTSIDER]) {
        const { response, body } = await create(worker, { ownerId });
        expectOwnerNotAllowed(response, body);
      }
      expect((await metrics(worker)).live_tenants).toBe(0);
    });
  }
});

describe("the creation burst guard, keyed by owner (finding M1)", () => {
  test("owner A's 61st creation in a minute is refused, while owner B's first succeeds", async () => {
    // Owner A's tenants stop at one, so the 60 cost little; each still spends the guard, which
    // comes before the caps.
    const worker = await start({ vars: { TEST_ONLY_OWNER_LIVE_TENANTS: "1" } });
    await freshMinute();
    const repository = newRepository();
    const statuses: number[] = [];
    for (let i = 0; i < 60; i++) {
      statuses.push((await create(worker, { repositoryId: repository })).response.status);
    }
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 429)).toHaveLength(59);
    const refused = await create(worker, { repositoryId: repository });
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "rate_limited" });
    expect(retryAfter(refused.response)).toBe(60);
    await created(worker, { ownerId: OWNER_B });
    const after = await metrics(worker);
    expect(after.refusals_today["rate_limited:creation"]).toBe(1);
    expect(after.refusals_today["quota_exceeded:owner_live"]).toBe(59);
  });
});

describe("an owner's own caps", () => {
  test(`an owner's 21st live tenant answers 429 owner_live, at ADR 0024's ${OWNER_LIVE_TENANTS}`, async () => {
    const worker = await start();
    const tenants: Tenant[] = [];
    for (let i = 0; i < OWNER_LIVE_TENANTS; i++) tenants.push(await created(worker));
    const refused = await create(worker);
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "quota_exceeded", scope: "owner_live" });
    // Until the owner's first live tenant expires, 24 hours from its creation.
    expect(retryAfter(refused.response)).toBeGreaterThan(DAY_SECONDS - 120);
    expect(retryAfter(refused.response)).toBeLessThanOrEqual(DAY_SECONDS);
    // Another owner still creates, and a deleted tenant frees the owner's place at once.
    await created(worker, { ownerId: OWNER_B });
    await deleteTenant(worker, tenants[0] as Tenant);
    await created(worker);
    const after = await metrics(worker);
    expect(after.live_tenants).toBe(OWNER_LIVE_TENANTS + 1);
    expect(after.refusals_today["quota_exceeded:owner_live"]).toBe(1);
    // The refusal's line carries the scope and the owner's pseudonym.
    const owner = await ownerPseudonym(keys, OWNER_A);
    expect(
      worker.logs.some(
        (line) =>
          line.includes('"event":"tenant_creation_refused"') &&
          line.includes('"scope":"owner_live"') &&
          line.includes(`"owner":"${owner}"`),
      ),
    ).toBe(true);
  });

  test("an owner's creation past its daily cap answers 429 owner_daily, lowered to 3", async () => {
    const worker = await start({ vars: { TEST_ONLY_OWNER_DAILY_CREATIONS: "3" } });
    for (let i = 0; i < 3; i++) await deleteTenant(worker, await created(worker));
    // Not within a few seconds of 00:00 UTC, so that the day cannot change under the request.
    const toMidnight = 86_400_000 - (Date.now() % 86_400_000);
    if (toMidnight < 5_000) await Bun.sleep(toMidnight + 100);
    const refused = await create(worker);
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "quota_exceeded", scope: "owner_daily" });
    expect(retryAfter(refused.response)).toBeLessThanOrEqual(Math.ceil(toMidnight / 1000));
    // Deleting the owner's tenants freed no daily place; another owner's day is its own.
    await created(worker, { ownerId: OWNER_B });
    const after = await metrics(worker);
    expect(after.creations_today).toBe(4);
    expect(after.refusals_today["quota_exceeded:owner_daily"]).toBe(1);
  });
});

describe("the probe's reserved pool", () => {
  test("only the probe repository's exact workflow on main uses it, while its owner's caps are full", async () => {
    // Owner A's cap and the cap for everyone are both one live tenant, and A fills them.
    const worker = await start({
      vars: {
        ALLOWED_OWNER_IDS: OWNER_A,
        PROBE_REPOSITORY_ID: PROBE_REPOSITORY,
        TEST_ONLY_OWNER_LIVE_TENANTS: "1",
        TEST_ONLY_LIVE_TENANTS: "1",
      },
    });
    await created(worker);
    const probe = { repositoryId: PROBE_REPOSITORY, workflowRef: PROBE_WORKFLOW_REF };
    expect(PROBE_WORKFLOW_REF).toBe(
      "nemarOrg/orcid-mock/.github/workflows/probe-hosted.yml@refs/heads/main",
    );
    // Anything else from that repository, and the probe's workflow from another, meets A's caps.
    for (const [name, opts] of [
      [
        "another workflow",
        { ...probe, workflowRef: "nemarOrg/orcid-mock/.github/workflows/ci.yml@refs/heads/main" },
      ],
      [
        "the probe's workflow on another branch",
        {
          ...probe,
          workflowRef:
            "nemarOrg/orcid-mock/.github/workflows/probe-hosted.yml@refs/heads/feature/issue-137-epic-hosted",
        },
      ],
      [
        "the probe's workflow on a tag",
        {
          ...probe,
          workflowRef: "nemarOrg/orcid-mock/.github/workflows/probe-hosted.yml@refs/tags/v1.2.0",
        },
      ],
      ["the probe's workflow ref in another repository", { workflowRef: PROBE_WORKFLOW_REF }],
      ["no workflow_ref", { ...probe, omit: ["workflow_ref"] }],
      [
        "the probe's workflow ref in another case",
        { ...probe, workflowRef: PROBE_WORKFLOW_REF.toLowerCase() },
      ],
    ] as Array<[string, Creation]>) {
      const { response, body } = await create(worker, opts);
      expect({ name, status: response.status, body }).toEqual({
        name,
        status: 429,
        body: { error: "quota_exceeded", scope: "owner_live" },
      });
    }
    // The probe's owner must still be allowed.
    const outsider = await create(worker, { ...probe, ownerId: OUTSIDER });
    expectOwnerNotAllowed(outsider.response, outsider.body);

    // The probe's own creations use the pool: 2 live.
    const first = await created(worker, probe);
    const second = await created(worker, probe);
    const full = await create(worker, probe);
    expect(full.response.status).toBe(429);
    expect(full.body).toEqual({ error: "quota_exceeded", scope: "pool_live" });
    const rows = await listed(worker);
    expect(rows.filter((row) => row.pool)).toHaveLength(2);
    expect(rows.every((row) => row.owner === rows[0]?.owner)).toBe(true);
    let counts = await metrics(worker);
    expect(counts.live_tenants).toBe(3);
    expect(counts.pool_live_tenants).toBe(2);
    expect(counts.pool_creations_today).toBe(2);

    // And 8 a day: each deletion frees a live place, never a daily one.
    await deleteTenant(worker, first);
    await deleteTenant(worker, second);
    for (let i = 2; i < POOL_DAILY_CREATIONS; i++) {
      await deleteTenant(worker, await created(worker, probe));
    }
    const daily = await create(worker, probe);
    expect(daily.response.status).toBe(429);
    expect(daily.body).toEqual({ error: "quota_exceeded", scope: "pool_daily" });
    counts = await metrics(worker);
    expect(counts.pool_creations_today).toBe(POOL_DAILY_CREATIONS);
    expect(counts.pool_live_tenants).toBe(0);
    expect(counts.creations_today).toBe(1 + POOL_DAILY_CREATIONS);
    expect(counts.refusals_today["quota_exceeded:pool_live"]).toBe(1);
    expect(counts.refusals_today["quota_exceeded:pool_daily"]).toBe(1);
  });

  const probe = { repositoryId: PROBE_REPOSITORY, workflowRef: PROBE_WORKFLOW_REF };

  test("a full pool answers 429 pool_live and never falls back to its owner's caps", async () => {
    const worker = await start({ vars: { PROBE_REPOSITORY_ID: PROBE_REPOSITORY } });
    await created(worker, probe);
    await created(worker, probe);
    const full = await create(worker, probe);
    expect(full.response.status).toBe(429);
    expect(full.body).toEqual({ error: "quota_exceeded", scope: "pool_live" });
    // The owner has room of its own, which the probe's workflow never uses.
    await created(worker);
    expect((await metrics(worker)).pool_live_tenants).toBe(2);
  });

  test("a pool tenant lives 1 hour, and no renewal moves it further", async () => {
    const worker = await start({ vars: { PROBE_REPOSITORY_ID: PROBE_REPOSITORY } });
    const before = Date.now();
    const { body, tenant } = await create(worker, probe);
    const expires = Date.parse(body.expires_at as string);
    expect(expires).toBeGreaterThanOrEqual(before + HOUR_MS);
    expect(expires).toBeLessThanOrEqual(Date.now() + HOUR_MS);
    const renewed = await renew(worker, tenant as Tenant);
    expect(renewed.status).toBe(200);
    expect(await renewed.json()).toEqual({
      expires_at: new Date(expires).toISOString(),
      max_lifetime_reached: true,
    });
    // Any other tenant still lives 24 hours.
    const other = await create(worker);
    expect(Date.parse(other.body.expires_at as string)).toBeGreaterThan(Date.now() + 23 * HOUR_MS);
  });

  test("with the clock moved, 4 pool tenants 6 hours apart each find a place, and a third within an hour does not", async () => {
    const worker = await start();
    const directory = (await worker.objectStub("DIRECTORY", "directory")) as {
      register(
        row: Record<string, unknown>,
        caps: Record<string, number>,
      ): Promise<{ ok: boolean; scope?: string }>;
      confirmed(digest: string): Promise<boolean>;
    };
    const caps = {
      daily: SHARED_DAILY_CREATIONS,
      live: SHARED_LIVE_TENANTS,
      ownerDaily: OWNER_DAILY_CREATIONS,
      ownerLive: OWNER_LIVE_TENANTS,
      poolDaily: POOL_DAILY_CREATIONS,
      poolLive: POOL_LIVE_TENANTS,
    };
    let next = 1;
    // A pool row as the Worker registers one: 1 hour from its creation to its expiry.
    const poolRow = (createdMs: number) => {
      const digest = (next++).toString(16).padStart(64, "0");
      return {
        digest,
        objectId: digest,
        creator: "c".repeat(64),
        owner: "d".repeat(64),
        pool: true,
        createdMs,
        expiresMs: createdMs + HOUR_MS,
      };
    };
    const now = Date.now();
    for (const hoursAgo of [18, 12, 6, 0]) {
      const row = poolRow(now - hoursAgo * HOUR_MS);
      expect({ hoursAgo, ...(await directory.register(row, caps)) }).toEqual({
        hoursAgo,
        ok: true,
      });
      expect(await directory.confirmed(row.digest)).toBe(true);
    }
    const second = poolRow(now + 60_000);
    expect((await directory.register(second, caps)).ok).toBe(true);
    expect(await directory.confirmed(second.digest)).toBe(true);
    expect(await directory.register(poolRow(now + 120_000), caps)).toMatchObject({
      ok: false,
      scope: "pool_live",
    });
  });

  test("the pool's own burst key: the owner's flood does not block the probe", async () => {
    const worker = await start({
      vars: { PROBE_REPOSITORY_ID: PROBE_REPOSITORY },
      limits: { CREATION_BURST: 2 },
    });
    await freshMinute();
    await created(worker);
    await created(worker);
    const flooded = await create(worker);
    expect(flooded.response.status).toBe(429);
    expect(flooded.body).toEqual({ error: "rate_limited" });
    // The probe belongs to the same owner, and still creates.
    await created(worker, probe);
  });

  test("a pool creation skips the creator's hourly quota, which other workflows used up", async () => {
    const worker = await start({ vars: { PROBE_REPOSITORY_ID: PROBE_REPOSITORY } });
    const other = {
      repositoryId: PROBE_REPOSITORY,
      workflowRef: "nemarOrg/orcid-mock/.github/workflows/deploy-hosted.yml@refs/heads/main",
    };
    for (let i = 0; i < CREATOR_HOURLY_CREATIONS; i++) await created(worker, other);
    const spent = await create(worker, other);
    expect(spent.response.status).toBe(429);
    expect(spent.body).toEqual({ error: "quota_exceeded", scope: "creator" });
    await created(worker, probe);
    expect((await metrics(worker)).pool_live_tenants).toBe(1);
  });

  test("without PROBE_REPOSITORY_ID nothing uses the pool", async () => {
    const worker = await start({ vars: { TEST_ONLY_OWNER_LIVE_TENANTS: "1" } });
    await created(worker);
    const { response, body } = await create(worker, {
      repositoryId: PROBE_REPOSITORY,
      workflowRef: PROBE_WORKFLOW_REF,
    });
    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "quota_exceeded", scope: "owner_live" });
    expect((await metrics(worker)).pool_live_tenants).toBe(0);
  });
});

describe("renewal (finding L2)", () => {
  test("answers 403 once the tenant's owner leaves the list, and the tenant lives on", async () => {
    const persistDir = join(workDir, "renewal");
    const before = await start({ persistDir });
    const leaving = await created(before);
    const staying = await created(before, { ownerId: OWNER_B });
    expect((await renew(before, leaving)).status).toBe(200);
    await before.stop();
    workers.splice(workers.indexOf(before), 1);
    retiredLogs.push(...before.logs);

    // The next deploy allows owner B only.
    const after = await start({ persistDir, vars: { ALLOWED_OWNER_IDS: OWNER_B } });
    for (let i = 0; i < 2; i++) {
      const refused = await renew(after, leaving);
      expectOwnerNotAllowed(refused, (await refused.json()) as Record<string, unknown>);
      // The object's word to the entry stays inside.
      expect(refused.headers.get("x-orcid-mock-owner-refused")).toBeNull();
    }
    // A client cannot speak for the entry: the decision it sends is dropped, and the entry's own
    // goes in its place, either way.
    const forged = await after.fetch(`${leaving.path}/__admin/renew`, {
      method: "POST",
      headers: { ...bearer(leaving.adminToken), "x-orcid-mock-owner-allowed": "true" },
    });
    expectOwnerNotAllowed(forged, (await forged.json()) as Record<string, unknown>);
    const forgedNo = await after.fetch(`${staying.path}/__admin/renew`, {
      method: "POST",
      headers: { ...bearer(staying.adminToken), "X-Orcid-Mock-Owner-Allowed": "false" },
    });
    expect(forgedNo.status).toBe(200);
    // Without the tenant's own admin token, a renewal meets the admin gate first, answers 401,
    // learns nothing of the owner, and is not counted as the owner's (the lead's ruling
    // lead-c10-2).
    for (const headers of [{}, bearer(staying.adminToken), bearer("not-the-admin-token")]) {
      const unauthorized = await after.fetch(`${leaving.path}/__admin/renew`, {
        method: "POST",
        headers,
      });
      expect(unauthorized.status).toBe(401);
      expect(await unauthorized.json()).toEqual({ error: "unauthorized" });
    }
    // The tenant itself is untouched, and expires on its own schedule.
    expect((await health(after, leaving)).status).toBe(200);
    const users = await after.fetch(`${leaving.path}/__admin/users`, {
      headers: bearer(leaving.adminToken),
    });
    expect(users.status).toBe(200);
    expect((await renew(after, staying)).status).toBe(200);
    expect((await metrics(after)).refusals_today["owner_not_allowed:renewal"]).toBe(3);
    expect(after.logs.some((line) => line.includes('"event":"internal_header_received"'))).toBe(
      false,
    );
    const digest = await tenantDigest(leaving.id);
    const owner = await ownerPseudonym(keys, OWNER_A);
    expect(
      after.logs.filter(
        (line) =>
          line.includes('"event":"tenant_renewal_refused"') &&
          line.includes(`"tenant":"${digest}"`) &&
          line.includes(`"owner":"${owner}"`),
      ),
    ).toHaveLength(3);
  });

  test("an authenticated renewal of a row with no owner, written before migration 2, answers 403", async () => {
    const persistDir = join(workDir, "renewal-ownerless");
    const first = await start({ persistDir });
    const tenant = await created(first);
    const directoryFile = join(
      persistDir,
      `${wrangler.name}-OrcidMockDirectory`,
      `${await first.objectId("DIRECTORY", "directory")}.sqlite`,
    );
    await first.stop();
    workers.splice(workers.indexOf(first), 1);
    retiredLogs.push(...first.logs);
    const db = new Database(directoryFile, { create: false, readwrite: true });
    try {
      db.query("UPDATE tenants SET owner = NULL").run();
    } finally {
      db.close();
    }
    const second = await start({ persistDir });
    const refused = await renew(second, tenant);
    expectOwnerNotAllowed(refused, (await refused.json()) as Record<string, unknown>);
    const anonymous = await second.fetch(`${tenant.path}/__admin/renew`, { method: "POST" });
    expect(anonymous.status).toBe(401);
  });
});

describe("the operator's bulk deletion", () => {
  test("DELETE /tenants?owner= and ?creator= delete every matching tenant and answer the count", async () => {
    const worker = await start();
    const shared = newRepository();
    const ofA = [
      await created(worker, { repositoryId: shared }),
      await created(worker, { repositoryId: shared }),
      await created(worker),
    ];
    const ofB = [
      await created(worker, { ownerId: OWNER_B }),
      await created(worker, { ownerId: OWNER_B }),
    ];
    const operator = (query: string, token = OPERATOR_TOKEN) =>
      worker.fetch(`/tenants${query}`, { method: "DELETE", headers: bearer(token) });

    // Only the operator, and only one well-formed pseudonym, by owner or by creator.
    const owner = await ownerPseudonym(keys, OWNER_A);
    expect((await operator(`?owner=${owner}`, ofB[0]?.adminToken)).status).toBe(401);
    for (const query of [
      "",
      "?",
      "?owner=",
      `?owner=${owner.toUpperCase()}`,
      `?owner=${owner.slice(1)}`,
      `?owner=${owner}&creator=${owner}`,
      `?owner=${owner}&owner=${owner}`,
      `?owner=${owner}&extra=1`,
      `?tenant=${owner}`,
    ]) {
      const response = await operator(query);
      expect({ query, status: response.status }).toEqual({ query, status: 400 });
      expect(((await response.json()) as { error: string }).error).toBe("invalid_request");
    }
    // The operator endpoints keep ADR 0009's Origin and Host rules. The foreign host is under
    // `.test`, because this Worker runs with a test-only issuer, which answers 500 to any request
    // whose host is not a test host before the admin gate is reached.
    const foreignOrigin = await worker.fetch(`/tenants?owner=${owner}`, {
      method: "DELETE",
      headers: { ...bearer(OPERATOR_TOKEN), origin: "https://evil.example" },
    });
    expect(foreignOrigin.status).toBe(403);
    expect(await foreignOrigin.json()).toEqual({ error: "forbidden_origin" });
    const foreignHost = await worker.fetch(`/tenants?owner=${owner}`, {
      method: "DELETE",
      headers: { ...bearer(OPERATOR_TOKEN), host: "evil.example.test" },
    });
    expect(foreignHost.status).toBe(403);
    expect(await foreignHost.json()).toEqual({ error: "forbidden_host" });
    expect((await listed(worker)).length).toBe(5);

    // By owner: all three of A's, whatever their repository.
    const byOwner = await operator(`?owner=${owner}`);
    expect(byOwner.status).toBe(200);
    expect(await byOwner.json()).toEqual({ deleted: 3 });
    for (const tenant of ofA) expect((await health(worker, tenant)).status).toBe(404);
    for (const tenant of ofB) expect((await health(worker, tenant)).status).toBe(200);

    // By creator: one of B's repositories; a pseudonym that matches nothing deletes nothing.
    const rows = await listed(worker);
    expect(rows).toHaveLength(2);
    const creator = rows[0]?.creator as string;
    expect(await (await operator(`?creator=${creator}`)).json()).toEqual({ deleted: 1 });
    expect(await (await operator(`?creator=${"0".repeat(64)}`)).json()).toEqual({ deleted: 0 });
    expect(await listed(worker)).toHaveLength(1);
    expect((await metrics(worker)).live_tenants).toBe(1);
    // Each deletion is its own line, by digest and pseudonyms.
    expect(worker.logs.filter((line) => line.includes('"event":"tenant_deleted"'))).toHaveLength(4);
  });
});

describe("the registry", () => {
  test("lists each tenant's owner pseudonym, never an owner id", async () => {
    const worker = await start();
    const repository = newRepository();
    await created(worker, { repositoryId: repository });
    const [row] = await listed(worker);
    expect(row?.owner).toBe(await ownerPseudonym(keys, OWNER_A));
    expect(row?.creator).toBe(await creatorPseudonym(keys, repository));
    expect(row?.pool).toBe(false);
    // The owner key is its own: the same decimal id gives another pseudonym as a repository.
    expect(await ownerPseudonym(keys, repository)).not.toBe(row?.creator);
  });
});

describe("a directory written by the C3 code", () => {
  interface Expected {
    tenant_ids: string[];
    tenant_digests: string[];
    registry: Array<{ digest: string; creator: string }>;
    metrics: { creations_today: number };
  }

  test("opens at schema version 2, and its rows count against no owner", async () => {
    const expected = (await Bun.file(join(FIXTURE, "expected.json")).json()) as Expected;
    fixtureIds.push(...expected.tenant_ids);
    const persistDir = join(workDir, "directory-v1");
    await cp(join(FIXTURE, "storage"), persistDir, { recursive: true });
    const folder = join(persistDir, `${wrangler.name}-OrcidMockDirectory`);
    const [file] = (await readdir(folder)).filter((name) => /^[0-9a-f]{64}\.sqlite$/.test(name));
    const database = join(folder, file as string);
    // The rows were live and the counts were today's when C3's code wrote them; they are moved to
    // now, with nothing else changed, so that they count today.
    const now = Date.now();
    const db = new Database(database, { create: false, readwrite: true });
    try {
      const version = db
        .query("SELECT value FROM directory_meta WHERE key = 'schema_version'")
        .get() as { value: string };
      expect(version.value).toBe("1");
      db.query("UPDATE tenants SET created_ms = ?, expires_ms = ?").run(
        now - 60_000,
        now + DAY_SECONDS * 1000 - 60_000,
      );
      db.query("UPDATE counts SET day = ?").run(new Date(now).toISOString().slice(0, 10));
    } finally {
      db.close();
    }

    // One live place for owner A, and three for everyone, of which C3's rows hold two.
    const worker = await start({
      persistDir,
      vars: { TEST_ONLY_OWNER_LIVE_TENANTS: "1", TEST_ONLY_LIVE_TENANTS: "3" },
    });
    const rows = await listed(worker);
    expect(rows.map((row) => row.digest).sort()).toEqual([...expected.tenant_digests].sort());
    for (const row of rows) {
      expect(row).toMatchObject({ owner: null, pool: false, state: "live" });
    }
    expect(rows.map((row) => row.creator)).toEqual(expected.registry.map((row) => row.creator));
    const migrated = new Database(database, { create: false, readwrite: true });
    try {
      expect(
        migrated.query("SELECT value FROM directory_meta WHERE key = 'schema_version'").get(),
      ).toEqual({ value: "2" });
    } finally {
      migrated.close();
    }

    // C3's rows count against no owner: A still creates its one, and only then meets its cap.
    await created(worker);
    const own = await create(worker);
    expect(own.body).toEqual({ error: "quota_exceeded", scope: "owner_live" });
    // But they count for everyone: B finds the three places taken.
    const shared = await create(worker, { ownerId: OWNER_B });
    expect(shared.body).toEqual({ error: "quota_exceeded", scope: "live" });
    const counts = await metrics(worker);
    expect(counts.live_tenants).toBe(3);
    expect(counts.creations_today).toBe(expected.metrics.creations_today + 1);

    // C3's tenants have no object here, so a renewal finds nothing (the test above renews a row
    // with no owner whose tenant exists).
    const renewal = await worker.fetch(`/t/${expected.tenant_ids[0]}/__admin/renew`, {
      method: "POST",
    });
    expect(renewal.status).toBe(404);
    // The operator still finds C3's rows by their creator.
    const deleted = await worker.fetch(`/tenants?creator=${expected.registry[0]?.creator}`, {
      method: "DELETE",
      headers: bearer(OPERATOR_TOKEN),
    });
    expect(await deleted.json()).toEqual({ deleted: 2 });
    expect((await metrics(worker)).live_tenants).toBe(1);
  });
});
