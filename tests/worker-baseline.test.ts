// BASELINE_JSON, the self-hosted Worker's users file at deploy time (Architecture Decision Record
// (ADR) 0030), in workerd on SQLite storage that outlives the process, as in
// tests/worker-persistence.test.ts: a new secret is a new version of the Worker, so a test changes
// the binding by starting a second instance on the same storage directory.
// What an instance left behind is compared row by row in the object's own SQLite file.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Json } from "miniflare";
import { MAX_PUT_CODE, MAX_RECORD_VALUES } from "../src/fixtures/schema";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { REDIRECT_URI } from "./helpers/oauth";
import { startTestIssuer, TEST_OWNER_ID } from "./helpers/oidc-issuer";
import { createAfterPutCode } from "./helpers/put-codes";
import {
  bundleWorker,
  loggedLines,
  type RunningWorker,
  rateLimitsOf,
  readWranglerConfig,
  startWorker,
} from "./helpers/workerd";

setDefaultTimeout(60_000);

const PUBLIC_BASE_URL = "https://orcid-mock.example.test";
/** A test value, 40 visible ASCII characters; never a real secret. */
const ADMIN_TOKEN = "worker-test-admin-token-0123456789abcdef";
const AUTH = { authorization: `Bearer ${ADMIN_TOKEN}` };
/** The largest BASELINE_JSON, the Worker's request-body cap (ADR 0014). */
const WORKER_CAP = 2 * 1024 * 1024;
/** Where the digest is kept, outside the baseline's own rows. */
const DIGEST_KEY = "deploy_baseline_sha256";

const user = (given_names: string, orcid = "") => ({
  orcid,
  name: { given_names, visibility: "public" },
});
const client = (client_id: string, client_secret: string) => ({
  client_id,
  client_secret,
  redirect_uris: [REDIRECT_URI],
});

/** Two deploy-time baselines and one for the admin API, no user or client in common. */
const FIRST = {
  clients: [client("APP-FIRST", "first-client-secret")],
  users: [user("First One"), user("First Two")],
};
const SECOND = {
  clients: [client("APP-SECOND", "second-client-secret")],
  users: [user("Second One")],
};
const UPLOADED = {
  clients: [client("APP-UPLOADED", "uploaded-client-secret")],
  users: [user("Uploaded One"), user("Uploaded Two"), user("Uploaded Three")],
};

let workDir: string;
let bundle: string;
let compatibilityDate: string;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-worker-baseline-"));
  compatibilityDate = (await readWranglerConfig()).compatibility_date as string;
  bundle = await bundleWorker(join(workDir, "out"));
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

/** A storage directory of its own for each test. */
const newStorage = () => mkdtemp(join(workDir, "storage-"));

/** Runs `use` on the Worker with this BASELINE_JSON (none when undefined), then stops it. */
async function withWorker<T>(
  persistDir: string,
  baseline: Json | undefined,
  use: (worker: RunningWorker) => Promise<T>,
  bindings: Record<string, Json> = { PUBLIC_BASE_URL, ADMIN_TOKEN },
): Promise<T> {
  const worker = await startWorker({
    bundle,
    compatibilityDate,
    bindings: { ...bindings, ...(baseline === undefined ? {} : { BASELINE_JSON: baseline }) },
    persistDir,
    quiet: true,
  });
  try {
    return await use(worker);
  } finally {
    await worker.stop();
  }
}

