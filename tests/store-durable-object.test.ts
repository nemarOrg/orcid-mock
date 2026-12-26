// DurableObjectStore against the shared Store contract, with every call executing inside workerd,
// the runtime Cloudflare Workers use (Architecture Decision Record (ADR) 0012). The test Worker in
// tests/fixtures/do-store/ is bundled the way a deploy bundles (`wrangler deploy --dry-run`) and
// run through Miniflare with a SQLite-backed Durable Object; the Store this file hands the contract
// turns each method into one request to that object, where the real store runs on real storage.
// Nothing here implements Store in Bun. Each case gets a fresh object, named at random.
//
// Miniflare 4 is used on purpose, as in tests/worker.test.ts: Miniflare 5's
// `dispatchFetch` fails under Bun (.memory/miniflare5-dispatchfetch-under-bun.md).
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare } from "miniflare";
import { parseUsersFile } from "../src/fixtures/load";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import {
  RecordTooLargeError,
  SCHEMA_VERSION,
  StoredRecordError,
  StoreVersionError,
} from "../src/store/durable-object";
import type { Snapshot, Store, StoredUser, TokenRecord } from "../src/store/types";
import {
  decode,
  encode,
  errorFromWire,
  STORE_METHODS,
  type WireResult,
} from "./fixtures/do-store/wire";
import { runStoreContract } from "./helpers/store-contract";

setDefaultTimeout(60_000);

const ROOT = join(import.meta.dir, "..");
/**
 * A value larger than any row limit: Cloudflare documents 8 MB and enforces 8 MiB plus 34 bytes,
 * and the harness's workerd refuses more than 2,200,000 bytes, so no test stores a value between
 * the two (.memory/miniflare4-sqlite-row-limit.md).
 */
const OVER_ROW_LIMIT = 9 * 1024 * 1024;
const CONFIG = join(import.meta.dir, "fixtures", "do-store", "wrangler.toml");

let workDir: string;
let bundle: string;
let compatibilityDate: string;
/** One workerd for the contract and the cases that need no restart; storage stays in memory. */
let shared: Miniflare;

/** Bundles the test Worker the way `wrangler deploy` does, without uploading anything. */
async function bundleTestWorker(outDir: string): Promise<string> {
  const child = Bun.spawn(
    [
      process.execPath,
      "--bun",
      "x",
      "wrangler",
      "deploy",
      "--dry-run",
      "--config",
      CONFIG,
      "--outdir",
      outDir,
    ],
    {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_LOG_PATH: join(outDir, "logs"),
      },
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`wrangler deploy --dry-run exited ${exitCode}\n${stdout}${stderr}`);
  }
  return readFile(join(outDir, "worker.js"), "utf8");
}

/** Starts the bundle in workerd; with a directory, the objects' storage persists there. */
async function startWorkerd(persistDir?: string): Promise<Miniflare> {
  const mf = new Miniflare({
    modules: true,
    script: bundle,
    compatibilityDate,
    durableObjects: { STORE: { className: "StoreHost", useSQLite: true } },
    ...(persistDir === undefined ? {} : { durableObjectsPersist: persistDir }),
  });
  await mf.ready;
  return mf;
}

/** One Durable Object of the test Worker, addressed by name. */
class StoreObject {
  constructor(
    readonly mf: Miniflare,
    readonly name: string = crypto.randomUUID(),
  ) {}

  /** Sends one operation (see tests/fixtures/do-store/worker.ts) and returns its value. */
  async op(operation: string, body?: unknown): Promise<unknown> {
    const response = await this.mf.dispatchFetch(
      `http://do-store.test/objects/${this.name}/${operation}`,
      { method: "POST", body: body === undefined ? undefined : encode(body) },
    );
    const text = await response.text();
    if (response.status !== 200) {
      throw new Error(`${operation} answered ${response.status}: ${text}`);
    }
    const result = decode(text) as WireResult;
    if (!result.ok) throw errorFromWire(result.error);
    return result.value;
  }

