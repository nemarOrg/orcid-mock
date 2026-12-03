// The hosted Worker entry (path 4) in workerd, in one Miniflare instance: tenant ids that
// authenticate themselves, creation with an OpenID Connect token, isolation between tenants, the
// operator endpoints, the per-tenant limits, and renewal (Architecture Decision Records (ADRs) 0013
// to 0015). The entry is bundled with wrangler.hosted.toml exactly as a deploy bundles it, and
// tokens come from a test issuer whose keys the Worker fetches over HTTP
// (tests/helpers/oidc-issuer.ts). Whether a request addressed a Durable Object is read from the
// persist directory, where workerd makes an object's SQLite file the first time it is addressed;
// making an id addresses nothing.
// Expiry, the kill switches, missing secrets, and the staging audience are in
// tests/hosted-lifecycle.test.ts.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { POLICY_BANNER } from "../src/banner";
import { deriveTenantKeys, mintTenantId, tenantDigest, toHex } from "../src/hosted/ids";
import { tenantSnippet } from "../src/hosted/landing";
import { POLICY_ITEMS } from "../src/hosted/policy";
import { escapeHtml } from "../src/html";
import {
  REDIRECT_SITES,
  readInterstitial,
  type Send,
  type SiteContext,
  withoutCode,
} from "./helpers/interstitial";
import { REDIRECT_URI } from "./helpers/oauth";
import { startTestIssuer, TEST_OWNER_ID, type TestIssuer } from "./helpers/oidc-issuer";
import {
  bundleWorker,
  type RunningWorker,
  rateLimitsOf,
  readWranglerConfig,
  startWorker,
  type WorkerRequestInit,
  type WorkerResponse,
  type WranglerConfig,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://hosted.example.test";
/** Test values, never real secrets. */
const OPERATOR_TOKEN = "hosted-test-operator-token-0123456789abcdef";
const TENANT_ID_KEY = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const PRODUCTION_AUDIENCE = "orcid-mock-hosted";
const STAGING_AUDIENCE = "orcid-mock-hosted-staging";
const DAY_MS = 24 * 60 * 60 * 1000;
/** The hosted request-body cap, 256 KiB (ADR 0015). */
const HOSTED_CAP = 256 * 1024;

let workDir: string;
let persistDir: string;
let wrangler: WranglerConfig;
let issuer: TestIssuer;
let worker: RunningWorker;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-"));
  persistDir = join(workDir, "persist");
  wrangler = await readWranglerConfig("wrangler.hosted.toml");
  const bundle = await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" });
  issuer = await startTestIssuer(PRODUCTION_AUDIENCE);
  worker = await startWorker({
    bundle,
    compatibilityDate: wrangler.compatibility_date as string,
    workerName: wrangler.name as string,
    durableObjects: {
      HOSTED_TENANT: "OrcidMockHostedTenant",
      DIRECTORY: "OrcidMockDirectory",
      LIMITER: "OrcidMockLimiter",
    },
    ratelimits: rateLimitsOf(wrangler),
    bindings: {
      ...wrangler.vars,
      PUBLIC_BASE_URL,
      ADMIN_TOKEN: OPERATOR_TOKEN,
      TENANT_ID_KEY,
      TEST_ONLY_OIDC_ISSUER: issuer.url,
      // The test issuer's owner (ADR 0024); tests/hosted-allowlist.test.ts tests the list.
      ALLOWED_OWNER_IDS: TEST_OWNER_ID,
    },
    persistDir,
    quiet: true,
  });
});

/** Every tenant id and admin token this file was handed, for the scan of the logs below. */
const issued: string[] = [];

afterAll(async () => {
  try {
    // The logs never hold a secret: no tenant id, no tenant's admin token, and neither of the
    // Worker's own secrets (ADR 0015), whatever the tests above made the Worker do.
    // Every creation the Worker logged handed this file one id and one token, so the scan below
    // covers each of them, in a full run or a filtered one.
    const created = worker.logs.filter((line) => line.includes('"event":"tenant_created"'));
    expect(issued).toHaveLength(2 * created.length);
    const logs = worker.logs.join("\n");
    for (const secret of [...issued, OPERATOR_TOKEN, TENANT_ID_KEY]) {
      expect(logs.includes(secret)).toBe(false);
    }
  } finally {
    await worker?.stop();
    issuer?.stop();
    await rm(workDir, { recursive: true, force: true });
  }
});

interface Created {
  base_url: string;
  admin_token: string;
  expires_at: string;
  policy_url: string;
}