/** An admin call that must succeed, answered with its parsed body. */
async function admin(
  worker: RunningWorker,
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const response = await worker.fetch(path, {
    method,
    headers: { ...AUTH, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (response.status >= 300) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return JSON.parse(text);
}

interface User {
  orcid: string;
  name: { given_names: string };
}
const users = async (worker: RunningWorker) =>
  (await admin(worker, "GET", "/__admin/users")) as User[];
const names = async (worker: RunningWorker) =>
  (await users(worker)).map((item) => item.name.given_names);
const clientIds = async (worker: RunningWorker) =>
  ((await admin(worker, "GET", "/__admin/clients")) as Array<{ client_id: string }>).map(
    (item) => item.client_id,
  );
const namesOf = (file: { users: Array<{ name: { given_names: string } }> }) =>
  file.users.map((item) => item.name.given_names);

/** Signs the first user in and exchanges the code, with a client's own id and secret. */
async function signIn(
  worker: RunningWorker,
  { client_id, client_secret }: { client_id: string; client_secret: string },
): Promise<string> {
  const query = new URLSearchParams({
    client_id,
    response_type: "code",
    scope: "openid",
    redirect_uri: REDIRECT_URI,
    login_as: (await users(worker))[0]?.orcid ?? "",
  });
  const redirect = await worker.fetch(`/oauth/authorize?${query}`, { redirect: "manual" });
  expect(redirect.status).toBe(302);
  const code = new URL(redirect.headers.get("location") ?? "").searchParams.get("code") ?? "";
  const exchanged = await worker.fetch("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id,
      client_secret,
    }).toString(),
  });
  expect(exchanged.status).toBe(200);
  return ((await exchanged.json()) as { access_token: string }).access_token;
}

/** 200 for a live token, 403 for one the mock does not know (as ORCID answers). */
const userinfoStatus = async (worker: RunningWorker, token: string) =>
  (await worker.fetch("/oauth/userinfo", { headers: { authorization: `Bearer ${token}` } })).status;

const signingKeyIds = async (worker: RunningWorker) =>
  ((await (await worker.fetch("/oauth/jwks")).json()) as { keys: Array<{ kid: string }> }).keys.map(
    (key) => key.kid,
  );

const isLoadLine = (line: string) => line.includes('"event":"deploy_baseline_loaded"');

/** Runs `use` on the object's own SQLite database; the Worker must be stopped. */
async function withDatabase<T>(persistDir: string, use: (db: Database) => T): Promise<T> {
  const files = (await readdir(persistDir, { recursive: true })).filter(
    (file) => file.endsWith(".sqlite") && !file.endsWith("metadata.sqlite"),
  );
  expect(files).toHaveLength(1);
  const db = new Database(join(persistDir, files[0] as string));
  try {
    return use(db);
  } finally {
    db.close();
  }
}

/** Every row the store holds: the baseline, the digest, and all live state. */
const storedRows = (persistDir: string) =>
  withDatabase(persistDir, (db) =>
    Object.fromEntries(
      ["meta", "users", "clients", "codes", "tokens", "sessions"].map((table) => [
        table,
        db.query(`SELECT * FROM ${table} ORDER BY 1`).all(),
      ]),
    ),
  );

const storedDigest = (persistDir: string) =>
  withDatabase(persistDir, (db) => {
    const row = db.query("SELECT value FROM meta WHERE key = ?").get(DIGEST_KEY);
    return row === null ? null : JSON.parse((row as { value: string }).value);
  });

const sha256 = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

/** Storage that holds FIRST and live state on top of it: a user, a token, and a moved clock. */
async function storageWithLiveState(): Promise<{ persistDir: string; token: string }> {
  const persistDir = await newStorage();
  const token = await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
    await admin(worker, "POST", "/__admin/users", user("Created"));
    const issued = await signIn(worker, FIRST.clients[0] as (typeof FIRST.clients)[0]);
    await admin(worker, "POST", "/__admin/clock", { advance_seconds: 60 });
    return issued;
  });
  return { persistDir, token };
}