  /** A Store whose every method is one `call` to this object. */
  store(): Store {
    const methods = Object.fromEntries(
      STORE_METHODS.map((method) => [
        method,
        (...args: unknown[]) => this.op("call", { method, args }),
      ]),
    );
    return methods as unknown as Store;
  }

  async sql<T>(query: string, ...bindings: Array<string | number | null>): Promise<T[]> {
    return (await this.op("sql", { query, bindings })) as T[];
  }

  /** `schema_version` as stored, read without the store. */
  async schemaVersion(): Promise<unknown> {
    const [row] = await this.sql<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'schema_version'",
    );
    return row === undefined ? undefined : JSON.parse(row.value);
  }
}

function starterSnapshot(): Snapshot {
  const result = parseUsersFile(STARTER_USERS_FILE, 1_000);
  if (!result.ok) throw new Error("the starter fixture must load");
  return result.snapshot;
}

function token(access: string, refresh: string): TokenRecord {
  return {
    access_token: access,
    refresh_token: refresh,
    client_id: "APP-ORCIDMOCK000001",
    orcid: "0000-0002-1825-0097",
    scopes: ["/authenticate", "openid"],
    issued_at_ms: 1_000,
    expires_at_ms: 631_139_518_000,
    revoked: false,
    auth_time_ms: 1_000,
    nonce: "n-0S6_WzA2Mj",
  };
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "orcid-mock-do-store-"));
  const own = Bun.TOML.parse(await Bun.file(CONFIG).text()) as { compatibility_date?: string };
  const repository = Bun.TOML.parse(await Bun.file(join(ROOT, "wrangler.toml")).text()) as {
    compatibility_date?: string;
  };
  // The store runs under the date a deploy of the real Worker uses.
  expect(own.compatibility_date).toBe(repository.compatibility_date as string);
  compatibilityDate = own.compatibility_date as string;
  bundle = await bundleTestWorker(join(workDir, "out"));
  shared = await startWorkerd();
});

afterAll(async () => {
  await shared?.dispose();
  await rm(workDir, { recursive: true, force: true });
});

runStoreContract("DurableObjectStore in workerd", () => new StoreObject(shared).store());