interface Tenant extends Created {
  /** The tenant id, from the base URL. */
  id: string;
  /** The base URL's path, which requests to the tenant start with. */
  path: string;
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const operator = (path: string, init: WorkerRequestInit = {}) =>
  worker.fetch(path, { ...init, headers: { ...bearer(OPERATOR_TOKEN), ...init.headers } });

async function createWith(token: string | null): Promise<WorkerResponse> {
  const response = await worker.fetch("/tenants", {
    method: "POST",
    headers: token === null ? {} : bearer(token),
  });
  if (response.status === 201) {
    // A copy, so the test still reads the answer itself.
    const copy = (response as unknown as { clone(): WorkerResponse }).clone();
    const created = (await copy.json()) as Created;
    issued.push(new URL(created.base_url).pathname.slice("/t/".length), created.admin_token);
  }
  return response;
}

/**
 * A fresh repository id per creation, so that the creations of this file never meet the creator's
 * hourly quota of 10 (tests/hosted-quotas.test.ts tests it).
 */
let nextRepository = 100_000;
const newRepository = () => String(nextRepository++);

async function createTenant(repositoryId = newRepository()): Promise<Tenant> {
  const response = await createWith(await issuer.token({ repositoryId }));
  expect(response.status).toBe(201);
  const created = (await response.json()) as Created;
  const path = new URL(created.base_url).pathname;
  return { ...created, path, id: path.slice("/t/".length) };
}

interface Listed {
  digest: string;
  creator: string;
  owner: string | null;
  pool: boolean;
  state: "pending" | "live" | "expired";
  created_at: string;
  expires_at: string;
}

/** The directory's own methods, called by RPC as the Worker calls them. */
interface Directory {
  register(row: {
    digest: string;
    objectId: string;
    creator: string;
    owner: string;
    pool: boolean;
    createdMs: number;
    expiresMs: number;
  }): Promise<void>;
  confirmed(digest: string): Promise<boolean>;
  renewed(digest: string, expiresMs: number): Promise<boolean>;
  remove(digest: string): Promise<unknown>;
  sweep(): Promise<number>;
}

const directory = async () => (await worker.objectStub("DIRECTORY", "directory")) as Directory;

/** A registry row for no tenant: 64 hexadecimal characters of the given character each. */
const fakeRow = (char: string, createdMs: number, expiresMs: number) => ({
  digest: char.repeat(64),
  objectId: char.repeat(64),
  creator: char.repeat(64),
  owner: char.repeat(64),
  pool: false,
  createdMs,
  expiresMs,
});

async function listTenants(): Promise<Listed[]> {
  const response = await operator("/tenants");
  expect(response.status).toBe(200);
  return ((await response.json()) as { tenants: Listed[] }).tenants;
}

interface Metrics {
  live_tenants: number;
  creations_today: number;
  refusals_today: Record<string, number>;
  creation_enabled: boolean;
  serving_enabled: boolean;
}

async function metrics(): Promise<Metrics> {
  const response = await operator("/tenants/metrics");
  expect(response.status).toBe(200);
  return (await response.json()) as Metrics;
}

/** The SQLite file of a tenant's object in the persist directory, by the tenant id. */
async function tenantFile(id: string): Promise<string> {
  const objectId = await worker.objectId("HOSTED_TENANT", id);
  return join(persistDir, `${wrangler.name}-OrcidMockHostedTenant`, `${objectId}.sqlite`);
}

/**
 * Sends a request whose body the Worker answers without reading. workerd may then close the
 * connection with the body still unread, which the client can see as `ECONNRESET` instead of the
 * answer (tests/worker.test.ts meets the same with large bodies). A reset is sent again, up to
 * twice; the answer that does arrive is the one the test checks.
 */
async function sendRetryingReset(send: () => Promise<WorkerResponse>): Promise<WorkerResponse> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      if ((error as { code?: unknown }).code !== "ECONNRESET" || attempt === 3) throw error;
    }
  }
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

/** The tables of an object's SQLite file, workerd's own `_cf_` tables left out. */
function tablesOf(file: string): string[] {
  // Read-write, because SQLite cannot open a database in write-ahead-log mode read-only while
  // workerd holds it; only SELECT runs.
  const db = new Database(file, { create: false, readwrite: true });
  try {
    return (
      db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{
        name: string;
      }>
    )
      .map((row) => row.name)
      .filter((name) => !name.startsWith("_cf_"));
  } finally {
    db.close();
  }
}

describe("wrangler.hosted.toml", () => {
  test("declares both Workers, their bindings and migration, and no route or hostname", async () => {
    const text = await Bun.file(join(import.meta.dir, "..", "wrangler.hosted.toml")).text();
    expect(text).not.toMatch(/^\s*routes?\s*=/m);
    expect(text).not.toMatch(/PUBLIC_BASE_URL\s*=/);
    expect(text).not.toMatch(/TEST_ONLY_\w+\s*=/);
    expect(wrangler.main).toBe("src/hosted.ts");
    expect(wrangler.compatibility_flags ?? []).not.toContain("nodejs_compat");
    const staging = wrangler.env?.staging;
    for (const [environment, name, audience] of [
      [wrangler, "orcid-mock-hosted", PRODUCTION_AUDIENCE],
      [staging, "orcid-mock-hosted-staging", STAGING_AUDIENCE],
    ] as const) {
      expect(environment?.name).toBe(name);
      expect(environment?.workers_dev).toBe(false);
      expect(environment?.vars).toEqual({ OIDC_AUDIENCE: audience });
      expect(environment?.observability).toEqual({
        enabled: true,
        logs: { invocation_logs: false },
      });
      expect(environment?.durable_objects?.bindings).toEqual([
        { name: "HOSTED_TENANT", class_name: "OrcidMockHostedTenant" },
        { name: "DIRECTORY", class_name: "OrcidMockDirectory" },
        { name: "LIMITER", class_name: "OrcidMockLimiter" },
      ]);
      expect(environment?.migrations).toEqual([
        { tag: "v1", new_sqlite_classes: ["OrcidMockHostedTenant", "OrcidMockDirectory"] },
        { tag: "v2", new_sqlite_classes: ["OrcidMockLimiter"] },
      ]);
      // ADR 0015's burst guards: 60 creations a minute, and 1,200 requests per 60 seconds per
      // tenant, each per location.
      expect(environment?.ratelimits?.map(({ name, simple }) => ({ name, simple }))).toEqual([
        { name: "CREATION_BURST", simple: { limit: 60, period: 60 } },
        { name: "TENANT_BURST", simple: { limit: 1200, period: 60 } },
      ]);
    }
    // Bindings that share a namespace id on one account share their counts, and the account is
    // shared, so every binding of both Workers has its own.
    const ids = [wrangler, staging].flatMap((environment) =>
      (environment?.ratelimits ?? []).map((entry) => entry.namespace_id),
    );
    expect(new Set(ids).size).toBe(4);
  });
});