describe("BASELINE_JSON is the baseline", () => {
  test("a new object loads it on first use, once, however many requests arrive first", async () => {
    const persistDir = await newStorage();
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      const first = await Promise.all(
        Array.from({ length: 20 }, () => worker.fetch("/__admin/health")),
      );
      for (const response of first) {
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: "ok", users: 2, clients: 1 });
      }
      const loads = await loggedLines(worker, isLoadLine);
      expect(loads).toHaveLength(1);
      // The whole line: a field added to it would have to be shown here to hold nothing secret.
      expect(JSON.parse(loads[0] ?? "")).toEqual({
        ts: expect.any(String),
        level: "info",
        event: "deploy_baseline_loaded",
        users: 2,
        clients: 1,
      });

      // Its users and its client, and none of the starter's.
      expect(await names(worker)).toEqual(namesOf(FIRST));
      expect(await clientIds(worker)).toEqual(["APP-FIRST"]);
      const token = await signIn(worker, FIRST.clients[0] as (typeof FIRST.clients)[0]);
      expect(await userinfoStatus(worker, token)).toBe(200);

      // It is what a reset returns to.
      await admin(worker, "POST", "/__admin/users", user("Created"));
      expect(await admin(worker, "POST", "/__admin/reset")).toMatchObject({ users: 2, clients: 1 });
      expect(await names(worker)).toEqual(namesOf(FIRST));

      // Nothing the load or the requests above logged holds a client secret or a user's name.
      const logs = worker.logs.join("\n");
      expect(logs).toContain('"path":"/oauth/token"');
      for (const secret of [
        ...FIRST.clients.map((item) => item.client_secret),
        ...namesOf(FIRST),
      ]) {
        expect(logs).not.toContain(secret);
      }
    });
    expect(await storedDigest(persistDir)).toBe(sha256(JSON.stringify(FIRST)));
  });

  test("it replaces the starter users of an object that exists", async () => {
    const persistDir = await newStorage();
    const keys = await withWorker(persistDir, undefined, async (worker) => {
      expect(await names(worker)).toEqual(namesOf(STARTER_USERS_FILE));
      await admin(worker, "POST", "/__admin/users", user("Created"));
      return signingKeyIds(worker);
    });
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(FIRST));
      expect(await clientIds(worker)).toEqual(["APP-FIRST"]);
      // The signing key stays, as on every reset (ADR 0006).
      expect(await signingKeyIds(worker)).toEqual(keys);
    });
  });

  test("it replaces the baseline in storage that 1.1.0 wrote, with no migration", async () => {
    const persistDir = await newStorage();
    await cp(join(import.meta.dir, "fixtures", "do-storage-v1", "storage"), persistDir, {
      recursive: true,
    });
    const before = await storedRows(persistDir);
    const version = { key: "schema_version", value: "1" };
    expect(before.meta).toContainEqual(version);
    expect(await storedDigest(persistDir)).toBeNull();
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(FIRST));
      expect(await clientIds(worker)).toEqual(["APP-FIRST"]);
    });
    expect((await storedRows(persistDir)).meta).toContainEqual(version);
    expect(await storedDigest(persistDir)).toBe(sha256(JSON.stringify(FIRST)));
  });

  test("the same value keeps every row of live state across a restart", async () => {
    const { persistDir, token } = await storageWithLiveState();
    const before = await storedRows(persistDir);
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      expect(await names(worker)).toEqual([...namesOf(FIRST), "Created"]);
      expect(await userinfoStatus(worker, token)).toBe(200);
      const clock = await admin(worker, "POST", "/__admin/clock", { advance_seconds: 0 });
      expect(clock).toEqual({ offset_ms: 60_000 });
      expect(await loggedLines(worker, isLoadLine, 0)).toEqual([]);
    });
    expect(await storedRows(persistDir)).toEqual(before);
  });

  test("another value resets the object to it", async () => {
    const { persistDir, token } = await storageWithLiveState();
    await withWorker(persistDir, JSON.stringify(SECOND), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(SECOND));
      expect(await clientIds(worker)).toEqual(["APP-SECOND"]);
      expect(await userinfoStatus(worker, token)).toBe(403);
      const clock = await admin(worker, "POST", "/__admin/clock", { advance_seconds: 0 });
      expect(clock).toEqual({ offset_ms: 0 });
      expect(await loggedLines(worker, isLoadLine)).toHaveLength(1);
      expect(await admin(worker, "POST", "/__admin/reset")).toMatchObject({ users: 1, clients: 1 });
    });
    expect(await storedDigest(persistDir)).toBe(sha256(JSON.stringify(SECOND)));
  });
});

