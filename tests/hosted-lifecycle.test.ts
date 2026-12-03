// The hosted Worker's lifecycle in workerd (Architecture Decision Records (ADRs) 0013 to 0015): a
// tenant's expiry by its alarm and its renewal up to its maximum lifetime, the two kill switches,
// the two secrets that come before anything, and the staging audience. Each needs settings of its
// own, so each runs its own Miniflare instance, several on one persist directory, the way a deploy
// changes a Worker's settings over the same storage. tests/hosted-worker.test.ts has the rest.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { DIRECTORY_SCHEMA_VERSION } from "../src/hosted/directory";
import { tenantDigest } from "../src/hosted/ids";
import { startTestIssuer, TEST_OWNER_ID, type TestIssuer } from "./helpers/oidc-issuer";
import {
  bundleWorker,
  loggedLines,
  type RunningWorker,
  rateLimitsOf,
  readWranglerConfig,
  startWorker,
  type WorkerRequestInit,
  type WranglerConfig,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://hosted.example.test";
/** Test values, never real secrets. */
const OPERATOR_TOKEN = "hosted-test-operator-token-0123456789abcdef";
const TENANT_ID_KEY = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const PRODUCTION_AUDIENCE = "orcid-mock-hosted";
const STAGING_AUDIENCE = "orcid-mock-hosted-staging";
/** The test-only lifetime: 4 seconds to live, and at most 8 from creation. */
const TTL_SECONDS = 4;
const MAX_LIFETIME_SECONDS = 8;

let workDir: string;
let bundle: string;
let wrangler: WranglerConfig;
let issuer: TestIssuer;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-hosted-life-"));
  wrangler = await readWranglerConfig("wrangler.hosted.toml");
  bundle = await bundleWorker(join(workDir, "out"), { config: "wrangler.hosted.toml" });
  issuer = await startTestIssuer(PRODUCTION_AUDIENCE);
});

afterAll(async () => {
  issuer?.stop();
  await rm(workDir, { recursive: true, force: true });
});

/** The bindings of a working production Worker, with `changes` applied; `undefined` removes one. */
function bindings(changes: Record<string, Json | undefined> = {}): Record<string, Json> {
  const all: Record<string, Json | undefined> = {
    ...wrangler.vars,
    PUBLIC_BASE_URL,
    ADMIN_TOKEN: OPERATOR_TOKEN,
    TENANT_ID_KEY,
    TEST_ONLY_OIDC_ISSUER: issuer.url,
    // The test issuer's owner (ADR 0024); tests/hosted-allowlist.test.ts tests the list.
    ALLOWED_OWNER_IDS: TEST_OWNER_ID,
    ...changes,
  };
  return Object.fromEntries(
    Object.entries(all).filter((entry): entry is [string, Json] => entry[1] !== undefined),
  );
}

const start = (persistDir: string, changes: Record<string, Json | undefined> = {}) =>
  startWorker({
    bundle,
    compatibilityDate: wrangler.compatibility_date as string,
    workerName: wrangler.name as string,
    durableObjects: {
      HOSTED_TENANT: "OrcidMockHostedTenant",
      DIRECTORY: "OrcidMockDirectory",
      LIMITER: "OrcidMockLimiter",
    },
    // For every Worker of this file: the renewal race sends one tenant more than the tenant burst
    // guard's 1,200 a minute, and tests/hosted-quotas.test.ts tests the guards, so here the guard
    // is out of the way.
    ratelimits: rateLimitsOf(wrangler, { TENANT_BURST: 1_000_000 }),
    bindings: bindings(changes),
    persistDir,
    quiet: true,
  });

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

interface Tenant {
  base_url: string;
  admin_token: string;
  expires_at: string;
  path: string;
  id: string;
}