describe("creation", () => {
  test("POST /tenants answers 201 with a base URL, an admin token, an expiry, and the policy", async () => {
    const before = Date.now();
    const response = await createWith(await issuer.token({ repositoryId: newRepository() }));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as Created;
    expect(Object.keys(body).sort()).toEqual([
      "admin_token",
      "base_url",
      "expires_at",
      "policy_url",
    ]);
    expect(body.policy_url).toBe(`${PUBLIC_BASE_URL}/policy`);
    expect(body.base_url).toMatch(new RegExp(`^${PUBLIC_BASE_URL}/t/[0-9a-f]{64}$`));
    // 32 random bytes in base64url, without padding.
    expect(body.admin_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const expires = Date.parse(body.expires_at);
    expect(expires).toBeGreaterThanOrEqual(before + DAY_MS);
    expect(expires).toBeLessThanOrEqual(Date.now() + DAY_MS);

    // The tenant's issuer and every URL it emits are its base URL's.
    const path = new URL(body.base_url).pathname;
    const discovery = await worker.fetch(`${path}/.well-known/openid-configuration`);
    expect(discovery.status).toBe(200);
    const document = (await discovery.json()) as { issuer: string; token_endpoint: string };
    expect(document.issuer).toBe(body.base_url);
    expect(document.token_endpoint).toBe(`${body.base_url}/oauth/token`);
    // The tenant starts with the starter users, behind its own token.
    const users = await worker.fetch(`${path}/__admin/users`, {
      headers: bearer(body.admin_token),
    });
    expect(users.status).toBe(200);
    expect(((await users.json()) as unknown[]).length).toBe(3);
  });

  test("a missing or invalid token answers 401 with a Bearer challenge, and creates nothing", async () => {
    const before = await metrics();
    const cases: Array<[string, string | null]> = [
      ["no token", null],
      ["not a JWT", "not-a-token"],
      ["HS256", await issuer.hs256Token("a-shared-secret-that-the-issuer-never-publishes")],
      ["no exp", await issuer.token({ omit: ["exp"] })],
      ["no iat", await issuer.token({ omit: ["iat"] })],
      ["expired", await issuer.token({ expiresIn: -1 })],
      ["iat 2 minutes ahead", await issuer.token({ issuedAt: 120 })],
      ["iat 11 minutes old", await issuer.token({ issuedAt: -660 })],
      ["the staging audience", await issuer.token({ audience: STAGING_AUDIENCE })],
      ["another audience", await issuer.token({ audience: "someone-else" })],
      [
        "another issuer",
        await issuer.token({ claims: { iss: "https://token.actions.githubusercontent.com" } }),
      ],
      ["no repository_id", await issuer.token({ omit: ["repository_id"] })],
      ["a repository_id that is not decimal", await issuer.token({ repositoryId: "12ab" })],
    ];
    for (const [name, token] of cases) {
      const response = await createWith(token);
      expect({ name, status: response.status }).toEqual({ name, status: 401 });
      expect(response.headers.get("www-authenticate")).toStartWith("Bearer");
      expect(await response.json()).toEqual({
        error: token === null ? "unauthorized" : "invalid_token",
      });
    }
    const refused = await metrics();
    expect(refused.live_tenants).toBe(before.live_tenants);
    expect(refused.creations_today).toBe(before.creations_today);
    // A refusal with a token is counted in the isolate and written in batches: the next confirmed
    // creation carries what is pending. A refusal without one is only logged.
    await createTenant();
    const after = await metrics();
    expect(after.creations_today).toBe(before.creations_today + 1);
    expect(after.refusals_today.missing_token ?? 0).toBe(before.refusals_today.missing_token ?? 0);
    // Neither the missing token nor the value that is not three base64url segments is counted:
    // the header-only check refuses both before any count (the lead's ruling lead-c3-1).
    expect(after.refusals_today.invalid_token ?? 0).toBe(
      (before.refusals_today.invalid_token ?? 0) + cases.length - 2,
    );
    expect(
      worker.logs.filter(
        (line) =>
          line.includes('"event":"tenant_creation_refused"') && line.includes("missing_token"),
      ).length,
    ).toBeGreaterThanOrEqual(1);
  });

  test("an issue time 30 seconds ahead or 9 minutes old is still accepted", async () => {
    for (const issuedAt of [30, -540]) {
      expect(
        (await createWith(await issuer.token({ issuedAt, repositoryId: newRepository() }))).status,
      ).toBe(201);
    }
  });
});

describe("the policy page", () => {
  /** The headers that make a page strict, which the sign-in page and the policy page share. */
  const strict = (response: WorkerResponse) => ({
    "content-type": response.headers.get("content-type"),
    "content-security-policy": response.headers.get("content-security-policy"),
    "x-frame-options": response.headers.get("x-frame-options"),
  });

  test("GET /policy answers 200 with the policy, in HTML with the sign-in page's strict headers", async () => {
    const response = await worker.fetch("/policy");
    expect(response.status).toBe(200);
    expect(strict(response)).toEqual({
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-frame-options": "DENY",
    });
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    // The banner comes first, before the heading, and every item of the policy follows it.
    expect(html.indexOf(escapeHtml(POLICY_BANNER))).toBeGreaterThan(-1);
    expect(html.indexOf(escapeHtml(POLICY_BANNER))).toBeLessThan(html.indexOf("<h1>"));
    for (const item of POLICY_ITEMS) {
      const text = escapeHtml(item).replace(/<a href="[^"]*">([^<]*)<\/a>/g, "$1");
      expect(html.replace(/<a href="[^"]*">([^<]*)<\/a>/g, "$1")).toContain(text);
    }
    // The contact routes are links, and nothing on the page runs, loads, or asks for anything.
    expect(html).toContain(
      '<a href="https://github.com/nemarOrg/orcid-mock/issues">https://github.com/nemarOrg/orcid-mock/issues</a>.',
    );
    expect(html).toContain(
      '<a href="https://github.com/nemarOrg/orcid-mock/security/advisories/new">',
    );
    for (const absent of ["<script", "<img", "<form", "<input", "<link", "<iframe", "src="]) {
      expect({ absent, found: html.toLowerCase().includes(absent) }).toEqual({
        absent,
        found: false,
      });
    }
  });

  test("its strict headers are the sign-in page's", async () => {
    const tenant = await createTenant();
    const signIn = await worker.fetch(
      `${tenant.path}/oauth/authorize?client_id=APP-ORCIDMOCK000001&response_type=code` +
        `&scope=%2Fauthenticate&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`,
    );
    expect(signIn.status).toBe(200);
    expect(strict(await worker.fetch(new URL(tenant.policy_url).pathname))).toEqual(strict(signIn));
  });

  test("the sign-in page opens with the policy page's banner", async () => {
    const tenant = await createTenant();
    const signIn = await worker.fetch(
      `${tenant.path}/oauth/authorize?client_id=APP-ORCIDMOCK000001&response_type=code` +
        `&scope=%2Fauthenticate&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`,
    );
    expect(signIn.status).toBe(200);
    const html = await signIn.text();
    const banner = `<p class="banner" role="note">${escapeHtml(POLICY_BANNER)}</p>`;
    expect(html).toContain(banner);
    expect(html.indexOf(banner)).toBeLessThan(html.indexOf("<h1>"));
    // The same markup as the policy page's.
    expect(await (await worker.fetch("/policy")).text()).toContain(banner);
  });

  test("HEAD /policy answers the headers alone, and other methods and paths answer 404", async () => {
    const head = await worker.fetch("/policy", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await head.text()).toBe("");
    for (const [method, path] of [
      ["POST", "/policy"],
      ["DELETE", "/policy"],
      ["GET", "/policy/"],
      ["GET", "/policy.html"],
      ["GET", "/t/policy"],
    ] as const) {
      const response = await worker.fetch(path, { method });
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 404 });
    }
  });
});