describe("a baseline the operator uploads while BASELINE_JSON is set", () => {
  test("stays the baseline across restarts until BASELINE_JSON itself changes", async () => {
    const persistDir = await newStorage();
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      const uploaded = await admin(worker, "PUT", "/__admin/baseline", UPLOADED);
      expect(uploaded).toEqual({ status: "ok", users: 3, clients: 1 });
    });
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(UPLOADED));
      await admin(worker, "POST", "/__admin/reset");
      expect(await names(worker)).toEqual(namesOf(UPLOADED));
      expect(await loggedLines(worker, isLoadLine, 0)).toEqual([]);
    });
    await withWorker(persistDir, JSON.stringify(SECOND), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(SECOND));
    });
  });

  test("gives way to the same users with other whitespace, which is another value", async () => {
    const persistDir = await newStorage();
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      await admin(worker, "PUT", "/__admin/baseline", UPLOADED);
    });
    const spaced = JSON.stringify(FIRST, null, 2);
    await withWorker(persistDir, spaced, async (worker) => {
      expect(await names(worker)).toEqual(namesOf(FIRST));
      expect(await clientIds(worker)).toEqual(["APP-FIRST"]);
    });
    expect(await storedDigest(persistDir)).toBe(sha256(spaced));
  });
});

describe("removing BASELINE_JSON", () => {
  test("leaves the baseline and live state, and so does setting the same value again", async () => {
    const { persistDir, token } = await storageWithLiveState();
    const before = await storedRows(persistDir);
    await withWorker(persistDir, undefined, async (worker) => {
      expect(await names(worker)).toEqual([...namesOf(FIRST), "Created"]);
      expect(await userinfoStatus(worker, token)).toBe(200);
    });
    expect(await storedRows(persistDir)).toEqual(before);
    await withWorker(persistDir, JSON.stringify(FIRST), async (worker) => {
      expect(await names(worker)).toEqual([...namesOf(FIRST), "Created"]);
      expect(await admin(worker, "POST", "/__admin/reset")).toMatchObject({ users: 2, clients: 1 });
    });
  });
});

describe("without BASELINE_JSON", () => {
  test("the starter users are seeded, and nothing about a deploy-time baseline is stored", async () => {
    const persistDir = await newStorage();
    await withWorker(persistDir, undefined, async (worker) => {
      expect(await names(worker)).toEqual(namesOf(STARTER_USERS_FILE));
      expect(await clientIds(worker)).toEqual(
        STARTER_USERS_FILE.clients.map((item) => item.client_id),
      );
      expect(await loggedLines(worker, isLoadLine, 0)).toEqual([]);
    });
    expect(await storedDigest(persistDir)).toBeNull();
  });
});

/**
 * A text no refusal may show, planted where each kind of error would quote it: short, because V8's
 * `JSON.parse` quotes about ten characters around the error, and a longer one would be cut.
 */
const MARKER = "m4rk3r";
const MARKED_NUMBER = 8_675_309;

/** FIRST with one more record, or one more key at the top level, that a refusal would quote. */
const withClient = (...extra: unknown[]) =>
  JSON.stringify({ ...FIRST, clients: [...FIRST.clients, ...extra] });
const withUser = (...extra: unknown[]) =>
  JSON.stringify({ ...FIRST, users: [...FIRST.users, ...extra] });
const marked = client("APP-MARKED", MARKER);