async function create(worker: RunningWorker, audience = PRODUCTION_AUDIENCE): Promise<Tenant> {
  const response = await worker.fetch("/tenants", {
    method: "POST",
    headers: bearer(await issuer.token({ audience })),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as Omit<Tenant, "path" | "id">;
  const path = new URL(body.base_url).pathname;
  return { ...body, path, id: path.slice("/t/".length) };
}

interface Listed {
  digest: string;
  state: string;
  created_at: string;
  expires_at: string;
}

async function listed(worker: RunningWorker): Promise<Listed[]> {
  const response = await worker.fetch("/tenants", { headers: bearer(OPERATOR_TOKEN) });
  return ((await response.json()) as { tenants: Listed[] }).tenants;
}

const renew = (worker: RunningWorker, tenant: Tenant) =>
  worker.fetch(`${tenant.path}/__admin/renew`, {
    method: "POST",
    headers: bearer(tenant.admin_token),
  });

async function waitFor(check: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await Bun.sleep(100);
  }
}

/** The tables of a tenant's object's SQLite file, workerd's own `_cf_` tables left out. */
async function tenantTables(worker: RunningWorker, persistDir: string, id: string) {
  const objectId = await worker.objectId("HOSTED_TENANT", id);
  const file = join(persistDir, `${wrangler.name}-OrcidMockHostedTenant`, `${objectId}.sqlite`);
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

describe("expiry and renewal, with a test-only lifetime", () => {
  const persistDir = () => join(workDir, "lifetime");
  let worker: RunningWorker;

  beforeAll(async () => {
    worker = await start(persistDir(), {
      TEST_ONLY_TENANT_TTL_SECONDS: String(TTL_SECONDS),
      TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS: String(MAX_LIFETIME_SECONDS),
    });
  });
  afterAll(async () => {
    await worker?.stop();
  });

  test("an expired tenant answers 404, and its alarm empties its storage and its row", async () => {
    const tenant = await create(worker);
    const digest = await tenantDigest(tenant.id);
    const health = () => worker.fetch(`${tenant.path}/__admin/health`);
    expect((await health()).status).toBe(200);
    expect(Date.parse(tenant.expires_at) - Date.now()).toBeLessThanOrEqual(TTL_SECONDS * 1000);
    await waitFor(async () => (await listed(worker)).every((row) => row.digest !== digest));
    expect((await health()).status).toBe(404);
    expect(await tenantTables(worker, persistDir(), tenant.id)).toEqual([]);
    const lines = await loggedLines(
      worker,
      (line) => line.includes('"event":"tenant_expired"') && line.includes(digest),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"creator":"');
    // An expired tenant writes nothing: it answers 404 again, and its storage stays empty.
    expect(
      (await worker.fetch(`${tenant.path}/__admin/users`, { headers: bearer(tenant.admin_token) }))
        .status,
    ).toBe(404);
    expect(await tenantTables(worker, persistDir(), tenant.id)).toEqual([]);
  });

  test("a renewed tenant still answers past its first expiry, never past its maximum lifetime", async () => {
    const tenant = await create(worker);
    const digest = await tenantDigest(tenant.id);
    const createdAt = Date.parse(
      (await listed(worker)).find((row) => row.digest === digest)?.created_at as string,
    );
    const firstExpiry = Date.parse(tenant.expires_at);
    expect(firstExpiry - createdAt).toBe(TTL_SECONDS * 1000);

    // Past half its life, a renewal moves the expiry to four seconds from then, under the cap.
    await waitFor(async () => Date.now() > createdAt + 2100);
    const before = Date.now();
    const renewed = await renew(worker, tenant);
    expect(renewed.status).toBe(200);
    expect(renewed.headers.get("cache-control")).toBe("no-store");
    const first = (await renewed.json()) as { expires_at: string; max_lifetime_reached: boolean };
    expect(first.max_lifetime_reached).toBe(false);
    expect(Date.parse(first.expires_at)).toBeGreaterThanOrEqual(before + TTL_SECONDS * 1000);
    expect(Date.parse(first.expires_at)).toBeLessThan(createdAt + MAX_LIFETIME_SECONDS * 1000);
    expect((await listed(worker)).find((row) => row.digest === digest)?.expires_at).toBe(
      first.expires_at,
    );

    // Past the first expiry, the renewed tenant still answers; four seconds from then would pass
    // eight from creation, so the cap holds the next renewal there, and the one after it too.
    await waitFor(async () => Date.now() > firstExpiry + 300);
    expect((await worker.fetch(`${tenant.path}/__admin/health`)).status).toBe(200);
    const capped = (await (await renew(worker, tenant)).json()) as {
      expires_at: string;
      max_lifetime_reached: boolean;
    };
    expect(Date.parse(capped.expires_at) - createdAt).toBe(MAX_LIFETIME_SECONDS * 1000);
    expect(capped.max_lifetime_reached).toBe(true);
    const again = (await (await renew(worker, tenant)).json()) as { expires_at: string };
    expect(again.expires_at).toBe(capped.expires_at);

    // At the maximum lifetime it goes, alarm and all.
    await waitFor(async () => (await listed(worker)).every((row) => row.digest !== digest));
    expect((await worker.fetch(`${tenant.path}/__admin/health`)).status).toBe(404);
    expect(await tenantTables(worker, persistDir(), tenant.id)).toEqual([]);
  });

  test("renewals racing the expiry never renew a tenant that is gone", async () => {
    const tenant = await create(worker);
    const digest = await tenantDigest(tenant.id);
    const createdAt = Date.parse(
      (await listed(worker)).find((row) => row.digest === digest)?.created_at as string,
    );
    // Renew it up to its cap, then renew it, over and over, across that expiry.
    await waitFor(async () => Date.now() > createdAt + 2100);
    expect((await renew(worker, tenant)).status).toBe(200);
    await waitFor(async () => Date.now() > createdAt + 4100);
    const capped = (await (await renew(worker, tenant)).json()) as { expires_at: string };
    const expiry = Date.parse(capped.expires_at);
    expect(expiry - createdAt).toBe(MAX_LIFETIME_SECONDS * 1000);
    await waitFor(async () => Date.now() > expiry - 600);
    // Renewals go out in batches of four at once; each answer remembers its batch.
    const answers: Array<{ batch: number; sent: number; status: number }> = [];
    for (let batch = 0; Date.now() < expiry + 1200; batch++) {
      const sent = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const at = Date.now();
          const response = await renew(worker, tenant);
          await response.text();
          return { batch, sent: at, status: response.status };
        }),
      );
      answers.push(...sent);
    }
    for (const answer of answers) expect([200, 404]).toContain(answer.status);
    expect(answers.some((answer) => answer.status === 404)).toBe(true);
    // A 200 only for a renewal sent before the expiry, and never in a batch that went out after
    // one whose answers held a 404. Renewals within one batch race each other, so they are not
    // compared with each other.
    const firstGoneBatch = Math.min(
      ...answers.filter((answer) => answer.status === 404).map((answer) => answer.batch),
    );
    for (const answer of answers.filter((a) => a.status === 200)) {
      expect(answer.sent).toBeLessThan(expiry);
      expect(answer.batch).toBeLessThanOrEqual(firstGoneBatch);
    }
    await waitFor(async () => (await listed(worker)).every((row) => row.digest !== digest));
    expect(await tenantTables(worker, persistDir(), tenant.id)).toEqual([]);
  });
});