describe("the landing page", () => {
  /** The six headers the landing page shares with the policy page (ADR 0028). */
  const SHARED_HEADERS = [
    "content-type",
    "content-security-policy",
    "x-frame-options",
    "x-content-type-options",
    "referrer-policy",
    "cache-control",
  ];
  const headersOf = (response: WorkerResponse) =>
    Object.fromEntries(SHARED_HEADERS.map((name) => [name, response.headers.get(name)]));

  test("GET / answers 200 with the policy page's headers, header by header", async () => {
    const policy = await worker.fetch("/policy");
    await policy.text();
    const response = await worker.fetch("/");
    expect(response.status).toBe(200);
    // The values themselves, so that a change to the shared constant fails here too.
    expect(headersOf(policy)).toEqual({
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "max-age=3600",
    });
    expect(headersOf(response)).toEqual(headersOf(policy));
    await response.text();
  });

  test("it opens with the banner, links the policy, the README, and the repository, and shows the snippet", async () => {
    const html = await (await worker.fetch("/")).text();
    const banner = `<p class="banner" role="note">${escapeHtml(POLICY_BANNER)}</p>`;
    expect(html.indexOf(banner)).toBeGreaterThan(-1);
    expect(html.indexOf(banner)).toBeLessThan(html.indexOf("<h1>"));
    expect(html).toContain(`href="${PUBLIC_BASE_URL}/policy"`);
    expect(html).toContain(`HOSTED=${PUBLIC_BASE_URL}\n`);
    // The whole snippet, which tests/hosted-landing.test.ts keeps equal to the README's block.
    expect(html).toContain(`<pre><code>${escapeHtml(tenantSnippet(PUBLIC_BASE_URL))}</code></pre>`);
    for (const address of [
      "https://github.com/nemarOrg/orcid-mock/issues",
      "https://github.com/nemarOrg/orcid-mock#hosted-service",
      "https://github.com/nemarOrg/orcid-mock",
    ]) {
      expect(html).toContain(`href="${address}"`);
    }
  });

  test("nothing on it runs, loads, or asks for anything, and nothing is plain http", async () => {
    const html = await (await worker.fetch("/")).text();
    for (const absent of [
      "<script",
      "<form",
      "<img",
      "<iframe",
      "<input",
      "<link",
      "url(",
      "@import",
      "http://",
    ]) {
      expect({ absent, found: html.toLowerCase().includes(absent) }).toEqual({
        absent,
        found: false,
      });
    }
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  test("a request addressed to another host gets a page that never names it", async () => {
    const expected = await (await worker.fetch("/")).text();
    // Miniflare's dispatchFetch readdresses a full URL to its own loopback address, so another
    // host reaches the Worker only through the Host header, which it then also puts in the
    // request's URL (checked on 2026-12-02); these cases send it that way.
    for (const [url, init] of [
      ["/", { headers: { host: "elsewhere.test" } }],
      ["/?next=https://elsewhere.test/", { headers: { host: "elsewhere.test" } }],
      ["/", { headers: { host: "elsewhere.test", "x-forwarded-host": "elsewhere.test" } }],
    ] as const) {
      const response = await worker.fetch(url, init);
      expect({ url, status: response.status }).toEqual({ url, status: 200 });
      const html = await response.text();
      expect({ url, named: html.includes("elsewhere") }).toEqual({ url, named: false });
      expect(html).toBe(expected);
    }
  });

  test("HEAD / answers the same headers alone, and other methods and paths answer 404", async () => {
    const get = await worker.fetch("/");
    await get.text();
    const head = await worker.fetch("/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(headersOf(head)).toEqual(headersOf(get));
    expect(await head.text()).toBe("");
    for (const [method, path] of [
      ["POST", "/"],
      ["DELETE", "/"],
      ["GET", "/index.html"],
    ] as const) {
      const response = await worker.fetch(path, { method });
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 404 });
      await response.text();
    }
  });
});

describe("tenant isolation", () => {
  let a: Tenant;
  let b: Tenant;

  beforeAll(async () => {
    a = await createTenant();
    b = await createTenant();
  });

  test("each tenant's admin token opens its own admin API and no other", async () => {
    expect(
      (await worker.fetch(`${a.path}/__admin/users`, { headers: bearer(a.admin_token) })).status,
    ).toBe(200);
    expect(
      (await worker.fetch(`${b.path}/__admin/users`, { headers: bearer(b.admin_token) })).status,
    ).toBe(200);
    const refused = await worker.fetch(`${b.path}/__admin/users`, {
      headers: bearer(a.admin_token),
    });
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toBe('Bearer realm="orcid-mock-admin"');
    expect(
      (await worker.fetch(`${a.path}/__admin/users`, { headers: bearer(b.admin_token) })).status,
    ).toBe(401);
    expect(
      (
        await worker.fetch(`${b.path}/__admin/renew`, {
          method: "POST",
          headers: bearer(a.admin_token),
        })
      ).status,
    ).toBe(401);
  });

  test("the operator token opens no tenant", async () => {
    for (const tenant of [a, b]) {
      for (const [method, path] of [
        ["GET", "/__admin/users"],
        ["POST", "/__admin/reset"],
        ["POST", "/__admin/renew"],
      ] as const) {
        const response = await worker.fetch(`${tenant.path}${path}`, {
          method,
          headers: bearer(OPERATOR_TOKEN),
        });
        expect({ path, status: response.status }).toEqual({ path, status: 401 });
      }
    }
  });

  test("a tenant's admin token opens no operator endpoint", async () => {
    const [listed] = await listTenants();
    for (const [method, path] of [
      ["GET", "/tenants"],
      ["GET", "/tenants/metrics"],
      ["DELETE", `/tenants/${listed?.digest}`],
    ] as const) {
      const response = await worker.fetch(path, { method, headers: bearer(a.admin_token) });
      expect({ path, status: response.status }).toEqual({ path, status: 401 });
    }
    expect((await listTenants()).map((row) => row.digest)).toContain(listed?.digest as string);
  });

  test("a user created in one tenant does not exist in the other", async () => {
    const created = await worker.fetch(`${a.path}/__admin/users`, {
      method: "POST",
      headers: { ...bearer(a.admin_token), "content-type": "application/json" },
      body: JSON.stringify({ name: { given_names: "Only-In-A", visibility: "public" } }),
    });
    expect(created.status).toBe(201);
    const { orcid } = (await created.json()) as { orcid: string };
    const inB = await worker.fetch(`${b.path}/__admin/users`, { headers: bearer(b.admin_token) });
    const orcids = (
      (await inB.json()) as Array<{ orcid: string; name: { given_names: string } }>
    ).map((user) => user.name.given_names);
    expect(orcids).not.toContain("Only-In-A");
    expect(orcid).toMatch(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/);
  });
});

describe("ids that are not tenants", () => {
  let real: Tenant;

  beforeAll(async () => {
    real = await createTenant();
  });

  test("a made-up, altered, uppercase, or percent-encoded id answers 404 and reaches no object", async () => {
    const before = await metrics();
    const last = real.id.at(-1) as string;
    const altered = `${real.id.slice(0, -1)}${last === "0" ? "1" : "0"}`;
    const madeUp = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const upper = real.id.toUpperCase();
    const encoded = `%${real.id.charCodeAt(0).toString(16)}${real.id.slice(1)}`;
    for (const id of [madeUp, altered, upper, encoded]) {
      for (const rest of ["", "/", "/__admin/health", "/.well-known/openid-configuration"]) {
        const response = await worker.fetch(`/t/${id}${rest}`);
        expect({ id, rest, status: response.status }).toEqual({ id, rest, status: 404 });
        expect(await response.json()).toEqual({ error: "not_found" });
      }
      // An id the router refused made no object: workerd made no file for it.
      expect(await exists(await tenantFile(id))).toBe(false);
    }
    // The real tenant's own file exists, so the check above looks in the right place.
    expect(await exists(await tenantFile(real.id))).toBe(true);
    const after = await metrics();
    expect(after.live_tenants).toBe(before.live_tenants);
    expect(after.creations_today).toBe(before.creations_today);
  });

  test("other paths answer 404", async () => {
    // `/` is the landing page (ADR 0028).
    for (const path of ["/t", "/t/", "/x", "/T/abc", "/tenant", "/oauth/token"]) {
      expect({ path, status: (await worker.fetch(path)).status }).toEqual({ path, status: 404 });
    }
    expect((await operator("/tenants/unknown")).status).toBe(404);
    expect((await operator("/tenants", { method: "PUT" })).status).toBe(404);
  });

  test("finding 4: an id built from a creator pseudonym answers 404 and reaches no object", async () => {
    // A creation by repository 12345678, whose pseudonym the registry then shows.
    const tenant = await createTenant("12345678");
    const digest = await tenantDigest(tenant.id);
    const row = (await listTenants()).find((listed) => listed.digest === digest);
    expect(row).toBeDefined();
    const pseudonym = row?.creator as string;
    // "creator:" and an 8-digit repository id are 16 bytes: under the scheme before ruling
    // lead-c1-3 the first half of the pseudonym was a valid tag for them.
    const forged = `${toHex(new TextEncoder().encode("creator:12345678"))}${pseudonym.slice(0, 32)}`;
    expect(forged).toMatch(/^[0-9a-f]{64}$/);
    const response = await worker.fetch(`/t/${forged}/.well-known/openid-configuration`);
    expect(response.status).toBe(404);
    expect(await exists(await tenantFile(forged))).toBe(false);
  });

  test("an id with a valid tag that was never provisioned answers 404 everywhere and writes nothing", async () => {
    const id = await mintTenantId(await deriveTenantKeys(TENANT_ID_KEY));
    const before = await metrics();
    const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
    const paths = [
      "",
      "/",
      "/__admin/health",
      "/__admin/users",
      "/__admin/baseline",
      "/__admin/renew",
      "/__admin/reset",
      "/oauth/authorize?client_id=APP-ORCIDMOCK000001&response_type=code",
      "/oauth/token",
      "/.well-known/openid-configuration",
      "/v3.0/0000-0002-1825-0097/record",
    ];
    for (const method of methods) {
      for (const path of paths) {
        const hasBody = method !== "GET" && method !== "HEAD";
        const response = await sendRetryingReset(() =>
          worker.fetch(`/t/${id}${path}`, {
            method,
            headers: { ...bearer(OPERATOR_TOKEN), "content-type": "application/json" },
            ...(hasBody ? { body: JSON.stringify({ users: [], clients: [] }) } : {}),
          }),
        );
        expect({ method, path, status: response.status }).toEqual({ method, path, status: 404 });
        await response.text();
      }
    }
    // The tag is valid, so the router addressed the object; the object found no tenant and wrote
    // nothing: no table of its own, and no store.
    const file = await tenantFile(id);
    expect(await exists(file)).toBe(true);
    expect(tablesOf(file)).toEqual([]);
    const after = await metrics();
    expect(after.live_tenants).toBe(before.live_tenants);
    expect((await listTenants()).map((row) => row.digest)).not.toContain(await tenantDigest(id));
  });
});

describe("the creator pseudonym", () => {
  test("appears in GET /tenants and the logs only", async () => {
    const answers: string[] = [];
    const keep = async (response: WorkerResponse) => {
      const text = await response.text();
      answers.push(text);
      return text;
    };
    const repositoryId = "987654321";
    const created = await createWith(await issuer.token({ repositoryId }));
    expect(created.status).toBe(201);
    const body = JSON.parse(await keep(created)) as Created;
    const path = new URL(body.base_url).pathname;
    const auth = bearer(body.admin_token);
    for (const [method, rest, headers] of [
      ["GET", "/.well-known/openid-configuration", {}],
      ["GET", "/oauth/jwks", {}],
      ["GET", "/__admin/health", {}],
      ["GET", "/__admin/users", auth],
      ["GET", "/__admin/clients", auth],
      ["GET", "/__admin/users", bearer(OPERATOR_TOKEN)],
      ["POST", "/__admin/renew", auth],
      ["GET", "/nope", auth],
    ] as const) {
      await keep(await worker.fetch(`${path}${rest}`, { method, headers }));
    }
    await keep(await operator("/tenants/metrics"));

    const digest = await tenantDigest(path.slice("/t/".length));
    const row = (await listTenants()).find((listed) => listed.digest === digest);
    const pseudonym = row?.creator as string;
    expect(pseudonym).toMatch(/^[0-9a-f]{64}$/);
    for (const answer of answers) {
      expect(answer).not.toContain(pseudonym);
      expect(answer).not.toContain(repositoryId);
    }
    const lines = worker.logs.filter((line) => line.includes(pseudonym));
    expect(lines.some((line) => line.includes('"event":"tenant_created"'))).toBe(true);
    // The logs name the creator by pseudonym only.
    expect(worker.logs.some((line) => line.includes(repositoryId))).toBe(false);
  });
});

describe("per-tenant limits", () => {
  let tenant: Tenant;
  const admin = (rest: string, init: WorkerRequestInit = {}) =>
    worker.fetch(`${tenant.path}${rest}`, {
      ...init,
      headers: {
        ...bearer(tenant.admin_token),
        "content-type": "application/json",
        ...init.headers,
      },
    });
  const users = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      orcid: "",
      name: { given_names: `User${i}`, visibility: "public" },
    }));

  beforeAll(async () => {
    tenant = await createTenant();
  });

  test("a 201st user is refused with limit_exceeded, and replacing one is not", async () => {
    const tooMany = await admin("/__admin/baseline", {
      method: "PUT",
      body: JSON.stringify({ clients: [], users: users(201) }),
    });
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toEqual({ error: "limit_exceeded", limit: "users", max: 200 });

    const full = await admin("/__admin/baseline", {
      method: "PUT",
      body: JSON.stringify({ clients: [], users: users(200) }),
    });
    expect(await full.json()).toEqual({ status: "ok", users: 200, clients: 0 });
    const extra = await admin("/__admin/users", {
      method: "POST",
      body: JSON.stringify({ name: { given_names: "Extra", visibility: "public" } }),
    });
    expect(extra.status).toBe(400);
    expect(await extra.json()).toEqual({ error: "limit_exceeded", limit: "users", max: 200 });
    const listed = (await (await admin("/__admin/users")).json()) as Array<{ orcid: string }>;
    expect(listed).toHaveLength(200);
    const first = listed[0]?.orcid as string;
    const replaced = await admin(`/__admin/users/${first}`, {
      method: "PUT",
      body: JSON.stringify({ name: { given_names: "Replaced", visibility: "public" } }),
    });
    expect(replaced.status).toBe(200);
    // A refusal is one line, with the tenant's digest.
    const digest = await tenantDigest(tenant.id);
    expect(
      worker.logs.some(
        (line) => line.includes('"event":"limit_exceeded"') && line.includes(digest),
      ),
    ).toBe(true);
  });

  test("a 6th client is refused with limit_exceeded", async () => {
    const put = (n: number) =>
      admin(`/__admin/clients/APP-LIMITS0000000${n}`, {
        method: "PUT",
        body: JSON.stringify({
          client_secret: `secret-${n}`,
          name: `client ${n}`,
          redirect_uris: [REDIRECT_URI],
        }),
      });
    for (let n = 1; n <= 5; n++) expect((await put(n)).status).toBe(201);
    const sixth = await put(6);
    expect(sixth.status).toBe(400);
    expect(await sixth.json()).toEqual({ error: "limit_exceeded", limit: "clients", max: 5 });
    expect((await put(5)).status).toBe(200);
  });

  test("a 257 KiB admin body answers 413, and a body at the cap is read", async () => {
    const over = await sendRetryingReset(() =>
      admin("/__admin/baseline", { method: "PUT", body: "x".repeat(257 * 1024) }),
    );
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ error: "payload_too_large", max_bytes: HOSTED_CAP });
    // At the cap the body is read, and refused as JSON, not for its size.
    const at = await admin("/__admin/baseline", { method: "PUT", body: "x".repeat(HOSTED_CAP) });
    expect(at.status).toBe(400);
  });
});