describe("a BASELINE_JSON the Worker refuses", () => {
  /** FIRST and live state, copied for each case, so that each starts from the same rows. */
  let prepared: string;
  beforeAll(async () => {
    prepared = (await storageWithLiveState()).persistDir;
  });

  const email = { email: `${MARKER}@example.test`, primary: true, verified: true };
  const cases: Array<[label: string, value: Json, message: RegExp]> = [
    ["is empty", "", /is empty/],
    ["is not JSON", `${MARKER}${JSON.stringify(FIRST)}`, /is not valid JSON/],
    ["breaks off", `{"clients":[{"client_secret":"${MARKER}`, /is not valid JSON/],
    ["is JSON of another kind", JSON.stringify(MARKER), /wrong at the top level,/],
    [
      "has an unknown key at the top level",
      JSON.stringify({ ...FIRST, [MARKER]: MARKER }),
      /wrong at the top level,/,
    ],
    [
      "has an unknown key in a client and in a user",
      JSON.stringify({
        clients: [{ ...marked, [MARKER]: MARKER }],
        users: [
          { ...user(MARKER), name: { given_names: MARKER, visibility: "public", [MARKER]: 1 } },
        ],
      }),
      /wrong at clients\[0\], users\[0\]\.name,/,
    ],
    [
      "has a client without a redirect_uri",
      withClient({ ...marked, redirect_uris: [] }),
      /wrong at clients\[1\]\.redirect_uris,/,
    ],
    [
      "has wrong values",
      withUser({ ...user(MARKER, MARKER), emails: [{ ...email, visibility: MARKER }] }),
      /wrong at users\[2\]\.orcid, users\[2\]\.emails\[0\]\.visibility,/,
    ],
    [
      "repeats a client_id",
      withClient(client(MARKER, MARKER), client(MARKER, MARKER)),
      /wrong at clients\[2\]\.client_id,/,
    ],
    [
      "repeats an email",
      withUser(
        ...["A", "B"].map((name) => ({
          ...user(name),
          emails: [{ ...email, visibility: "public" }],
        })),
      ),
      /wrong at users\[3\]\.emails\[0\]\.email,/,
    ],
    [
      "is wrong in more places than a validation reports",
      JSON.stringify({ clients: [], users: Array.from({ length: 200 }, () => MARKER) }),
      /wrong at users\[0\], .*users\[9\], and more,/,
    ],
    [
      "holds a user over the record limit",
      withUser({
        ...user(MARKER),
        keywords: Array.from({ length: MAX_RECORD_VALUES }, () => MARKER),
      }),
      /wrong at users\[2\],/,
    ],
    [
      "is over the size limit",
      withClient({ ...marked, name: "x".repeat(WORKER_CAP) }),
      /is larger than 2097152 bytes/,
    ],
    [
      "is over the size limit in bytes, though not in characters",
      withClient({ ...marked, name: "\u00e9".repeat(WORKER_CAP / 2) }),
      /is larger than 2097152 bytes/,
    ],
    [
      "has a put-code over the largest allowed",
      withUser({
        ...user(MARKER),
        keywords: [{ put_code: MAX_PUT_CODE + 1, content: MARKER, visibility: "public" }],
      }),
      /wrong at users\[2\]\.keywords\[0\]\.put_code,/,
    ],
    ["is an object, not text", { clients: [marked], users: [] }, /is an object, not text/],
    ["is an array, not text", [MARKER], /is an array, not text/],
    ["is a number, not text", MARKED_NUMBER, /is a number, not text/],
    ["is a boolean, not text", true, /is a boolean, not text/],
    ["is null, not text", null, /is null, not text/],
  ];

  test.each(cases)(
    "%s: 500, nothing stored changes, and nothing of it is shown",
    async (_label, value, message) => {
      const persistDir = await newStorage();
      await cp(prepared, persistDir, { recursive: true });
      const before = await storedRows(persistDir);
      await withWorker(persistDir, value, async (worker) => {
        const shown: string[] = [];
        const messages = new Set<string>();
        for (const path of ["/__admin/health", "/v3.0/x", "/", "/__admin/health"]) {
          const response = await worker.fetch(path);
          expect(response.status).toBe(500);
          const text = await response.text();
          shown.push(
            text,
            ...["content-type", "www-authenticate"].map((name) =>
              String(response.headers.get(name)),
            ),
          );
          const body = JSON.parse(text) as { error: string; message: string };
          expect(Object.keys(body)).toEqual(["error", "message"]);
          expect(body.error).toBe("misconfigured");
          expect(body.message).toStartWith("The BASELINE_JSON binding ");
          expect(body.message).toMatch(message);
          messages.add(body.message);
        }
        expect(messages.size).toBe(1);
        const lines = await loggedLines(worker, (line) => line.includes('"event":"misconfigured"'));
        expect(lines).toHaveLength(1);
        shown.push(...worker.logs);
        for (const text of shown) {
          expect(text).not.toContain(MARKER);
          expect(text).not.toContain(String(MARKED_NUMBER));
        }
      });
      expect(await storedRows(persistDir)).toEqual(before);
    },
  );

  test("does not hide a missing ADMIN_TOKEN, which stays required", async () => {
    await withWorker(
      await newStorage(),
      JSON.stringify(FIRST),
      async (worker) => {
        const response = await worker.fetch("/__admin/health");
        expect(response.status).toBe(500);
        expect(((await response.json()) as { message: string }).message).toContain(
          "The ADMIN_TOKEN binding is not set",
        );
      },
      { PUBLIC_BASE_URL },
    );
  });
});