/** Every row of every table of an object's SQLite file but workerd's own, as text. */
function dumpTables(file: string): string {
  // Read-write, because SQLite cannot open a database in write-ahead-log mode read-only; only
  // SELECT runs.
  const db = new Database(file, { create: false, readwrite: true });
  try {
    const tables = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{
        name: string;
      }>
    ).filter((table) => !table.name.startsWith("_cf_"));
    return JSON.stringify(
      tables.map(({ name }) => [name, db.query(`SELECT * FROM "${name}"`).all()]),
    );
  } finally {
    db.close();
  }
}

describe("an alarm that has not run", () => {
  test("a tenant past its stored expiry answers 404 and writes nothing", async () => {
    // An alarm can run late, or be retried (ADR 0013): this one is removed from workerd's storage
    // while the runtime is stopped, as tests/worker-persistence.test.ts edits stored values between
    // runs, so only the expiry the tenant stored can turn the request away.
    const persistDir = join(workDir, "late-alarm");
    const lifetime = {
      TEST_ONLY_TENANT_TTL_SECONDS: String(TTL_SECONDS),
      TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS: String(MAX_LIFETIME_SECONDS),
    };
    const first = await start(persistDir, lifetime);
    let tenant: Tenant;
    let objectId: string;
    try {
      tenant = await create(first);
      objectId = await first.objectId("HOSTED_TENANT", tenant.id);
    } finally {
      await first.stop();
    }
    const classDir = join(persistDir, `${wrangler.name}-OrcidMockHostedTenant`);
    const objectFile = join(classDir, `${objectId}.sqlite`);
    for (const [file, statement] of [
      [join(classDir, "metadata.sqlite"), "DELETE FROM _cf_ALARM WHERE actor_id = ?"],
      [objectFile, "DELETE FROM _cf_METADATA WHERE ? IS NOT NULL"],
    ] as const) {
      const db = new Database(file);
      try {
        db.query(statement).run(objectId);
      } finally {
        db.close();
      }
    }
    const stored = dumpTables(objectFile);
    expect(stored).toContain('"hosted_tenant"');
    await waitFor(async () => Date.now() > Date.parse(tenant.expires_at) + 200);

    const second = await start(persistDir, lifetime);
    try {
      for (const path of ["/__admin/health", "/.well-known/openid-configuration"]) {
        const response = await second.fetch(`${tenant.path}${path}`);
        expect({ path, status: response.status }).toEqual({ path, status: 404 });
      }
      const renewed = await renew(second, tenant);
      expect(renewed.status).toBe(404);
    } finally {
      await second.stop();
    }
    expect(dumpTables(objectFile)).toBe(stored);
  });
});

