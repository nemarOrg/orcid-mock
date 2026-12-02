// The hosted Worker's creation quotas and request budgets in workerd (Architecture Decision Record
// (ADR) 0015, decision D11, step C3): the creator's hourly quota, the daily and live caps, the burst
// guards, and a tenant's budget per 24-hour window from its creation, each counted by scope in
// `GET /tenants/metrics`. The entry is bundled with wrangler.hosted.toml as a deploy bundles it,
// with its rate-limit bindings as that file declares them unless a test lowers one, and tokens come
// from the test issuer (tests/helpers/oidc-issuer.ts). A test-only setting lowers a cap or the
// budget where the shipped value would take too long to reach; the shipped values are ADR 0015's.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { creatorPseudonym, deriveTenantKeys, tenantDigest } from "../src/hosted/ids";
import {
  BUDGET_WINDOW_MS,
  BudgetRefusals,
  budgetWindow,
  CREATOR_HOURLY_CREATIONS,
  CREATOR_QUOTA_WINDOW_MS,
  nextUtcMidnight,
  retryAfterSeconds,
  SHARED_DAILY_CREATIONS,
  SHARED_LIVE_TENANTS,
  TENANT_DAILY_REQUESTS,
} from "../src/hosted/quotas";
import { readHostedSettings } from "../src/hosted/settings";
import type { BudgetUsage } from "../src/hosted/types";
import { startTestIssuer, TEST_OWNER_ID, type TestIssuer } from "./helpers/oidc-issuer";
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
const HOUR_SECONDS = 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

let workDir: string;
let bundle: string;
let wrangler: WranglerConfig;
let issuer: TestIssuer;
/** Every Worker started here, for the scan of their logs and to stop them. */
const workers: RunningWorker[] = [];
/** Every tenant id this file was handed, which no log line may hold (ADR 0015). */
const issued: string[] = [];

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-quotas-"));
  wrangler = await readWranglerConfig("wrangler.hosted.toml");
  bundle = await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" });
  issuer = await startTestIssuer(AUDIENCE);
});

afterAll(async () => {
  try {
    const logs = workers.flatMap((worker) => worker.logs).join("\n");
    for (const secret of [...issued, OPERATOR_TOKEN, TENANT_ID_KEY]) {
      expect(logs.includes(secret)).toBe(false);
    }
  } finally {
    for (const worker of workers) await worker.stop();
    issuer?.stop();
    await rm(workDir, { recursive: true, force: true });
  }
});

interface StartOptions {
  /** Variables added to the production ones. */
  vars?: Record<string, Json>;
  /** Burst guard limits that replace the shipped ones, by binding name. */
  limits?: Record<string, number>;
  /** A directory for the objects' storage, kept across instances. */
  persistDir?: string;
  /** Bindings to leave out, Durable Object or rate-limit, by name. */
  omit?: string[];
}

/** A Worker with the production bindings, changed as `opts` says. */
async function start(opts: StartOptions = {}): Promise<RunningWorker> {
  const omit = new Set(opts.omit ?? []);
  const kept = <T>(entries: Record<string, T>) =>
    Object.fromEntries(Object.entries(entries).filter(([name]) => !omit.has(name)));
  const vars = opts.vars ?? {};
  const worker = await startWorker({
    bundle,
    compatibilityDate: wrangler.compatibility_date as string,
    workerName: wrangler.name as string,
    durableObjects: kept({
      HOSTED_TENANT: "OrcidMockHostedTenant",
      DIRECTORY: "OrcidMockDirectory",
      LIMITER: "OrcidMockLimiter",
    }),
    ratelimits: kept(rateLimitsOf(wrangler, opts.limits)),
    ...(opts.persistDir === undefined ? {} : { persistDir: opts.persistDir }),
    bindings: {
      ...wrangler.vars,
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      TEST_ONLY_OIDC_ISSUER: issuer.url,
      // The test issuer's owner (ADR 0024); tests/hosted-allowlist.test.ts tests the list.
      ALLOWED_OWNER_IDS: TEST_OWNER_ID,
      ...vars,
    },
    quiet: true,
  });
  workers.push(worker);
  return worker;
}