// Every tenant registers any redirect URI, so its sign-in shows a page with one link where ORCID
// would redirect to a host off the caller's own machine, and redirects as ORCID does to loopback,
// `.localhost`, and `.test` (ADR 0025). tests/oauth-interstitial.test.ts compares each link with
// the 302 of a mock with the option off.
describe("the redirect interstitial", () => {
  const OUTSIDE = "https://example.com/cb";
  const DIRECT = [
    "http://localhost:8080/callback",
    "http://app.localhost/cb",
    "http://127.0.0.1:3000/cb",
    "http://[::1]/cb",
    "https://ci.test/cb",
  ];
  const CLIENT = {
    client_id: "APP-INTERSTITIAL0001",
    client_secret: "interstitial-secret",
    redirect_uris: [OUTSIDE, ...DIRECT],
  };
  let tenant: Tenant;
  let context: SiteContext;
  const send: Send = (path, init) => worker.fetch(`${tenant.path}${path}`, init);

  beforeAll(async () => {
    tenant = await createTenant();
    const baseline = await worker.fetch(`${tenant.path}/__admin/baseline`, {
      method: "PUT",
      headers: { ...bearer(tenant.admin_token), "content-type": "application/json" },
      body: JSON.stringify({
        clients: [CLIENT],
        users: [{ orcid: "", name: { given_names: "Alder", visibility: "public" } }],
      }),
    });
    expect(baseline.status).toBe(200);
    const users = await worker.fetch(`${tenant.path}/__admin/users`, {
      headers: bearer(tenant.admin_token),
    });
    const [user] = (await users.json()) as Array<{ orcid: string }>;
    context = { clientId: CLIENT.client_id, orcid: user?.orcid ?? "" };
  });

  for (const site of REDIRECT_SITES) {
    test(`${site.name}: a page for a host off the caller's machine, ORCID's 302 for the rest`, async () => {
      const { link } = await readInterstitial(await site.drive(send, OUTSIDE, context));
      expect(withoutCode(link.href)).toBe(site.expected(OUTSIDE));
      expect(link.text).toBe("Continue to example.com");
      for (const uri of DIRECT) {
        const response = await site.drive(send, uri, context);
        expect([uri, response.status]).toEqual([uri, 302]);
        expect(withoutCode(response.headers.get("location") ?? "")).toBe(site.expected(uri));
      }
    });
  }

  test("every kind of answer carries nosniff, and the sign-in page and this page no referrer", async () => {
    const site = REDIRECT_SITES.find((candidate) => candidate.name === "a code for login_as");
    if (!site) throw new Error("no login_as site");
    const signInPath =
      `/oauth/authorize?client_id=${CLIENT.client_id}&response_type=code` +
      `&scope=%2Fauthenticate&redirect_uri=${encodeURIComponent(OUTSIDE)}`;
    const at = (path: string, init: WorkerRequestInit = {}) =>
      worker.fetch(`${tenant.path}${path}`, init);
    const answers: Array<[string, Pick<WorkerResponse, "headers" | "status" | "text">]> = [
      ["creation", await createWith(await issuer.token({ repositoryId: newRepository() }))],
      ["creation refused", await createWith(null)],
      ["tenant admin", await at("/__admin/users", { headers: bearer(tenant.admin_token) })],
      ["tenant admin refused", await at("/__admin/users")],
      ["record API", await at(`/v3.0/${context.orcid}/record`)],
      ["token endpoint error", await at("/oauth/token", { method: "POST" })],
      ["sign-in page", await at(signInPath)],
      ["interstitial", await site.drive(send, OUTSIDE, context)],
      ["policy page", await worker.fetch("/policy")],
      ["policy page HEAD", await worker.fetch("/policy", { method: "HEAD" })],
      ["landing page", await worker.fetch("/")],
      ["landing page HEAD", await worker.fetch("/", { method: "HEAD" })],
      ["operator", await operator("/tenants/metrics")],
      ["operator refused", await worker.fetch("/tenants/metrics")],
      ["unknown path", await worker.fetch("/nowhere")],
      ["unknown tenant", await worker.fetch(`/t/${"0".repeat(64)}/`)],
    ];
    for (const [kind, response] of answers) {
      expect({ kind, nosniff: response.headers.get("x-content-type-options") }).toEqual({
        kind,
        nosniff: "nosniff",
      });
      const referrer = kind === "sign-in page" || kind === "interstitial" ? "no-referrer" : null;
      if (referrer !== null) {
        expect({ kind, referrer: response.headers.get("referrer-policy") }).toEqual({
          kind,
          referrer,
        });
      }
      await response.text();
    }
    const [, signIn] = answers.find(([kind]) => kind === "sign-in page") ?? [];
    expect(signIn?.status).toBe(200);
  });

  test("the code in the page's link is exchanged at the tenant's token endpoint", async () => {
    const site = REDIRECT_SITES.find((candidate) => candidate.name === "a code for login_as");
    if (!site) throw new Error("no login_as site");
    const { link } = await readInterstitial(await site.drive(send, OUTSIDE, context));
    const exchange = await worker.fetch(`${tenant.path}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT.client_id,
        client_secret: CLIENT.client_secret,
        grant_type: "authorization_code",
        code: new URL(link.href).searchParams.get("code") ?? "",
        redirect_uri: OUTSIDE,
      }).toString(),
    });
    expect(exchange.status).toBe(200);
    expect(await exchange.json()).toMatchObject({ orcid: context.orcid });
  });
});

describe("renewal", () => {
  test("moves the expiry to 24 hours from now, never past 7 days from creation", async () => {
    const tenant = await createTenant();
    const digest = await tenantDigest(tenant.id);
    const before = Date.now();
    const renewed = await worker.fetch(`${tenant.path}/__admin/renew`, {
      method: "POST",
      headers: bearer(tenant.admin_token),
    });
    expect(renewed.status).toBe(200);
    const { expires_at } = (await renewed.json()) as { expires_at: string };
    const row = (await listTenants()).find((listed) => listed.digest === digest) as Listed;
    expect(row.expires_at).toBe(expires_at);
    const expires = Date.parse(expires_at);
    expect(expires).toBeGreaterThanOrEqual(before + DAY_MS);
    expect(expires).toBeGreaterThanOrEqual(Date.parse(tenant.expires_at));
    expect(expires).toBeLessThanOrEqual(Date.parse(row.created_at) + 7 * DAY_MS);
    // Only POST renews.
    const get = await worker.fetch(`${tenant.path}/__admin/renew`, {
      headers: bearer(tenant.admin_token),
    });
    expect(get.status).toBe(404);
    expect(
      worker.logs.some(
        (line) => line.includes('"event":"tenant_renewed"') && line.includes(digest),
      ),
    ).toBe(true);
  });
});

describe("operations", () => {
  test("DELETE /tenants/{digest} removes a tenant at once, and its storage", async () => {
    const tenant = await createTenant();
    const digest = await tenantDigest(tenant.id);
    expect((await listTenants()).find((row) => row.digest === digest)?.state).toBe("live");
    expect(tablesOf(await tenantFile(tenant.id))).toContain("meta");

    expect((await worker.fetch(`/tenants/${digest}`, { method: "DELETE" })).status).toBe(401);
    const deleted = await operator(`/tenants/${digest}`, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    const gone = await worker.fetch(`${tenant.path}/__admin/health`);
    expect(gone.status).toBe(404);
    expect((await listTenants()).map((row) => row.digest)).not.toContain(digest);
    expect(tablesOf(await tenantFile(tenant.id))).toEqual([]);
    expect(
      worker.logs.some(
        (line) => line.includes('"event":"tenant_deleted"') && line.includes(digest),
      ),
    ).toBe(true);
    expect((await operator(`/tenants/${digest}`, { method: "DELETE" })).status).toBe(404);
  });

  test("DELETE refuses anything but 64 lowercase hexadecimal characters with 404", async () => {
    const [row] = await listTenants();
    const digest = row?.digest as string;
    for (const bad of [
      digest.toUpperCase(),
      digest.slice(0, 63),
      `${digest}0`,
      "g".repeat(64),
      "",
    ]) {
      expect((await operator(`/tenants/${bad}`, { method: "DELETE" })).status).toBe(404);
    }
    expect((await listTenants()).map((listed) => listed.digest)).toContain(digest);
  });

  test("the registry holds digests, pseudonyms, and times, and no tenant id", async () => {
    const tenants = [await createTenant(), await createTenant()];
    const objectId = await worker.objectId("DIRECTORY", "directory");
    const file = join(persistDir, `${wrangler.name}-OrcidMockDirectory`, `${objectId}.sqlite`);
    const bytes = new TextDecoder("latin1").decode(
      Buffer.concat([
        await readFile(file),
        await readFile(`${file}-wal`).catch(() => Buffer.alloc(0)),
      ]),
    );
    for (const tenant of tenants) {
      expect(bytes).toContain(await tenantDigest(tenant.id));
      expect(bytes).not.toContain(tenant.id);
    }
  });

  test("two creations at once make two tenants, each counted once", async () => {
    const before = await metrics();
    const [a, b] = await Promise.all([createTenant(), createTenant()]);
    expect(a.id).not.toBe(b.id);
    const digests = (await listTenants()).map((row) => row.digest);
    expect(digests).toContain(await tenantDigest(a.id));
    expect(digests).toContain(await tenantDigest(b.id));
    const after = await metrics();
    expect(after.creations_today).toBe(before.creations_today + 2);
    expect(after.live_tenants).toBe(before.live_tenants + 2);
  });

  test("a deletion racing the tenant's own requests leaves no table behind", async () => {
    const tenant = await createTenant();
    const digest = await tenantDigest(tenant.id);
    const auth = { ...bearer(tenant.admin_token), "content-type": "application/json" };
    // Some requests start before the deletion and some after; none may bring the store back.
    const requests = Array.from({ length: 24 }, (_, i) => {
      const kind = i % 3;
      if (kind === 0) {
        return worker.fetch(`${tenant.path}/__admin/users`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ name: { given_names: `Racer${i}`, visibility: "public" } }),
        });
      }
      if (kind === 1)
        return worker.fetch(`${tenant.path}/__admin/renew`, { method: "POST", headers: auth });
      return worker.fetch(`${tenant.path}/.well-known/openid-configuration`);
    });
    const [deleted, ...answers] = await Promise.all([
      operator(`/tenants/${digest}`, { method: "DELETE" }),
      ...requests,
    ]);
    expect(deleted.status).toBe(204);
    for (const answer of answers) {
      expect([200, 201, 404, 500]).toContain(answer.status);
      await answer.text();
    }
    expect((await worker.fetch(`${tenant.path}/__admin/health`)).status).toBe(404);
    expect(tablesOf(await tenantFile(tenant.id))).toEqual([]);
    expect((await listTenants()).map((row) => row.digest)).not.toContain(digest);
  });

  test("a registered row counts only once its tenant is confirmed", async () => {
    // The Worker registers a row before it provisions the tenant and confirms it after; a row
    // whose provisioning never finished is pending, and counts neither as a creation nor live.
    const before = await metrics();
    const row = fakeRow("a", Date.now(), Date.now() + 60_000);
    await (await directory()).register(row);
    const after = await metrics();
    expect(after.creations_today).toBe(before.creations_today);
    expect(after.live_tenants).toBe(before.live_tenants);
    expect((await listTenants()).find((listed) => listed.digest === row.digest)?.state).toBe(
      "pending",
    );
    await (await directory()).remove(row.digest);
    expect((await listTenants()).map((listed) => listed.digest)).not.toContain(row.digest);
  });

  test("rows past their expiry are marked, and the sweep removes them after an hour", async () => {
    const hour = 60 * 60 * 1000;
    const now = Date.now();
    // A real tenant whose row says it expired over an hour ago, as when its own alarm stopped
    // retrying: the sweep deletes its storage, then its row.
    const orphan = await createTenant();
    const orphanDigest = await tenantDigest(orphan.id);
    expect(await (await directory()).renewed(orphanDigest, now - hour - 60_000)).toBe(true);
    // A row whose tenant cannot be reached (its object id is no id at all): the sweep keeps it.
    const unreachable = fakeRow("c", now - DAY_MS - hour, now - hour - 60_000);
    // A row that expired a minute ago: too recent to sweep.
    const recent = fakeRow("b", now - DAY_MS, now - 60_000);
    for (const row of [recent, unreachable]) {
      await (await directory()).register(row);
      expect(await (await directory()).confirmed(row.digest)).toBe(true);
    }
    const states = new Map((await listTenants()).map((row) => [row.digest, row.state]));
    for (const digest of [orphanDigest, unreachable.digest, recent.digest]) {
      expect(states.get(digest)).toBe("expired");
    }

    expect(await (await directory()).sweep()).toBe(1);
    const left = (await listTenants()).map((row) => row.digest);
    expect(left).not.toContain(orphanDigest);
    expect(left).toContain(unreachable.digest);
    expect(left).toContain(recent.digest);
    expect(tablesOf(await tenantFile(orphan.id))).toEqual([]);
    expect(
      worker.logs.some(
        (line) => line.includes('"event":"registry_swept"') && line.includes(orphanDigest),
      ),
    ).toBe(true);
    expect(
      worker.logs.some(
        (line) =>
          line.includes('"event":"registry_sweep_failed"') && line.includes(unreachable.digest),
      ),
    ).toBe(true);
    for (const row of [recent, unreachable]) await (await directory()).remove(row.digest);
  });

  test("GET /tenants/metrics counts live tenants, creations today, and refusals", async () => {
    const before = await metrics();
    await createTenant();
    const after = await metrics();
    expect(after.live_tenants).toBe(before.live_tenants + 1);
    expect(after.creations_today).toBe(before.creations_today + 1);
    expect(after.live_tenants).toBe(
      (await listTenants()).filter((row) => row.state === "live").length,
    );
    expect(Object.keys(after).sort()).toEqual([
      "creation_enabled",
      "creations_today",
      "live_tenants",
      "pool_creations_today",
      "pool_live_tenants",
      "refusals_today",
      "serving_enabled",
    ]);
    expect(after.creation_enabled).toBe(true);
    expect(after.serving_enabled).toBe(true);
  });
});