/** Runs SQL statements on a persisted SQLite file while the runtime that owns it is stopped. */
function editDatabase(file: string, ...statements: string[]): void {
  const db = new Database(file);
  try {
    for (const statement of statements) db.run(statement);
  } finally {
    db.close();
  }
}

/** The files of the directory object and of one tenant's object in a persist directory. */
async function objectFiles(worker: RunningWorker, persistDir: string, id: string) {
  const [tenant, directory] = await Promise.all([
    worker.objectId("HOSTED_TENANT", id),
    worker.objectId("DIRECTORY", "directory"),
  ]);
  return {
    tenant: join(persistDir, `${wrangler.name}-OrcidMockHostedTenant`, `${tenant}.sqlite`),
    directory: join(persistDir, `${wrangler.name}-OrcidMockDirectory`, `${directory}.sqlite`),
  };
}

describe("the tenant and the registry disagreeing", () => {
  test("an expiry the directory cannot hear of still deletes the storage and keeps the row", async () => {
    // The directory refuses to open storage of a schema version it does not know, so every call to
    // it fails until the version is put back: the expiry deletes the tenant's storage first, logs
    // the failure, and leaves the registry row for the operator.
    const persistDir = join(workDir, "expiry-failure");
    const lifetime = {
      TEST_ONLY_TENANT_TTL_SECONDS: String(TTL_SECONDS),
      TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS: String(MAX_LIFETIME_SECONDS),
    };
    const first = await start(persistDir, lifetime);
    let tenant: Tenant;
    let files: { tenant: string; directory: string };
    try {
      tenant = await create(first);
      files = await objectFiles(first, persistDir, tenant.id);
    } finally {
      await first.stop();
    }
    const digest = await tenantDigest(tenant.id);
    editDatabase(
      files.directory,
      "UPDATE directory_meta SET value = '99' WHERE key = 'schema_version'",
    );
    await waitFor(async () => Date.now() > Date.parse(tenant.expires_at) + 200);

    const second = await start(persistDir, lifetime);
    try {
      expect((await second.fetch(`${tenant.path}/__admin/health`)).status).toBe(404);
      await waitFor(async () => (await tenantTables(second, persistDir, tenant.id)).length === 0);
      const lines = await loggedLines(
        second,
        (line) => line.includes('"event":"tenant_expiry_failed"') && line.includes(digest),
      );
      expect(lines[0]).toContain('"step":"registry"');
      // With the directory down, the operator's list and a creation fail, and each line says
      // where, and for a creation, whose.
      expect((await second.fetch("/tenants", { headers: bearer(OPERATOR_TOKEN) })).status).toBe(
        500,
      );
      const creation = await second.fetch("/tenants", {
        method: "POST",
        headers: bearer(await issuer.token()),
      });
      expect(creation.status).toBe(500);
      const failures = await loggedLines(
        second,
        (line) => line.includes('"event":"hosted_request_failed"'),
        2,
      );
      expect(failures.some((line) => line.includes('"route":"operator"'))).toBe(true);
      const created = failures.find((line) => line.includes('"route":"create"'));
      expect(created).toContain('"creator":"');
      expect(created).toContain('"tenant":"');
    } finally {
      await second.stop();
    }

    editDatabase(
      files.directory,
      `UPDATE directory_meta SET value = '${DIRECTORY_SCHEMA_VERSION}' WHERE key = 'schema_version'`,
    );
    const third = await start(persistDir, lifetime);
    try {
      // The operator still sees the row, marked expired, until the hourly sweep removes it.
      const row = (await listed(third)).find((listed) => listed.digest === digest);
      expect(row?.state).toBe("expired");
      expect((await third.fetch(`${tenant.path}/__admin/health`)).status).toBe(404);
    } finally {
      await third.stop();
    }
  });

  test("a renewal the registry cannot record, and a deletion of a tenant already gone", async () => {
    const persistDir = join(workDir, "mismatch");
    const first = await start(persistDir);
    let kept: Tenant;
    let gone: Tenant;
    let keptFiles: { tenant: string; directory: string };
    let goneFiles: { tenant: string; directory: string };
    try {
      kept = await create(first);
      gone = await create(first);
      keptFiles = await objectFiles(first, persistDir, kept.id);
      goneFiles = await objectFiles(first, persistDir, gone.id);
    } finally {
      await first.stop();
    }
    const keptDigest = await tenantDigest(kept.id);
    const goneDigest = await tenantDigest(gone.id);
    // The registry loses one tenant's row, and the other tenant loses its storage.
    editDatabase(keptFiles.directory, `DELETE FROM tenants WHERE digest = '${keptDigest}'`);
    const db = new Database(goneFiles.tenant);
    const tables = (
      db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
        name: string;
      }>
    ).filter((table) => !table.name.startsWith("_cf_"));
    db.close();
    editDatabase(goneFiles.tenant, ...tables.map(({ name }) => `DROP TABLE "${name}"`));
    const stored = dumpTables(keptFiles.tenant);

    const second = await start(persistDir);
    try {
      // A renewal the registry does not take is no renewal: 404, and nothing written.
      const renewed = await renew(second, kept);
      expect(renewed.status).toBe(404);
      expect((await second.fetch(`${kept.path}/__admin/health`)).status).toBe(200);
      const renewLines = await loggedLines(
        second,
        (line) => line.includes('"event":"registry_mismatch"') && line.includes(keptDigest),
      );
      expect(renewLines[0]).toContain('"step":"renew"');

      // Deleting a tenant whose storage is already gone removes its row, and says they disagreed.
      const deleted = await second.fetch(`/tenants/${goneDigest}`, {
        method: "DELETE",
        headers: bearer(OPERATOR_TOKEN),
      });
      expect(deleted.status).toBe(204);
      expect((await listed(second)).map((row) => row.digest)).not.toContain(goneDigest);
      const deleteLines = await loggedLines(
        second,
        (line) => line.includes('"event":"registry_mismatch"') && line.includes(goneDigest),
      );
      expect(deleteLines[0]).toContain('"step":"delete"');
    } finally {
      await second.stop();
    }
    expect(dumpTables(keptFiles.tenant)).toBe(stored);
  });
});

