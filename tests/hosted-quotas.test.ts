// The hosted Worker's creation quotas and request budgets in workerd (Architecture Decision Record
// (ADR) 0015, decision D11, step C3): the creator's hourly quota, the daily and live caps, the burst
// guards, and a tenant's budget per 24-hour window from its creation, each counted by scope in
// `GET /tenants/metrics`. The entry is bundled with wrangler.hosted.toml as a deploy bundles it,
// with its rate-limit bindings as that file declares them unless a test lowers one, and tokens come
// from the test issuer (tests/helpers/oidc-issuer.ts). A test-only setting lowers a cap or the
// budget where the shipped value would take too long to reach; the shipped values are ADR 0015's.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { tenantDigest } from "../src/hosted/ids";
import {
  BudgetRefusals,
  budgetWindow,
  CREATOR_HOURLY_CREATIONS,
  nextUtcMidnight,
  retryAfterSeconds,
} from "../src/hosted/quotas";
import type { BudgetUsage } from "../src/hosted/types";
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

/** A Worker with the production bindings, `vars` added, and `limits` lowering a burst guard. */
async function start(
  vars: Record<string, Json> = {},
  limits: Record<string, number> = {},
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
    ratelimits: rateLimitsOf(wrangler, limits),
    bindings: {
      ...wrangler.vars,
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      TEST_ONLY_OIDC_ISSUER: issuer.url,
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
  return { response, body, tenant: { path, id } };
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

const retryAfter = (response: WorkerResponse) => Number(response.headers.get("retry-after"));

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
    refusals.remember("a", 2_000, 1_000);
    expect(refusals.refusedUntil("a", 1_999)).toBe(2_000);
    expect(refusals.refusedUntil("a", 2_000)).toBeNull();
    expect(refusals.refusedUntil("b", 1_000)).toBeNull();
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
    worker = await start({ TEST_ONLY_DAILY_CREATIONS: "4", TEST_ONLY_LIVE_TENANTS: "2" });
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
    const daily = await create(worker, newRepository());
    expect(daily.response.status).toBe(429);
    expect(daily.body).toEqual({ error: "quota_exceeded", scope: "daily" });
    expect(retryAfter(daily.response)).toBe(
      retryAfterSeconds(nextUtcMidnight(Date.now()), Date.now()),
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
      TEST_ONLY_LIVE_TENANTS: "1",
      TEST_ONLY_TENANT_TTL_SECONDS: "2",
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
  test("the creation guard answers 429 rate_limited before the token is checked", async () => {
    const worker = await start({}, { CREATION_BURST: 2 });
    const before = await metrics(worker);
    for (let i = 0; i < 2; i++) {
      expect((await worker.fetch("/tenants", { method: "POST" })).status).toBe(401);
    }
    const refused = await worker.fetch("/tenants", { method: "POST" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(retryAfter(refused)).toBe(60);
    const after = await metrics(worker);
    expect(after.refusals_today["rate_limited:creation"]).toBe(
      (before.refusals_today["rate_limited:creation"] ?? 0) + 1,
    );
  });

  test("the tenant guard answers 429 rate_limited per tenant, before the object", async () => {
    const worker = await start({}, { TENANT_BURST: 3 });
    const first = await created(worker);
    const second = await created(worker);
    for (let i = 0; i < 3; i++) expect((await health(worker, first)).status).toBe(200);
    const refused = await health(worker, first);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(retryAfter(refused)).toBe(60);
    // The object never saw it: it counted three requests.
    expect((await budgetOf(worker, first))?.used).toBe(3);
    // The guard is keyed by the tenant: another tenant still answers.
    expect((await health(worker, second)).status).toBe(200);
    expect((await metrics(worker)).refusals_today["rate_limited:tenant"]).toBe(1);
  });
});

describe("a tenant's budget, lowered to 50 requests a window of 6 seconds", () => {
  const BUDGET = 50;
  const WINDOW_SECONDS = 6;
  let worker: RunningWorker;
  beforeAll(async () => {
    // TENANT_BURST stays at its shipped 1,200 a minute, above the budget, so the budget answers
    // first (review of PR #147, finding 3).
    worker = await start({
      TEST_ONLY_TENANT_DAILY_REQUESTS: String(BUDGET),
      TEST_ONLY_BUDGET_WINDOW_SECONDS: String(WINDOW_SECONDS),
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