/** A fresh repository id per call, so that no test meets another's creator quota. */
let nextRepository = 900_000;
const newRepository = () => String(nextRepository++);

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

interface Tenant {
  path: string;
  id: string;
  adminToken: string;
}

/** A creation by `repositoryId`; the answer, with its tenant when it was created. */
async function create(
  worker: RunningWorker,
  repositoryId: string,
  headers: Record<string, string> = {},
): Promise<{ response: WorkerResponse; tenant?: Tenant; body: Record<string, unknown> }> {
  const response = await worker.fetch("/tenants", {
    method: "POST",
    headers: { ...bearer(await issuer.token({ repositoryId })), ...headers },
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (response.status !== 201) return { response, body };
  const path = new URL(body.base_url as string).pathname;
  const id = path.slice("/t/".length);
  issued.push(id, body.admin_token as string);
  return { response, body, tenant: { path, id, adminToken: body.admin_token as string } };
}

async function created(worker: RunningWorker, repositoryId = newRepository()): Promise<Tenant> {
  const { response, tenant } = await create(worker, repositoryId);
  expect(response.status).toBe(201);
  return tenant as Tenant;
}

interface Metrics {
  live_tenants: number;
  creations_today: number;
  refusals_today: Record<string, number>;
}

async function metrics(worker: RunningWorker): Promise<Metrics> {
  const response = await worker.fetch("/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) });
  expect(response.status).toBe(200);
  return (await response.json()) as Metrics;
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

/** The tenant's budget as its object counts it, read by remote procedure call. */
async function budgetOf(worker: RunningWorker, tenant: Tenant): Promise<BudgetUsage | null> {
  const stub = (await worker.objectStub("HOSTED_TENANT", tenant.id)) as {
    budget(): Promise<BudgetUsage | null>;
  };
  return stub.budget();
}

const renew = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/renew`, {
    method: "POST",
    headers: bearer(tenant.adminToken),
  });

const retryAfter = (response: WorkerResponse) => Number(response.headers.get("retry-after"));

/**
 * Waits for the next minute when fewer than 5 seconds of this one are left: the local rate-limit
 * binding counts in windows aligned to the clock, so a test that fills a guard near a minute's end
 * would see it empty halfway.
 */
async function freshMinute(): Promise<void> {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 5_000) await Bun.sleep(left + 100);
}

/** The tables of an object's SQLite file, workerd's own `_cf_` tables left out. */
function tablesOf(file: string): string[] {
  // Read-write, because SQLite cannot open a database in write-ahead-log mode read-only while
  // workerd holds it; only SELECT runs.
  const db = new Database(file, { create: false, readwrite: true });
  try {
    return (
      db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string;
      }>
    )
      .map((row) => row.name)
      .filter((name) => !name.startsWith("_cf_"));
  } finally {
    db.close();
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await Bun.sleep(100);
  }
}

describe("the arithmetic of the quotas", () => {
  test("a budget window runs 24 hours from the creation, whatever the UTC date", () => {
    // Created at 23:30 UTC: the first window ends at 23:30 the next day, not at midnight.
    const created = Date.UTC(2026, 11, 31, 23, 30);
    const atMidnight = Date.UTC(2027, 0, 1, 0, 0, 1);
    expect(budgetWindow(created, atMidnight, DAY_MS)).toEqual({
      index: 0,
      endsMs: created + DAY_MS,
    });
    expect(budgetWindow(created, created + DAY_MS - 1, DAY_MS).index).toBe(0);
    expect(budgetWindow(created, created + DAY_MS, DAY_MS)).toEqual({
      index: 1,
      endsMs: created + 2 * DAY_MS,
    });
  });

  test("Retry-After rounds up to whole seconds, at least 1", () => {
    expect(retryAfterSeconds(10_001, 0)).toBe(11);
    expect(retryAfterSeconds(10_000, 0)).toBe(10);
    expect(retryAfterSeconds(5, 10)).toBe(1);
    expect(nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59))).toBe(Date.UTC(2027, 0, 1));
  });

  test("the isolate's budget refusals last until their window ends", () => {
    const refusals = new BudgetRefusals();
    refusals.remember("a", 2_000, 1_000, 10_000);
    expect(refusals.refusedUntil("a", 1_999)).toBe(2_000);
    expect(refusals.refusedUntil("a", 2_000)).toBeNull();
    expect(refusals.refusedUntil("b", 1_000)).toBeNull();
    // Never past one window from now, whatever the object's answer said (lead-c3-1).
    refusals.remember("c", Number.MAX_SAFE_INTEGER, 1_000, 10_000);
    expect(refusals.refusedUntil("c", 1_000)).toBe(11_000);
  });

  test("a test-only setting may lower a cap, never raise it", () => {
    const base = {
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      OIDC_AUDIENCE: AUDIENCE,
    };
    for (const [name, shipped] of [
      ["TEST_ONLY_DAILY_CREATIONS", SHARED_DAILY_CREATIONS],
      ["TEST_ONLY_LIVE_TENANTS", SHARED_LIVE_TENANTS],
      ["TEST_ONLY_TENANT_DAILY_REQUESTS", TENANT_DAILY_REQUESTS],
      ["TEST_ONLY_BUDGET_WINDOW_SECONDS", BUDGET_WINDOW_MS / 1000],
      ["TEST_ONLY_CREATOR_WINDOW_SECONDS", CREATOR_QUOTA_WINDOW_MS / 1000],
    ] as const) {
      const checked = readHostedSettings({ ...base, [name]: String(shipped + 1) });
      expect(checked.ok).toBe(false);
      expect(checked.ok ? "" : checked.message).toContain(`${name} variable must be`);
    }
  });
});

describe("the creator's hourly quota, at ADR 0015's 10", () => {
  let worker: RunningWorker;
  beforeAll(async () => {
    worker = await start();
  });

  test("an 11th creation within an hour answers 429 with Retry-After, and creates nothing", async () => {
    const repository = newRepository();
    for (let i = 0; i < CREATOR_HOURLY_CREATIONS; i++) await created(worker, repository);
    const before = await metrics(worker);
    const { response, body } = await create(worker, repository);
    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "quota_exceeded", scope: "creator" });
    // Until the oldest of the ten leaves the hour: just under an hour from now.
    expect(retryAfter(response)).toBeGreaterThan(HOUR_SECONDS - 120);
    expect(retryAfter(response)).toBeLessThanOrEqual(HOUR_SECONDS);
    const after = await metrics(worker);
    expect(after.live_tenants).toBe(before.live_tenants);
    expect(after.creations_today).toBe(before.creations_today);
    expect(after.refusals_today["quota_exceeded:creator"]).toBe(
      (before.refusals_today["quota_exceeded:creator"] ?? 0) + 1,
    );

    // No header, address, or location of the request makes it another creator's.
    const spoofed: Array<Record<string, string>> = [
      { "cf-connecting-ip": "198.51.100.7" },
      { "x-forwarded-for": "203.0.113.9" },
      { "cf-ipcountry": "NZ" },
    ];
    for (const headers of spoofed) {
      const again = await create(worker, repository, headers);
      expect(again.response.status).toBe(429);
      expect(again.body).toEqual({ error: "quota_exceeded", scope: "creator" });
    }

    // Another creator still creates.
    await created(worker);
  });
});

describe("the daily and live caps, lowered by test-only settings", () => {
  let worker: RunningWorker;
  beforeAll(async () => {
    worker = await start({
      vars: { TEST_ONLY_DAILY_CREATIONS: "4", TEST_ONLY_LIVE_TENANTS: "2" },
    });
  });

  test("a creation past the live or the daily cap answers 429 with its scope", async () => {
    const first = await created(worker);
    const second = await created(worker);
    const before = await metrics(worker);
    const live = await create(worker, newRepository());
    expect(live.response.status).toBe(429);
    expect(live.body).toEqual({ error: "quota_exceeded", scope: "live" });
    // Until the first live tenant expires, 24 hours from its creation.
    expect(retryAfter(live.response)).toBeGreaterThan(DAY_MS / 1000 - 120);
    expect(retryAfter(live.response)).toBeLessThanOrEqual(DAY_MS / 1000);

    // A deleted tenant frees its place at once.
    await deleteTenant(worker, first);
    const third = await created(worker);
    await deleteTenant(worker, second);
    await created(worker);
    // Four creations today, and two places free: the daily cap refuses the fifth.
    await deleteTenant(worker, third);
    // Not within a few seconds of 00:00 UTC, so that the day cannot change under the request.
    const toMidnight = nextUtcMidnight(Date.now()) - Date.now();
    if (toMidnight < 5_000) await Bun.sleep(toMidnight + 100);
    const t0 = Date.now();
    const daily = await create(worker, newRepository());
    const t1 = Date.now();
    expect(daily.response.status).toBe(429);
    expect(daily.body).toEqual({ error: "quota_exceeded", scope: "daily" });
    expect(retryAfter(daily.response)).toBeLessThanOrEqual(
      retryAfterSeconds(nextUtcMidnight(t0), t0),
    );
    expect(retryAfter(daily.response)).toBeGreaterThanOrEqual(
      retryAfterSeconds(nextUtcMidnight(t1), t1),
    );

    const after = await metrics(worker);
    expect(after.creations_today).toBe(4);
    expect(after.live_tenants).toBe(1);
    expect(after.refusals_today["quota_exceeded:live"]).toBe(
      (before.refusals_today["quota_exceeded:live"] ?? 0) + 1,
    );
    expect(after.refusals_today["quota_exceeded:daily"]).toBe(1);
  });

  test("a creation the caps refuse leaves the creator's quota as it was", async () => {
    // The caps are full for today: each refusal gives the creator's place back, so this
    // creator's eleventh refusal by the daily cap is still the daily cap's, not the hourly quota's.
    const repository = newRepository();
    for (let i = 0; i <= CREATOR_HOURLY_CREATIONS; i++) {
      const { response, body } = await create(worker, repository);
      expect(response.status).toBe(429);
      expect(body).toEqual({ error: "quota_exceeded", scope: "daily" });
    }
  });
});

describe("an expired tenant frees its place", () => {
  test("at once, before any sweep", async () => {
    const worker = await start({
      vars: { TEST_ONLY_LIVE_TENANTS: "1", TEST_ONLY_TENANT_TTL_SECONDS: "2" },
    });
    const tenant = await created(worker);
    expect((await create(worker, newRepository())).body).toEqual({
      error: "quota_exceeded",
      scope: "live",
    });
    await Bun.sleep(2_100);
    expect((await health(worker, tenant)).status).toBe(404);
    await created(worker);
  });
});

describe("the burst guards", () => {
  test("the creation guard counts verified creators only, and answers 429 rate_limited", async () => {
    const worker = await start({ limits: { CREATION_BURST: 2 } });
    const before = await metrics(worker);
    await freshMinute();
    // No token, a value that is not a token, and a token that fails verification: each answers
    // 401 and spends nothing of the guard (the lead's ruling lead-c3-1).
    const unverified: Array<Record<string, string>> = [
      {},
      bearer("not-a-token"),
      bearer("a.b.c"),
      bearer(await issuer.hs256Token("a-shared-secret-that-the-issuer-never-publishes")),
    ];
    for (let round = 0; round < 3; round++) {
      for (const headers of unverified) {
        expect((await worker.fetch("/tenants", { method: "POST", headers })).status).toBe(401);
      }
    }
    await created(worker);
    await created(worker);
    const refused = await create(worker, newRepository());
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "rate_limited" });
    expect(retryAfter(refused.response)).toBe(60);
    const after = await metrics(worker);
    expect(after.refusals_today["rate_limited:creation"]).toBe(
      (before.refusals_today["rate_limited:creation"] ?? 0) + 1,
    );
    // Only the values shaped like a token reach the count of invalid ones.
    expect(after.refusals_today.invalid_token ?? 0).toBe(
      (before.refusals_today.invalid_token ?? 0) + 6,
    );
  });

  test("the tenant guard answers 429 rate_limited per tenant, before the object", async () => {
    const worker = await start({ limits: { TENANT_BURST: 3 } });
    const first = await created(worker);
    const second = await created(worker);
    await freshMinute();
    for (let i = 0; i < 3; i++) expect((await health(worker, first)).status).toBe(200);
    const refused = await health(worker, first);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(retryAfter(refused)).toBe(60);
    // The object never saw it: it counted three requests.
    expect((await budgetOf(worker, first))?.used).toBe(3);
    // A renewal is not exempt from the burst guard (lead-c3-1).
    const renewal = await renew(worker, first);
    expect(renewal.status).toBe(429);
    expect(await renewal.json()).toEqual({ error: "rate_limited" });
    // The guard is keyed by the tenant: another tenant still answers.
    expect((await health(worker, second)).status).toBe(200);
    expect((await metrics(worker)).refusals_today["rate_limited:tenant"]).toBe(2);
  });
});

describe("a tenant's budget, lowered to 50 requests a window of 15 seconds", () => {
  const BUDGET = 50;
  const WINDOW_SECONDS = 15;
  let worker: RunningWorker;
  beforeAll(async () => {
    // TENANT_BURST stays at its shipped 1,200 a minute, above the budget, so the budget answers
    // first (review of PR #147, finding 3).
    worker = await start({
      vars: {
        TEST_ONLY_TENANT_DAILY_REQUESTS: String(BUDGET),
        TEST_ONLY_BUDGET_WINDOW_SECONDS: String(WINDOW_SECONDS),
      },
    });
  });

  test("past its budget a tenant answers 429 budget_exceeded until its window ends", async () => {
    const tenant = await created(worker);
    const other = await created(worker);
    const statuses = await Promise.all(
      Array.from({ length: BUDGET }, () => health(worker, tenant).then((r) => r.status)),
    );
    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(await budgetOf(worker, tenant)).toEqual({ window: 0, used: BUDGET, refused: 0 });

    const refused = await health(worker, tenant);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "budget_exceeded" });
    expect(retryAfter(refused)).toBeGreaterThanOrEqual(1);
    expect(retryAfter(refused)).toBeLessThanOrEqual(WINDOW_SECONDS);
    // The header that tells the Worker when the window ends stays inside.
    expect(refused.headers.get("x-orcid-mock-budget-until")).toBeNull();
    expect((await budgetOf(worker, tenant))?.refused).toBe(1);

    // The isolate remembers the refusal: further requests never reach the object.
    for (let i = 0; i < 5; i++) {
      const again = await health(worker, tenant);
      expect(again.status).toBe(429);
      expect(await again.json()).toEqual({ error: "budget_exceeded" });
      expect(retryAfter(again)).toBeLessThanOrEqual(WINDOW_SECONDS);
    }
    expect(await budgetOf(worker, tenant)).toEqual({ window: 0, used: BUDGET, refused: 1 });
    expect((await metrics(worker)).refusals_today.budget_exceeded).toBe(6);

    // A renewal is exempt from the budget and from the isolate's memory of its refusal, and costs
    // none of it (lead-c3-1).
    for (let i = 0; i < 2; i++) expect((await renew(worker, tenant)).status).toBe(200);
    expect(await budgetOf(worker, tenant)).toEqual({ window: 0, used: BUDGET, refused: 1 });
    // Only an authorized one: without the token, or with another's, a renewal meets the budget in
    // the object, which refuses it and counts the refusal.
    for (const headers of [{}, bearer(other.adminToken)]) {
      const unauthorized = await worker.fetch(`${tenant.path}/__admin/renew`, {
        method: "POST",
        headers,
      });
      expect(unauthorized.status).toBe(429);
      expect(await unauthorized.json()).toEqual({ error: "budget_exceeded" });
    }
    expect(await budgetOf(worker, tenant)).toEqual({ window: 0, used: BUDGET, refused: 3 });
    expect((await renew(worker, tenant)).status).toBe(200);
    // Another tenant has a budget of its own.
    expect((await health(worker, other)).status).toBe(200);

    // The first request of the next window succeeds, and starts its count again.
    await Bun.sleep(retryAfter(refused) * 1000 + 50);
    expect((await health(worker, tenant)).status).toBe(200);
    const next = await budgetOf(worker, tenant);
    expect(next?.window).toBeGreaterThanOrEqual(1);
    expect(next?.used).toBe(1);
  });

  test("each refusal is one structured line with the digest, never the id", async () => {
    const lines = worker.logs.filter((line) => line.includes('"event":"tenant_request_refused"'));
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const line of lines) {
      expect(line).toContain('"reason":"budget_exceeded"');
      expect(line).toMatch(/"tenant":"[0-9a-f]{64}"/);
    }
  });
});

describe("the budget's count across a restart", () => {
  test("is written every 100 requests, so a new instance starts from the last write", async () => {
    const persistDir = join(workDir, "budget-persist");
    const vars = { TEST_ONLY_TENANT_DAILY_REQUESTS: "250" };
    const first = await start({ vars, persistDir });
    const tenant = await created(first);
    for (let i = 0; i < 120; i++) expect((await health(first, tenant)).status).toBe(200);
    await first.stop();
    workers.splice(workers.indexOf(first), 1);

    // The 20 requests after the last write are lost, as ADR 0015 accepts: 100 remain.
    const second = await start({ vars, persistDir });
    expect(await budgetOf(second, tenant)).toEqual({ window: 0, used: 100, refused: 0 });
    for (let i = 0; i < 150; i++) expect((await health(second, tenant)).status).toBe(200);
    const refused = await health(second, tenant);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "budget_exceeded" });
  });
});

describe("the creator's quota window, lowered to 3 seconds", () => {
  test("refuses an 11th creation, takes it once the window passes, then clears its storage", async () => {
    const persistDir = join(workDir, "limiter");
    const worker = await start({ vars: { TEST_ONLY_CREATOR_WINDOW_SECONDS: "3" }, persistDir });
    const repository = newRepository();
    for (let i = 0; i < CREATOR_HOURLY_CREATIONS; i++) await created(worker, repository);
    const refused = await create(worker, repository);
    expect(refused.response.status).toBe(429);
    expect(refused.body).toEqual({ error: "quota_exceeded", scope: "creator" });
    expect(retryAfter(refused.response)).toBeLessThanOrEqual(3);
    await Bun.sleep(retryAfter(refused.response) * 1000 + 100);
    await created(worker, repository);

    // The limiter's alarm empties its storage once the last creation has left the window.
    const creator = await creatorPseudonym(await deriveTenantKeys(TENANT_ID_KEY), repository);
    const objectId = await worker.objectId("LIMITER", creator);
    const file = join(persistDir, `${wrangler.name}-OrcidMockLimiter`, `${objectId}.sqlite`);
    expect(tablesOf(file)).toEqual(["creations"]);
    // workerd may hold the file's lock while the alarm deletes, so a busy read just tries again.
    const emptied = async () => {
      try {
        return tablesOf(file).length === 0;
      } catch (error) {
        if ((error as { code?: string }).code === "SQLITE_BUSY") return false;
        throw error;
      }
    };
    await waitFor(emptied, 10_000);
  });
});

describe("pending registrations", () => {
  test("hold a place under the caps for 5 minutes only", async () => {
    const worker = await start();
    const directory = (await worker.objectStub("DIRECTORY", "directory")) as {
      register(
        row: Record<string, unknown>,
        caps: Record<string, number>,
      ): Promise<{ ok: boolean; scope?: string; retryAtMs?: number }>;
    };
    const row = (char: string, createdMs: number) => ({
      digest: char.repeat(64),
      objectId: char.repeat(64),
      creator: char.repeat(64),
      owner: char.repeat(64),
      pool: false,
      createdMs,
      expiresMs: createdMs + DAY_MS,
    });
    const caps = {
      daily: 300,
      live: 1,
      ownerDaily: 300,
      ownerLive: 300,
      poolDaily: 8,
      poolLive: 2,
    };
    const now = Date.now();
    // A creation that died 6 minutes ago, between registering and confirming: no place.
    expect((await directory.register(row("a", now - 6 * 60 * 1000), caps)).ok).toBe(true);
    // One still under way holds the only live place.
    expect((await directory.register(row("b", now), caps)).ok).toBe(true);
    expect(await directory.register(row("c", now), caps)).toEqual({
      ok: false,
      scope: "live",
      retryAtMs: now + DAY_MS,
    });
  });
});

describe("a missing binding", () => {
  for (const name of ["LIMITER", "CREATION_BURST", "TENANT_BURST"]) {
    test(`${name} answers 500 misconfigured naming it, and reaches no object`, async () => {
      const persistDir = join(workDir, `missing-${name}`);
      const worker = await start({ omit: [name], persistDir });
      const response = await worker.fetch("/tenants", {
        method: "POST",
        headers: bearer(await issuer.token({ repositoryId: newRepository() })),
      });
      expect(response.status).toBe(500);
      const body = (await response.json()) as { error: string; message: string };
      expect(body.error).toBe("misconfigured");
      expect(body.message).toContain(name);
      const stored = await readdir(persistDir).catch(() => [] as string[]);
      for (const entry of stored) {
        const files = await readdir(join(persistDir, entry)).catch(() => [] as string[]);
        // An object's file is named by its 64-hexadecimal id; workerd keeps metadata.sqlite too.
        expect(files.filter((file) => /^[0-9a-f]{64}\.sqlite$/.test(file))).toEqual([]);
      }
    });
  }
});

describe("internal headers", () => {
  test("a forged x-orcid-mock- header never reaches the tenant's object", async () => {
    const worker = await start({ vars: { TEST_ONLY_TENANT_DAILY_REQUESTS: "50" } });
    const tenant = await created(worker);
    const forged = await worker.fetch(`${tenant.path}/__admin/health`, {
      headers: {
        "x-orcid-mock-budget-until": String(Number.MAX_SAFE_INTEGER),
        "X-Orcid-Mock-Anything": "1",
      },
    });
    expect(forged.status).toBe(200);
    expect((await health(worker, tenant)).status).toBe(200);
    await Bun.sleep(200);
    expect(worker.logs.some((line) => line.includes('"event":"internal_header_received"'))).toBe(
      false,
    );
  });
});

describe("a tenant's stored record and count, edited between runs", () => {
  /** Starts a Worker, creates a tenant, stops it, and hands back the tenant and its file. */
  async function stoppedTenant(persistDir: string): Promise<{ tenant: Tenant; file: string }> {
    const first = await start({ persistDir });
    const tenant = await created(first);
    const objectId = await first.objectId("HOSTED_TENANT", tenant.id);
    await first.stop();
    workers.splice(workers.indexOf(first), 1);
    const file = join(persistDir, `${wrangler.name}-OrcidMockHostedTenant`, `${objectId}.sqlite`);
    return { tenant, file };
  }

  function edit(file: string, statement: string, ...values: string[]): void {
    const db = new Database(file, { create: false, readwrite: true });
    try {
      db.query(statement).run(...values);
    } finally {
      db.close();
    }
  }

  test("a record from before the budget reads as ADR 0015's values", async () => {
    const persistDir = join(workDir, "old-record");
    const { tenant, file } = await stoppedTenant(persistDir);
    const db = new Database(file, { create: false, readwrite: true });
    let record: Record<string, unknown>;
    try {
      const row = db.query("SELECT value FROM hosted_tenant WHERE key = 'tenant'").get() as {
        value: string;
      };
      record = JSON.parse(row.value) as Record<string, unknown>;
    } finally {
      db.close();
    }
    expect(record.request_budget).toBe(TENANT_DAILY_REQUESTS);
    delete record.request_budget;
    delete record.budget_window_ms;
    edit(file, "UPDATE hosted_tenant SET value = ? WHERE key = 'tenant'", JSON.stringify(record));

    const second = await start({ persistDir });
    expect((await health(second, tenant)).status).toBe(200);
    expect(await budgetOf(second, tenant)).toEqual({ window: 0, used: 1, refused: 0 });
  });

  test("an unreadable count starts again from zero, and says so", async () => {
    const persistDir = join(workDir, "bad-usage");
    const { tenant, file } = await stoppedTenant(persistDir);
    edit(
      file,
      "INSERT INTO hosted_tenant (key, value) VALUES ('usage', ?) " +
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      "{",
    );

    const second = await start({ persistDir });
    expect((await health(second, tenant)).status).toBe(200);
    expect(await budgetOf(second, tenant)).toEqual({ window: 0, used: 1, refused: 0 });
    const digest = await tenantDigest(tenant.id);
    await waitFor(async () =>
      second.logs.some(
        (line) => line.includes('"event":"budget_unreadable"') && line.includes(digest),
      ),
    );
  });
});