describe("DurableObjectStore storage in workerd", () => {
  const TABLES = ["meta", "users", "clients", "codes", "tokens", "sessions"];
  const tablesIn = async (object: StoreObject): Promise<string[]> =>
    (
      await object.sql<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${TABLES.map(() => "?").join(", ")}) ORDER BY name`,
        ...TABLES,
      )
    ).map((row) => row.name);

  test("opening fresh storage creates the schema at the latest version; exists() writes nothing", async () => {
    const object = new StoreObject(shared);
    expect(await object.op("exists")).toBe(false);
    expect(await object.op("exists")).toBe(false);
    expect(await tablesIn(object)).toEqual([]);

    expect(await object.store().listUsers()).toEqual([]);

    expect(await object.op("exists")).toBe(true);
    expect(await tablesIn(object)).toEqual([...TABLES].sort());
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
    expect(await object.schemaVersion()).toBe(SCHEMA_VERSION);
  });

  test("a store reopened on the same storage, also after a restart, keeps its data and version", async () => {
    const persistDir = join(workDir, "persist");
    const snapshot = starterSnapshot();
    const added: StoredUser = {
      ...(snapshot.users[0] as StoredUser),
      orcid: "0000-0002-1825-0097",
    };
    const first = await startWorkerd(persistDir);
    const object = new StoreObject(first);
    const name = object.name;
    try {
      const store = object.store();
      await store.setBaseline(snapshot);
      expect(await store.insertUser(added)).toBe("created");
      await store.putTokens(token("a1", "r1"));
      await store.putSession({ id: "s1", orcid: added.orcid, auth_time_ms: 1, expires_at_ms: 2 });
      await store.putSigningKeyIfAbsent({
        kid: "kept",
        private_jwk: { kty: "RSA", n: "n", e: "AQAB", d: "d" },
        public_jwk: { kty: "RSA", n: "n", e: "AQAB" },
        created_ms: 1,
      });
      expect(await store.nextPutCode()).toBe(snapshot.next_put_code);
      expect(await store.advanceClock(60)).toBe(60_000);

      // A second store on the same storage, as a new instance of the object would open.
      await object.op("reopen");
      expect((await store.listUsers()).at(-1)).toEqual(added);
      expect(await object.schemaVersion()).toBe(SCHEMA_VERSION);
    } finally {
      await first.dispose();
    }

    const second = await startWorkerd(persistDir);
    try {
      const reopened = new StoreObject(second, name);
      const store = reopened.store();
      expect(await reopened.schemaVersion()).toBe(SCHEMA_VERSION);
      expect(await store.listUsers()).toEqual([...snapshot.users, added]);
      expect(await store.listClients()).toEqual(snapshot.clients);
      expect(await store.getAccessToken("a1")).toEqual(token("a1", "r1"));
      expect(await store.getRefreshToken("r1")).toEqual(token("a1", "r1"));
      expect((await store.getSession("s1"))?.orcid).toBe(added.orcid);
      expect((await store.getSigningKey())?.kid).toBe("kept");
      expect(await store.nextPutCode()).toBe(snapshot.next_put_code + 1);
      expect(await store.clockOffsetMs()).toBe(60_000);
      // The baseline persisted too, so a reset after the restart returns to it.
      await store.reset();
      expect(await store.listUsers()).toEqual(snapshot.users);
      expect((await store.getSigningKey())?.kid).toBe("kept");

      // Storage that a newer release migrated refuses to open after a restart as well.
      await reopened.sql(
        "UPDATE meta SET value = ? WHERE key = 'schema_version'",
        String(SCHEMA_VERSION + 1),
      );
    } finally {
      await second.dispose();
    }

    const third = await startWorkerd(persistDir);
    try {
      const refused = new StoreObject(third, name);
      await expect(refused.store().listUsers()).rejects.toBeInstanceOf(StoreVersionError);
      expect(await refused.schemaVersion()).toBe(SCHEMA_VERSION + 1);
    } finally {
      await third.dispose();
    }
  });

  test("a schema_version above the latest refuses to open, with a clear error, and changes nothing", async () => {
    const object = new StoreObject(shared);
    await object.store().setBaseline(starterSnapshot());
    await object.sql(
      "UPDATE meta SET value = ? WHERE key = 'schema_version'",
      String(SCHEMA_VERSION + 1),
    );

    const refusal = object.op("reopen");
    await expect(refusal).rejects.toBeInstanceOf(StoreVersionError);
    await expect(refusal).rejects.toThrow(
      `schema version ${SCHEMA_VERSION + 1}, newer than version ${SCHEMA_VERSION}`,
    );
    await expect(refusal).rejects.toMatchObject({ storedVersion: SCHEMA_VERSION + 1 });
    expect(await object.schemaVersion()).toBe(SCHEMA_VERSION + 1);
    expect(await object.sql("SELECT orcid FROM users")).toHaveLength(3);
  });

  test("a schema_version that is not a version, or not JSON, refuses to open", async () => {
    const object = new StoreObject(shared);
    await object.store().listUsers();
    const setVersion = (text: string) =>
      object.sql("UPDATE meta SET value = ? WHERE key = 'schema_version'", text);

    await setVersion('"one"');
    await expect(object.op("reopen")).rejects.toBeInstanceOf(StoreVersionError);
    await setVersion("not json");
    const notJson = object.op("reopen");
    await expect(notJson).rejects.toBeInstanceOf(StoreVersionError);
    await expect(notJson).rejects.toMatchObject({ storedVersion: null });
    await expect(notJson).rejects.toThrow("schema version is not JSON (found not json)");
    await object.sql("DELETE FROM meta WHERE key = 'schema_version'");
    await expect(object.op("reopen")).rejects.toThrow("no readable schema version");
  });

  test("a migration that fails leaves the storage as it was", async () => {
    const object = new StoreObject(shared);
    // A table in the way makes migration 1 fail after it has created `meta`.
    await object.sql("CREATE TABLE users (x)");
    await expect(object.store().listUsers()).rejects.toThrow("table users already exists");
    expect(await object.op("exists")).toBe(false);
    expect(await tablesIn(object)).toEqual(["users"]);
  });

  test("records are read tolerantly: unknown fields ignored, missing optional fields defaulted", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.putTokens(token("a1", "r1"));
    // A token row as a release with one more field and without the optional ones might leave it.
    const { nonce: _nonce, auth_time_ms: _auth, revoked: _revoked, ...rest } = token("a1", "r1");
    await object.sql(
      "UPDATE tokens SET record = ? WHERE access_token = 'a1'",
      JSON.stringify({ ...rest, added_by_a_later_release: true }),
    );
    expect(await store.getAccessToken("a1")).toEqual({
      ...token("a1", "r1"),
      nonce: null,
      auth_time_ms: null,
      revoked: false,
    });
    expect(await store.revoke("r1")).toBe(true);
    expect((await store.getRefreshToken("r1"))?.revoked).toBe(true);

    await store.upsertClient({
      client_id: "APP-OLD",
      client_secret: "s",
      name: "Old",
      redirect_uris: ["http://localhost:3000/callback"],
      member: true,
    });
    await object.sql(
      "UPDATE clients SET record = ? WHERE client_id = 'APP-OLD'",
      JSON.stringify({ client_id: "APP-OLD", client_secret: "s", name: "Old", redirect_uris: [] }),
    );
    expect((await store.getClient("APP-OLD"))?.member).toBe(false);
  });

  test("a record that lacks a required field is an error, not a guess", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.putSession({
      id: "s1",
      orcid: "0000-0002-1825-0097",
      auth_time_ms: 1,
      expires_at_ms: 2,
    });
    await object.sql(
      "UPDATE sessions SET record = ? WHERE id = 's1'",
      JSON.stringify({ id: "s1", orcid: "0000-0002-1825-0097", auth_time_ms: 1 }),
    );
    await expect(store.getSession("s1")).rejects.toBeInstanceOf(StoredRecordError);
    await expect(store.getSession("s1")).rejects.toThrow("A stored session has no expires_at_ms");
    await expect(store.getSession("s1")).rejects.toMatchObject({
      kind: "session",
      field: "expires_at_ms",
    });
  });

  test("a field of the wrong kind, or a record that is not JSON, is an error naming it", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.putTokens(token("a1", "r1"));
    const plant = (record: string) =>
      object.sql("UPDATE tokens SET record = ? WHERE access_token = 'a1'", record);
    for (const [field, value, kind] of [
      ["revoked", "yes", "a boolean"],
      ["client_id", null, "a string"],
      ["scopes", "x", "a list of scope names"],
      ["scopes", ["/authenticate", "/write"], "a list of scope names"],
      ["expires_at_ms", null, "a finite number"],
      ["nonce", 7, "a string or null"],
    ] as const) {
      await plant(JSON.stringify({ ...token("a1", "r1"), [field]: value }));
      const read = store.getAccessToken("a1");
      await expect(read).rejects.toBeInstanceOf(StoredRecordError);
      await expect(read).rejects.toMatchObject({ kind: "token", field });
      await expect(read).rejects.toThrow(`A stored token has a ${field} that is not ${kind}`);
    }

    await plant("not json");
    const notJson = store.getAccessToken("a1");
    await expect(notJson).rejects.toBeInstanceOf(StoredRecordError);
    await expect(notJson).rejects.toMatchObject({ kind: "token", field: null });
    await expect(notJson).rejects.toThrow("A stored token is not JSON");

    // A user is passed through as written, but its orcid and name are checked.
    await store.setBaseline(starterSnapshot());
    const [first] = await object.sql<{ orcid: string; record: string }>(
      "SELECT orcid, record FROM users ORDER BY seq LIMIT 1",
    );
    if (!first) throw new Error("the baseline has users");
    for (const [field, value] of [
      ["name", null],
      ["orcid", ""],
    ] as const) {
      await object.sql(
        "UPDATE users SET record = ? WHERE orcid = ?",
        JSON.stringify({ ...JSON.parse(first.record), [field]: value }),
        first.orcid,
      );
      await expect(store.getUser(first.orcid)).rejects.toMatchObject({ kind: "user", field });
    }
  });

  test("a counter or the clock offset that is not a number is an error, not a fallback", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.setBaseline(starterSnapshot());
    const plant = (key: string, text: string) =>
      object.sql("UPDATE meta SET value = ? WHERE key = ?", text, key);

    // A string counter would otherwise count "50", "501", ...; a null one would restart at 1000.
    for (const text of ['"50"', "null", "1.5", "not json"]) {
      await plant("next_put_code", text);
      const draw = store.nextPutCode();
      await expect(draw).rejects.toBeInstanceOf(StoredRecordError);
      await expect(draw).rejects.toMatchObject({ kind: "meta", field: "next_put_code" });
      const [row] = await object.sql<{ value: string }>(
        "SELECT value FROM meta WHERE key = 'next_put_code'",
      );
      expect(row?.value).toBe(text);
    }
    await plant("next_mint_seq", "null");
    await expect(store.nextMintSeq()).rejects.toMatchObject({ field: "next_mint_seq" });

    await plant("clock_offset_ms", '"60000"');
    await expect(store.clockOffsetMs()).rejects.toMatchObject({ field: "clock_offset_ms" });
    await expect(store.advanceClock(1)).rejects.toBeInstanceOf(StoredRecordError);
  });

  test("a value over the row limit fails setBaseline inside its transaction, leaving the old baseline", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    const snapshot = starterSnapshot();
    await store.setBaseline(snapshot);
    await store.upsertUser({ ...(snapshot.users[1] as StoredUser), locked: true });

    // Over 8 MiB, above Cloudflare's limit and the smaller one of the harness's workerd
    // (.memory/miniflare4-sqlite-row-limit.md); the first user would fit, so a write outside one
    // transaction would leave it.
    const huge = structuredClone(snapshot.users[2] as StoredUser);
    huge.name.given_names = "x".repeat(OVER_ROW_LIMIT);
    const oversized: Snapshot = { ...snapshot, users: [snapshot.users[0] as StoredUser, huge] };
    const refusal = store.setBaseline(oversized);
    await expect(refusal).rejects.toBeInstanceOf(RecordTooLargeError);
    await expect(refusal).rejects.toThrow(`The baseline user ${huge.orcid} is `);
    await expect(refusal).rejects.toThrow("at most 8 MB on Cloudflare");
    await expect(refusal).rejects.toMatchObject({ what: `baseline user ${huge.orcid}` });

    expect((await store.listUsers())[1]?.locked).toBe(true);
    await store.reset();
    expect(await store.listUsers()).toEqual(snapshot.users);
  });

  test("a client that fits its baseline row and not its own is refused by name too", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    const snapshot = starterSnapshot();
    await store.setBaseline(snapshot);
    // Its own row holds the client_id twice, as a column and in the record, so an id over half the
    // limit fits only the baseline's row. The limit is the harness's, 2,200,000 bytes.
    const client_id = "x".repeat(1_200_000);
    const long = { ...(snapshot.clients[0] as Snapshot["clients"][0]), client_id };
    const refusal = store.setBaseline({ ...snapshot, clients: [long] });
    await expect(refusal).rejects.toBeInstanceOf(RecordTooLargeError);
    await expect(refusal).rejects.toMatchObject({ what: `client ${client_id}` });
    expect(await store.listClients()).toEqual(snapshot.clients);
  });

  test("a user over the row limit is refused by name and not stored", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    const huge = structuredClone(starterSnapshot().users[0] as StoredUser);
    huge.name.given_names = "x".repeat(OVER_ROW_LIMIT);
    await expect(store.insertUser(huge)).rejects.toThrow(`The user ${huge.orcid} is `);
    await expect(store.upsertUser(huge)).rejects.toBeInstanceOf(RecordTooLargeError);
    expect(await store.getUser(huge.orcid)).toBeNull();
  });

  test("a row that is not JSON blocks no later write: the sweeps and the token bound pass over it", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.listUsers();
    const orcid = "0000-0002-1825-0097";
    await object.sql(
      "INSERT INTO codes (code, orcid, record) VALUES ('bad', ?, 'not json')",
      orcid,
    );
    await object.sql(
      "INSERT INTO sessions (id, orcid, record) VALUES ('bad', ?, 'not json')",
      orcid,
    );
    // More tokens than a client may keep, so the next token write scans them all.
    await object.sql(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10000) " +
        "INSERT INTO tokens (access_token, refresh_token, orcid, record) " +
        "SELECT 'bad-' || i, NULL, NULL, 'not json' FROM n",
    );

    const code = {
      code: "good00",
      client_id: "APP-ORCIDMOCK000001",
      orcid,
      scopes: ["/authenticate" as const],
      redirect_uri: "http://localhost:3000/callback",
      nonce: null,
      auth_time_ms: 1_000,
      amr: null,
      expires_at_ms: Date.now() + 600_000,
    };
    await store.putCode(code);
    const session = { id: "good", orcid, auth_time_ms: 1_000, expires_at_ms: Date.now() + 600_000 };
    await store.putSession(session);
    await store.putTokens(token("a1", "r1"));

    expect(await store.consumeCode("good00")).toEqual(code);
    expect(await store.getSession("good")).toEqual(session);
    expect(await store.getRefreshToken("r1")).toEqual(token("a1", "r1"));
    // The rows that are not JSON stay, for a reset to clear.
    expect(await object.sql("SELECT code FROM codes WHERE record = 'not json'")).toHaveLength(1);
    expect(await object.sql("SELECT id FROM sessions WHERE record = 'not json'")).toHaveLength(1);
    expect(await object.sql("SELECT 1 FROM tokens WHERE record = 'not json'")).toHaveLength(10_000);
  });

  test("rotateRefresh rolls back the revocation when the new token cannot be stored", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    await store.putTokens(token("a1", "r1"));
    const next = { ...token("a2", "r2"), nonce: "x".repeat(OVER_ROW_LIMIT) };
    await expect(store.rotateRefresh("r1", next, true)).rejects.toBeInstanceOf(RecordTooLargeError);
    expect((await store.getRefreshToken("r1"))?.revoked).toBe(false);
    expect(await store.getAccessToken("a2")).toBeNull();
  });

  test("reset rolls back when a baseline row cannot be read, leaving the users as they were", async () => {
    const object = new StoreObject(shared);
    const store = object.store();
    const snapshot = starterSnapshot();
    await store.setBaseline(snapshot);
    await store.upsertUser({ ...(snapshot.users[0] as StoredUser), locked: true });
    // The second baseline user loses its name, after the first has been restored.
    await object.sql(
      "UPDATE meta SET value = ? WHERE key = 'baseline/user/00000001'",
      JSON.stringify({ orcid: (snapshot.users[1] as StoredUser).orcid }),
    );
    await expect(store.reset()).rejects.toMatchObject({ kind: "user", field: "name" });
    const users = await store.listUsers();
    expect(users).toHaveLength(3);
    expect(users[0]?.locked).toBe(true);
  });
});