describe("a tenant's error lines", () => {
  test("name the route and the error's class, never the fixture iD in the path", async () => {
    // A stored user that is not JSON fails its read with a 500: the line that logs it must say
    // where and what without the iD, which is fixture data (ADR 0015).
    const persistDir = join(workDir, "error-logs");
    const first = await start(persistDir);
    let tenant: Tenant;
    let files: { tenant: string; directory: string };
    let orcid: string;
    try {
      tenant = await create(first);
      files = await objectFiles(first, persistDir, tenant.id);
      const users = (await (
        await first.fetch(`${tenant.path}/__admin/users`, { headers: bearer(tenant.admin_token) })
      ).json()) as Array<{ orcid: string }>;
      orcid = users[0]?.orcid as string;
    } finally {
      await first.stop();
    }
    editDatabase(files.tenant, `UPDATE users SET record = '{' WHERE orcid = '${orcid}'`);
    const digest = await tenantDigest(tenant.id);

    const second = await start(persistDir);
    try {
      const response = await second.fetch(`${tenant.path}/v3.0/${orcid}/person`, {
        headers: { accept: "application/json" },
      });
      expect(response.status).toBe(500);
      await response.text();
      const [line] = await loggedLines(second, (l) => l.includes('"event":"unhandled_error"'));
      expect(line).toContain(`"tenant":"${digest}"`);
      expect(line).toContain('"route":"/v3.0/:id/person"');
      expect(line).toContain('"error":{"name":"StoredRecordError"}');
      for (const logged of second.logs) expect(logged).not.toContain(orcid);
    } finally {
      await second.stop();
    }
  });
});

describe("an issuer whose keys cannot be had", () => {
  test("answers 503 with Retry-After, logs it, and counts it", async () => {
    // A server of the test's own whose key set answers 500, or holds a key that cannot be read,
    // and a port where nothing listens.
    const broken = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname === "/unreadable/.well-known/jwks") {
          // The key the token names, without its modulus.
          return Response.json({
            keys: [
              { kty: "RSA", kid: "orcid-mock-test-issuer", alg: "RS256", use: "sig", e: "AQAB" },
            ],
          });
        }
        return new Response("unavailable", { status: 500 });
      },
    });
    const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    const closedPort = probe.port;
    probe.stop(true);
    try {
      for (const issuerUrl of [
        `http://127.0.0.1:${broken.port}/failing`,
        `http://127.0.0.1:${broken.port}/unreadable`,
        `http://127.0.0.1:${closedPort}`,
      ]) {
        const worker = await start(join(workDir, `issuer-${encodeURIComponent(issuerUrl)}`), {
          TEST_ONLY_OIDC_ISSUER: issuerUrl,
        });
        try {
          const response = await worker.fetch("/tenants", {
            method: "POST",
            headers: bearer(await issuer.token({ claims: { iss: issuerUrl } })),
          });
          expect({ issuerUrl, status: response.status }).toEqual({ issuerUrl, status: 503 });
          expect(response.headers.get("retry-after")).toBe("30");
          expect(await response.json()).toEqual({ error: "issuer_unavailable" });
          expect(
            await loggedLines(worker, (line) => line.includes('"event":"issuer_unavailable"')),
          ).toHaveLength(1);
          // The isolate's first refusal is written at once, in the background.
          await waitFor(async () => {
            const metrics = (await (
              await worker.fetch("/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) })
            ).json()) as { refusals_today: Record<string, number> };
            return metrics.refusals_today.issuer_unavailable === 1;
          });
        } finally {
          await worker.stop();
        }
      }
    } finally {
      broken.stop(true);
    }
  });
});