describe("a BASELINE_JSON that fails while it is loaded", () => {
  /**
   * A valid file within every limit whose one user no longer fits a row once each keyword has its
   * put-code and dates: the harness's workerd refuses more than 2,200,000 bytes
   * (.memory/miniflare4-sqlite-row-limit.md).
   */
  function tooLargeToStore(): string {
    const keywords = Array.from({ length: 1650 }, () => ({ content: "k", visibility: "public" }));
    const file = (padding: string) =>
      JSON.stringify({
        clients: [marked],
        users: [{ ...user(`${MARKER}${padding}`), orcid: "0000-0002-1825-0097", keywords }],
      });
    return file("x".repeat(WORKER_CAP - file("").length));
  }

  /**
   * A valid file whose one client fits its baseline row and not its own, which holds the client_id
   * twice, as a column and in the record: over half of that same limit.
   */
  const tooLargeToRestore = () =>
    JSON.stringify({
      clients: [{ ...marked, client_id: `${MARKER}${"x".repeat(1_200_000)}`, name: "Long" }],
      users: [{ ...user(MARKER), orcid: "0000-0002-1825-0097" }],
    });

  test.each([
    ["a user, in the baseline", tooLargeToStore],
    ["a client, on the reset to it", tooLargeToRestore],
  ])(
    "too large for a row (%s): a 500 that shows none of it, and new storage is left empty",
    async (_label, value) => {
      const persistDir = await newStorage();
      await withWorker(persistDir, value(), async (worker) => {
        const response = await worker.fetch("/__admin/health");
        expect(response.status).toBe(500);
        const text = await response.text();
        expect(text).toContain("The BASELINE_JSON binding holds a user or client too large");
        await loggedLines(worker, (line) => line.includes('"event":"misconfigured"'));
        for (const shown of [text, ...worker.logs]) {
          expect(shown).not.toContain(MARKER);
          expect(shown).not.toContain("0000-0002-1825-0097");
        }
      });
      // A store with a schema and no baseline would skip the starter users.
      await withWorker(persistDir, undefined, async (worker) => {
        expect(await names(worker)).toEqual(namesOf(STARTER_USERS_FILE));
      });
    },
  );

  // SQLite itself refuses the write, at the digest and then at the last of the users, so each half
  // is seen to fail after the other could have been written. Its message carries the marker, as one
  // that quoted the value would.
  test.each([
    ["the digest", `INSERT ON meta WHEN NEW.key = '${DIGEST_KEY}'`],
    ["the digest", `UPDATE ON meta WHEN NEW.key = '${DIGEST_KEY}'`],
    ["the users", "INSERT ON users"],
    ["the clock", "UPDATE ON meta WHEN NEW.key = 'clock_offset_ms'"],
  ])("a write of %s that fails (%s) leaves the old digest and every row", async (_label, event) => {
    const { persistDir } = await storageWithLiveState();
    const before = await storedRows(persistDir);
    await withDatabase(persistDir, (db) =>
      db.run(`CREATE TRIGGER refuse BEFORE ${event} BEGIN SELECT RAISE(ABORT, '${MARKER}'); END`),
    );
    await withWorker(persistDir, JSON.stringify(SECOND), async (worker) => {
      const response = await worker.fetch("/__admin/health");
      // An upsert of a key that exists fires the insert trigger too, so every case fails.
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({
        error: "misconfigured",
        message:
          "The BASELINE_JSON binding could not be loaded into Durable Object storage (the value " +
          "is not shown), so what was stored is unchanged. The next request tries again.",
      });
      const failures = await loggedLines(worker, (line) => line.includes("deploy_baseline_failed"));
      expect(failures.map((line) => JSON.parse(line))).toEqual([
        {
          ts: expect.any(String),
          level: "error",
          event: "deploy_baseline_failed",
          error_class: "Error",
        },
      ]);
      expect([text, ...worker.logs].join("\n")).not.toContain(MARKER);
    });
    expect(await storedRows(persistDir)).toEqual(before);

    // With the fault gone, the next start loads what this one could not.
    await withDatabase(persistDir, (db) => db.run("DROP TRIGGER refuse"));
    await withWorker(persistDir, JSON.stringify(SECOND), async (worker) => {
      expect(await names(worker)).toEqual(namesOf(SECOND));
    });
  });
});