/** Every file of a persist directory with its size and modification time, Miniflare's own left out. */
async function snapshot(dir: string): Promise<string[]> {
  const files = (await readdir(dir, { recursive: true })).filter(
    (file) => file.includes(".sqlite") && !file.includes("metadata.sqlite"),
  );
  return Promise.all(
    files.sort().map(async (file) => {
      const info = await stat(join(dir, file));
      return `${file} ${info.size} ${info.mtimeMs}`;
    }),
  );
}

describe("kill switches and secrets, over one tenant's storage", () => {
  const persistDir = () => join(workDir, "switches");
  let tenant: Tenant;

  beforeAll(async () => {
    const worker = await start(persistDir());
    try {
      tenant = await create(worker);
    } finally {
      await worker.stop();
    }
  });

  test("SERVING_ENABLED=false answers every tenant request 503, and creation, the policy, and the landing page go on", async () => {
    for (const off of ["false", false]) {
      const worker = await start(persistDir(), { SERVING_ENABLED: off });
      try {
        const response = await worker.fetch(`${tenant.path}/__admin/health`);
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "disabled" });
        expect(
          (
            await worker.fetch(`${tenant.path}/__admin/users`, {
              headers: bearer(tenant.admin_token),
            })
          ).status,
        ).toBe(503);
        expect((await worker.fetch("/tenants", { headers: bearer(OPERATOR_TOKEN) })).status).toBe(
          200,
        );
        // The policy page and the landing page are not a tenant's, so the kill switch leaves them up.
        expect((await worker.fetch("/policy")).status).toBe(200);
        expect((await worker.fetch("/")).status).toBe(200);
      } finally {
        await worker.stop();
      }
    }
  });

  test("CREATION_ENABLED=false answers every creation 503, writes nothing, and serving, the policy, and the landing page go on", async () => {
    const worker = await start(persistDir(), { CREATION_ENABLED: false });
    try {
      // The kill switch stops every directory write: refused creations are only logged.
      const before = await snapshot(persistDir());
      for (let i = 0; i < 5; i++) {
        const response = await worker.fetch("/tenants", {
          method: "POST",
          headers: bearer(await issuer.token()),
        });
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "disabled" });
      }
      expect(await snapshot(persistDir())).toEqual(before);
      const metrics = (await (
        await worker.fetch("/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) })
      ).json()) as {
        live_tenants: number;
        refusals_today: Record<string, number>;
        creation_enabled: boolean;
        serving_enabled: boolean;
      };
      expect(metrics.creation_enabled).toBe(false);
      expect(metrics.serving_enabled).toBe(true);
      expect(metrics.refusals_today.creation_disabled).toBeUndefined();
      expect(metrics.live_tenants).toBe(1);
      expect((await worker.fetch(`${tenant.path}/__admin/health`)).status).toBe(200);
      // The policy page and the landing page are not a creation, so this kill switch leaves them up.
      expect((await worker.fetch("/policy")).status).toBe(200);
      expect((await worker.fetch("/")).status).toBe(200);
      const lines = await loggedLines(
        worker,
        (line) => line.includes('"event":"tenant_creation_refused"'),
        5,
      );
      expect(lines.filter((line) => line.includes("creation_disabled"))).toHaveLength(5);
    } finally {
      await worker.stop();
    }
  });

  test("a creation without a token is refused without reaching the directory", async () => {
    const worker = await start(persistDir());
    try {
      const before = await snapshot(persistDir());
      for (let i = 0; i < 5; i++) {
        const response = await worker.fetch("/tenants", { method: "POST" });
        expect(response.status).toBe(401);
        await response.text();
      }
      expect(await snapshot(persistDir())).toEqual(before);
    } finally {
      await worker.stop();
    }
  });

  test("a switch that is neither true nor false is refused, and nothing is served", async () => {
    const worker = await start(persistDir(), { SERVING_ENABLED: "no" });
    try {
      const response = await worker.fetch(`${tenant.path}/__admin/health`);
      expect(response.status).toBe(500);
      expect(((await response.json()) as { message: string }).message).toContain("SERVING_ENABLED");
      // The static pages are refused too: a misconfigured Worker serves nothing (ADR 0028).
      for (const path of ["/", "/policy"]) {
        const page = await worker.fetch(path);
        expect({ path, status: page.status }).toEqual({ path, status: 500 });
        await page.text();
      }
    } finally {
      await worker.stop();
    }
  });

  test("an http PUBLIC_BASE_URL outside a test host is refused, and the pages with it", async () => {
    // TEST_ONLY_OIDC_ISSUER is left out: with the new check reverted, the test-only refusal would
    // still answer 500 for this host, so the status alone would not show that the check is gone.
    const worker = await start(persistDir(), {
      PUBLIC_BASE_URL: "http://hosted.example.com",
      TEST_ONLY_OIDC_ISSUER: undefined,
    });
    try {
      for (const path of ["/", "/policy"]) {
        const page = await worker.fetch(path);
        expect({ path, status: page.status }).toEqual({ path, status: 500 });
        const body = (await page.json()) as { error: string; message: string };
        expect(body.error).toBe("misconfigured");
        expect(body.message).toContain("PUBLIC_BASE_URL");
        expect(body.message).toContain("needs https");
        expect(body.message).toContain("localhost, 127.0.0.1, [::1], or a name under .test");
      }
    } finally {
      await worker.stop();
    }
  });

  test("an http PUBLIC_BASE_URL on a .test host is served, as before", async () => {
    const worker = await start(persistDir(), { PUBLIC_BASE_URL: "http://hosted.example.test" });
    try {
      for (const path of ["/", "/policy"]) {
        const page = await worker.fetch(path);
        expect({ path, status: page.status }).toEqual({ path, status: 200 });
        await page.text();
      }
    } finally {
      await worker.stop();
    }
  });

  test("an http PUBLIC_BASE_URL on 127.0.0.1 is served, as before", async () => {
    const worker = await start(persistDir(), { PUBLIC_BASE_URL: "http://127.0.0.1:8787" });
    try {
      const policy = await worker.fetch("/policy");
      expect(policy.status).toBe(200);
      await policy.text();
    } finally {
      await worker.stop();
    }
  });

  const missing: Array<[string, Record<string, Json | undefined>, string, string | null]> = [
    ["TENANT_ID_KEY missing", { TENANT_ID_KEY: undefined }, "TENANT_ID_KEY", null],
    [
      "TENANT_ID_KEY of 63 hexadecimal characters",
      { TENANT_ID_KEY: TENANT_ID_KEY.slice(0, 63) },
      "TENANT_ID_KEY",
      TENANT_ID_KEY.slice(0, 63),
    ],
    ["ADMIN_TOKEN missing", { ADMIN_TOKEN: undefined }, "ADMIN_TOKEN", null],
    [
      "ADMIN_TOKEN of 31 characters",
      { ADMIN_TOKEN: OPERATOR_TOKEN.slice(0, 31) },
      "ADMIN_TOKEN",
      OPERATOR_TOKEN.slice(0, 31),
    ],
  ];
  for (const [name, changes, secret, value] of missing) {
    test(`with ${name}, every route answers 500 naming it and reaches no object`, async () => {
      const before = await snapshot(persistDir());
      expect(before.length).toBeGreaterThanOrEqual(2);
      const worker = await start(persistDir(), changes);
      try {
        const requests: Array<[string, WorkerRequestInit]> = [
          ["/tenants", { method: "POST", headers: bearer(await issuer.token()) }],
          ["/tenants", { headers: bearer(OPERATOR_TOKEN) }],
          ["/tenants/metrics", { headers: bearer(OPERATOR_TOKEN) }],
          [`${tenant.path}/__admin/health`, {}],
          [`${tenant.path}/__admin/users`, { headers: bearer(tenant.admin_token) }],
          ["/nope", {}],
          ["/policy", {}],
          ["/", {}],
        ];
        for (const [path, init] of requests) {
          const response = await worker.fetch(path, init);
          expect({ path, status: response.status }).toEqual({ path, status: 500 });
          const body = (await response.json()) as { error: string; message: string };
          expect(body.error).toBe("misconfigured");
          expect(body.message).toContain(secret);
          if (value !== null) expect(body.message).not.toContain(value);
        }
        const lines = await loggedLines(worker, (line) => line.includes('"event":"misconfigured"'));
        expect(lines).toHaveLength(1);
      } finally {
        await worker.stop();
      }
      // Neither the directory nor the tenant's object was started: their files are untouched.
      expect(await snapshot(persistDir())).toEqual(before);
    });
  }

  test("test-only settings are refused unless PUBLIC_BASE_URL is a test address", async () => {
    const worker = await start(persistDir(), { PUBLIC_BASE_URL: "https://hosted.example.com" });
    try {
      const response = await worker.fetch(`${tenant.path}/__admin/health`);
      expect(response.status).toBe(500);
      expect(((await response.json()) as { message: string }).message).toContain(
        "TEST_ONLY_OIDC_ISSUER",
      );
    } finally {
      await worker.stop();
    }
  });

  test("a test issuer must be on a test host too", async () => {
    const worker = await start(persistDir(), {
      TEST_ONLY_OIDC_ISSUER: "https://token.actions.githubusercontent.example.com",
    });
    try {
      for (const path of ["/tenants", `${tenant.path}/__admin/health`]) {
        const response = await worker.fetch(path, { method: path === "/tenants" ? "POST" : "GET" });
        expect(response.status).toBe(500);
        const { message } = (await response.json()) as { message: string };
        expect(message).toContain("TEST_ONLY_OIDC_ISSUER");
        expect(message).toContain("localhost, 127.0.0.1, [::1], or a name under .test");
      }
    } finally {
      await worker.stop();
    }
  });

  test("with test-only settings, only requests to a test host are served", async () => {
    const worker = await start(persistDir());
    // Miniflare sends every request to its own loopback address, so the request's host, which
    // the Worker reads from its URL as a deployed Worker does, is set with the Host header.
    const elsewhere = { host: "hosted.example.com" };
    try {
      // The same Worker answers on a test host and refuses the same request on any other.
      expect((await worker.fetch(`${tenant.path}/__admin/health`)).status).toBe(200);
      for (const [method, path, headers] of [
        ["GET", `${tenant.path}/__admin/health`, elsewhere],
        ["GET", "/tenants/metrics", { ...elsewhere, ...bearer(OPERATOR_TOKEN) }],
        ["POST", "/tenants", { ...elsewhere, ...bearer(await issuer.token()) }],
      ] as const) {
        const response = await worker.fetch(path, { method, headers });
        expect({ path, status: response.status }).toEqual({ path, status: 500 });
        expect(((await response.json()) as { message: string }).message).toContain(
          "this request's host",
        );
      }
    } finally {
      await worker.stop();
    }
  });
});

describe("the staging Worker", () => {
  test("refuses a production token and accepts a staging one", async () => {
    const staging = wrangler.env?.staging;
    expect(staging?.vars).toEqual({ OIDC_AUDIENCE: STAGING_AUDIENCE });
    const worker = await startWorker({
      bundle: await bundleWorker(join(workDir, "out-staging"), {
        config: "wrangler.hosted.toml",
        env: "staging",
      }),
      compatibilityDate: wrangler.compatibility_date as string,
      workerName: staging?.name as string,
      durableObjects: {
        HOSTED_TENANT: "OrcidMockHostedTenant",
        DIRECTORY: "OrcidMockDirectory",
        LIMITER: "OrcidMockLimiter",
      },
      ratelimits: rateLimitsOf(staging ?? {}),
      bindings: bindings({ ...staging?.vars }),
      quiet: true,
    });
    try {
      const production = await worker.fetch("/tenants", {
        method: "POST",
        headers: bearer(await issuer.token({ audience: PRODUCTION_AUDIENCE })),
      });
      expect(production.status).toBe(401);
      await create(worker, STAGING_AUDIENCE);
    } finally {
      await worker.stop();
    }
  });
});

describe("a PUBLIC_BASE_URL with a path", () => {
  test("serves the landing page at the path, with or without a slash, and nothing at the root", async () => {
    const base = "https://hosted.example.test/prefix";
    const worker = await start(join(workDir, "prefix"), { PUBLIC_BASE_URL: base });
    try {
      for (const path of ["/prefix", "/prefix/"]) {
        const response = await worker.fetch(path);
        expect({ path, status: response.status }).toEqual({ path, status: 200 });
        expect(await response.text()).toContain(`href="${base}/policy"`);
      }
      const policy = await worker.fetch("/prefix/policy");
      expect(policy.status).toBe(200);
      await policy.text();
      for (const path of ["/", "/prefixx", "/policy"]) {
        const response = await worker.fetch(path);
        expect({ path, status: response.status }).toEqual({ path, status: 404 });
        await response.text();
      }
    } finally {
      await worker.stop();
    }
  });
});