describe("creates after a baseline with a very large put-code", () => {
  test.each([
    ["the largest allowed", MAX_PUT_CODE, 200],
    ["one more", MAX_PUT_CODE + 1, 400],
    ["one below the last safe integer", Number.MAX_SAFE_INTEGER - 1, 400],
  ])(
    "%s: each create gets a put-code of its own, and the Worker still answers",
    async (_label, largest, status) => {
      await withWorker(await newStorage(), undefined, async (worker) => {
        const { upload, created } = await createAfterPutCode(async (method, path, body) => {
          const response = await worker.fetch(path, {
            method,
            headers: { ...AUTH, "content-type": "application/json" },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
          return { status: response.status, json: await response.json() };
        }, largest);
        expect(upload).toBe(status);
        if (status === 200) expect(created).toEqual([1, 2, 3].map((n) => largest + n));
      });
    },
  );
});

describe("the hosted entry", () => {
  test.each([
    ["a valid", JSON.stringify(FIRST)],
    ["an invalid", MARKER],
  ])("ignores %s BASELINE_JSON: a tenant starts with the starter users", async (_label, value) => {
    const wrangler = await readWranglerConfig("wrangler.hosted.toml");
    const hosted = await bundleWorker(join(await newStorage(), "out"), {
      config: "wrangler.hosted.toml",
    });
    const issuer = await startTestIssuer("orcid-mock-hosted");
    const worker = await startWorker({
      bundle: hosted,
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
        PUBLIC_BASE_URL: "https://hosted.example.test",
        ADMIN_TOKEN,
        // A test value, never a real secret.
        TENANT_ID_KEY: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
        TEST_ONLY_OIDC_ISSUER: issuer.url,
        ALLOWED_OWNER_IDS: TEST_OWNER_ID,
        BASELINE_JSON: value,
      },
      quiet: true,
    });
    try {
      const created = await worker.fetch("/tenants", {
        method: "POST",
        headers: { authorization: `Bearer ${await issuer.token()}` },
      });
      expect(created.status).toBe(201);
      const { base_url } = (await created.json()) as { base_url: string };
      const health = await worker.fetch(`${new URL(base_url).pathname}/__admin/health`);
      expect(await health.json()).toEqual({
        status: "ok",
        users: STARTER_USERS_FILE.users.length,
        clients: STARTER_USERS_FILE.clients.length,
      });
    } finally {
      await worker.stop();
      issuer.stop();
    }
  });
});
