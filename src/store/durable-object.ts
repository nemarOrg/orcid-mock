// The Durable Object store of Architecture Decision Record (ADR) 0012: the frozen Store interface
// on the Structured Query Language (SQL) storage of a SQLite-backed Durable Object, one object per
// tenant (ADR 0011). Unlike MemoryStore it outlives a release, so its storage carries a schema
// version and migrations that only move forward.
//
// Every record is JSON text, with the keys it is looked up by as columns, so writing and reading
// a record copies it, as MemoryStore's structuredClone does.
// No method awaits between its reads and its writes: every method that runs more than one
// statement, or reads before it writes, runs them in one `transactionSync`, which rolls back when
// its callback throws. Every cursor is read to its end with `toArray()` as soon as it is made.
// No work happens at module scope (ADR 0002).
import {
  type AuthCode,
  ClockRangeError,
  MAX_DATE_MS,
  type ScopeName,
  type Session,
  type SigningKey,
  type Snapshot,
  type Store,
  type StoredClient,
  type StoredUser,
  type TokenRecord,
} from "./types";

// The structural types of the few storage calls used here, declared instead of depending on
// @cloudflare/workers-types, whose globals clash with the portable type check (ADR 0012).

/** A value that SQLite storage binds to a statement or returns in a row. */
export type SqlStorageValue = ArrayBuffer | string | number | null;

/** The cursor `sql.exec` returns; only `toArray()` is used, so a cursor is never left half-read. */
export interface SqlStorageCursor<T> {
  toArray(): T[];
}

/** What this store uses of a SQLite-backed Durable Object's `ctx.storage`. */
export interface DurableObjectSqlStorage {
  sql: {
    exec<T extends Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: SqlStorageValue[]
    ): SqlStorageCursor<T>;
  };
  /** Runs the callback in a transaction that rolls back if it throws; the callback is synchronous. */
  transactionSync<T>(closure: () => T): T;
}

type Sql = DurableObjectSqlStorage["sql"];

/**
 * Migration `n` (1-based) moves storage from version `n - 1` to version `n`.
 * Append only: a released migration is never edited, removed, or reordered, because storage that
 * an earlier release migrated has already run it.
 */
const MIGRATIONS: ReadonlyArray<(sql: Sql) => void> = [
  // 1: the schema of the first release with this store. `users` and `clients` have an INTEGER
  // PRIMARY KEY, which SQLite keeps stable, so ordering by it gives insertion order.
  // `tokens.refresh_token` is the refresh-token index: it is set on the one token that a refresh
  // token finds and null on any other (see #insertToken), which the unique index enforces.
  (sql) => {
    for (const statement of [
      "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      "CREATE TABLE users (seq INTEGER PRIMARY KEY, orcid TEXT NOT NULL UNIQUE, record TEXT NOT NULL)",
      "CREATE TABLE clients (seq INTEGER PRIMARY KEY, client_id TEXT NOT NULL UNIQUE, record TEXT NOT NULL)",
      "CREATE TABLE codes (code TEXT PRIMARY KEY, orcid TEXT NOT NULL, record TEXT NOT NULL)",
      "CREATE INDEX codes_by_orcid ON codes (orcid)",
      "CREATE TABLE tokens (access_token TEXT PRIMARY KEY, refresh_token TEXT, orcid TEXT, record TEXT NOT NULL)",
      "CREATE UNIQUE INDEX tokens_by_refresh_token ON tokens (refresh_token)",
      "CREATE INDEX tokens_by_orcid ON tokens (orcid)",
      "CREATE TABLE sessions (id TEXT PRIMARY KEY, orcid TEXT NOT NULL, record TEXT NOT NULL)",
      "CREATE INDEX sessions_by_orcid ON sessions (orcid)",
    ]) {
      sql.exec(statement).toArray();
    }
  },
];

/** The schema version this code writes: the number of the last migration. */
export const SCHEMA_VERSION = MIGRATIONS.length;

// The keys of the `meta` table. Each value is JSON text.
const SCHEMA_VERSION_KEY = "schema_version";
const NEXT_PUT_CODE_KEY = "next_put_code";
const NEXT_MINT_SEQ_KEY = "next_mint_seq";
const CLOCK_OFFSET_KEY = "clock_offset_ms";
const SIGNING_KEY_KEY = "signing_key";
// The baseline is one row per user and per client, and one for the counters, because a row holds
// at most 8 MB on Cloudflare and a whole snapshot could exceed it (ADR 0012); the test harness's
// workerd refuses more than 2,200,000 bytes (.memory/miniflare4-sqlite-row-limit.md).
// The fixed-width index in each key keeps the snapshot's order when the keys are sorted.
const BASELINE_PREFIX = "baseline/";
const BASELINE_COUNTERS_KEY = "baseline/counters";
const BASELINE_USER_PREFIX = "baseline/user/";
const BASELINE_CLIENT_PREFIX = "baseline/client/";
const BASELINE_INDEX_WIDTH = 8;
// The SHA-256 digest of the deploy-time baseline last loaded (ADR 0030). It is outside
// BASELINE_PREFIX, so `setBaseline`, the admin upload, replaces the baseline and keeps it. A store
// without it is one no deploy-time baseline was ever loaded into, so it needs no migration.
const DEPLOY_BASELINE_KEY = "deploy_baseline_sha256";

/** The most expired codes, or sessions, that one putCode, or putSession, deletes. */
const SWEEP_LIMIT = 100;
/** The tables whose expired rows a write sweeps, each with its key column. */
const SWEPT = { codes: "code", sessions: "id" } as const;

/**
 * orcid-mock choice: a client keeps at most 10,000 tokens, revoked and expired ones included, and
 * storing one more deletes its oldest. ORCID keeps a token for 20 years, and a mock reachable on
 * the network cannot (ADR 0012).
 */
const MAX_TOKENS_PER_CLIENT = 10_000;

/** The counters of a store that has no baseline yet, as MemoryStore starts. */
const EMPTY_COUNTERS: Pick<Snapshot, "next_put_code" | "next_mint_seq"> = {
  next_put_code: 1000,
  next_mint_seq: 1,
};

/** Every scope name, so a stored scope list can be checked; the type requires each exactly once. */
const SCOPE_NAMES: Record<ScopeName, true> = {
  "/authenticate": true,
  openid: true,
  "/read-limited": true,
  "/read-public": true,
};

/** Storage this code cannot open: a schema version newer than it knows, or an unreadable one. */
export class StoreVersionError extends Error {
  override name = "StoreVersionError";
  /** The version found, or null when there was none that could be read. */
  readonly storedVersion: number | null;

  constructor(message: string, storedVersion: number | null, options?: ErrorOptions) {
    super(message, options);
    this.storedVersion = storedVersion;
  }
}

/** A stored record or meta value that is not JSON, not the expected shape, or lacks a field. */
export class StoredRecordError extends Error {
  override name = "StoredRecordError";
  /** What was being read: "token", "user", "meta", and so on. */
  readonly kind: string;
  /** The field (or meta key) at fault, or null when the whole value is unreadable. */
  readonly field: string | null;

  constructor(message: string, kind: string, field: string | null, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
    this.field = field;
  }
}

/** A record too large for one row of storage; the write it belonged to was rolled back. */
export class RecordTooLargeError extends RangeError {
  override name = "RecordTooLargeError";
  /** What was being written, such as `user 0000-0002-1825-0097`. */
  readonly what: string;
  /** The record's size as UTF-8 JSON. */
  readonly bytes: number;

  constructor(what: string, bytes: number, options?: ErrorOptions) {
    super(
      `The ${what} is ${bytes} bytes as JSON, too large for one row of Durable Object storage, ` +
        "which holds at most 8 MB on Cloudflare and less under some local runtimes; " +
        "nothing of this write was stored.",
      options,
    );
    this.what = what;
    this.bytes = bytes;
  }
}

type JsonObject = Record<string, unknown>;

const isString = (value: unknown): value is string => typeof value === "string";
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value);
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** Only that it is an object: the import that uses the key checks its material. */
const isJsonWebKey = (value: unknown): value is JsonWebKey => isObject(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const isScopeList = (value: unknown): value is ScopeName[] =>
  Array.isArray(value) && value.every((item) => isString(item) && Object.hasOwn(SCOPE_NAMES, item));
const orNull =
  <T>(accepts: (value: unknown) => value is T) =>
  (value: unknown): value is T | null =>
    value === null || accepts(value);

/** JSON.parse that reports text which is not JSON as a StoredRecordError. */
function parseStored(text: string, kind: string, field: string | null): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const where = field === null ? `A stored ${kind}` : `The ${kind} value ${field}`;
    throw new StoredRecordError(`${where} is not JSON`, kind, field, { cause: error });
  }
}

/**
 * Reads a stored record tolerantly (ADR 0012): a field the reader does not ask for never fails a
 * read, and an optional field that is missing takes its default, so a release can add a field
 * without a migration. A field that is present must have the right kind, or the read throws a
 * StoredRecordError naming it.
 */
class RecordReader<T> {
  readonly #fields: JsonObject;
  readonly #kind: string;

  constructor(text: string, kind: string) {
    const parsed = parseStored(text, kind, null);
    if (!isObject(parsed)) {
      throw new StoredRecordError(`A stored ${kind} is not a JSON object`, kind, null);
    }
    this.#fields = parsed;
    this.#kind = kind;
  }

  /** A required field of the accepted kind. */
  required<V>(key: keyof T & string, accepts: (value: unknown) => value is V, kind: string): V {
    const value = this.#fields[key];
    if (value === undefined) {
      throw new StoredRecordError(`A stored ${this.#kind} has no ${key}`, this.#kind, key);
    }
    return this.#check(key, value, accepts, kind);
  }

  /** An optional field: the fallback when it is missing, and of the accepted kind otherwise. */
  optional<V>(
    key: keyof T & string,
    accepts: (value: unknown) => value is V,
    kind: string,
    fallback: V,
  ): V {
    const value = this.#fields[key];
    return value === undefined ? fallback : this.#check(key, value, accepts, kind);
  }

  /** The whole parsed record, for a reader that has checked the fields it needs. */
  asWritten(): T {
    return this.#fields as T;
  }

  #check<V>(key: string, value: unknown, accepts: (value: unknown) => value is V, kind: string): V {
    if (!accepts(value)) {
      throw new StoredRecordError(
        `A stored ${this.#kind} has a ${key} that is not ${kind}`,
        this.#kind,
        key,
      );
    }
    return value;
  }
}

/**
 * A user is the fixture loader's normalized record, nested several levels deep. Once its required
 * `orcid` and `name` are checked it is returned as written: its absent optional sections stay
 * absent, and a field the code does not know passes through untouched, because stripping it would
 * need a copy of the fixture schema inside the store (ADR 0012).
 */
function readUser(text: string): StoredUser {
  const r = new RecordReader<StoredUser>(text, "user");
  r.required("orcid", isNonEmptyString, "a non-empty string");
  r.required("name", isObject, "an object");
  return r.asWritten();
}

function readClient(text: string): StoredClient {
  const r = new RecordReader<StoredClient>(text, "client");
  return {
    client_id: r.required("client_id", isString, "a string"),
    client_secret: r.required("client_secret", isString, "a string"),
    name: r.required("name", isString, "a string"),
    redirect_uris: r.required("redirect_uris", isStringArray, "a list of strings"),
    member: r.optional("member", isBoolean, "a boolean", false),
  };
}

function readCode(text: string): AuthCode {
  const r = new RecordReader<AuthCode>(text, "authorization code");
  return {
    code: r.required("code", isString, "a string"),
    client_id: r.required("client_id", isString, "a string"),
    orcid: r.required("orcid", isString, "a string"),
    scopes: r.required("scopes", isScopeList, "a list of scope names"),
    redirect_uri: r.required("redirect_uri", isString, "a string"),
    nonce: r.optional("nonce", orNull(isString), "a string or null", null),
    auth_time_ms: r.required("auth_time_ms", isFiniteNumber, "a finite number"),
    amr: r.optional("amr", orNull(isString), "a string or null", null),
    expires_at_ms: r.required("expires_at_ms", isFiniteNumber, "a finite number"),
  };
}

function readToken(text: string): TokenRecord {
  const r = new RecordReader<TokenRecord>(text, "token");
  return {
    access_token: r.required("access_token", isString, "a string"),
    refresh_token: r.required("refresh_token", isString, "a string"),
    client_id: r.required("client_id", isString, "a string"),
    orcid: r.optional("orcid", orNull(isString), "a string or null", null),
    scopes: r.required("scopes", isScopeList, "a list of scope names"),
    issued_at_ms: r.required("issued_at_ms", isFiniteNumber, "a finite number"),
    expires_at_ms: r.required("expires_at_ms", isFiniteNumber, "a finite number"),
    revoked: r.optional("revoked", isBoolean, "a boolean", false),
    auth_time_ms: r.optional(
      "auth_time_ms",
      orNull(isFiniteNumber),
      "a finite number or null",
      null,
    ),
    nonce: r.optional("nonce", orNull(isString), "a string or null", null),
  };
}

function readSession(text: string): Session {
  const r = new RecordReader<Session>(text, "session");
  return {
    id: r.required("id", isString, "a string"),
    orcid: r.required("orcid", isString, "a string"),
    auth_time_ms: r.required("auth_time_ms", isFiniteNumber, "a finite number"),
    expires_at_ms: r.required("expires_at_ms", isFiniteNumber, "a finite number"),
  };
}

function readSigningKey(text: string): SigningKey {
  const r = new RecordReader<SigningKey>(text, "signing key");
  return {
    kid: r.required("kid", isString, "a string"),
    private_jwk: r.required("private_jwk", isJsonWebKey, "an object"),
    public_jwk: r.required("public_jwk", isJsonWebKey, "an object"),
    created_ms: r.required("created_ms", isFiniteNumber, "a finite number"),
  };
}

function readCounters(text: string): Pick<Snapshot, "next_put_code" | "next_mint_seq"> {
  const r = new RecordReader<Snapshot>(text, "baseline counter row");
  return {
    next_put_code: r.required("next_put_code", isSafeInteger, "an integer"),
    next_mint_seq: r.required("next_mint_seq", isSafeInteger, "an integer"),
  };
}

function baselineKey(prefix: string, index: number): string {
  return `${prefix}${String(index).padStart(BASELINE_INDEX_WIDTH, "0")}`;
}

/**
 * The half-open key range `[prefix, end)` that holds exactly the keys starting with `prefix`, for
 * a range scan that the primary-key index serves, which `LIKE` would not.
 */
function prefixRange(prefix: string): [string, string] {
  const last = prefix.charCodeAt(prefix.length - 1);
  return [prefix, `${prefix.slice(0, -1)}${String.fromCharCode(last + 1)}`];
}

/** Whether the storage has the `meta` table, which migration 1 creates; reads only. */
function hasMetaTable(sql: Sql): boolean {
  const query = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'";
  return sql.exec(query).toArray().length > 0;
}

/** Whether SQLite refused a value or row for its size. */
function isTooBig(error: unknown): boolean {
  return error instanceof Error && error.message.includes("SQLITE_TOOBIG");
}

interface RecordRow extends Record<string, SqlStorageValue> {
  record: string;
}
interface TokenRow extends RecordRow {
  access_token: string;
}
interface ValueRow extends Record<string, SqlStorageValue> {
  value: string;
}
interface CountRow extends Record<string, SqlStorageValue> {
  count: number;
}

export class DurableObjectStore implements Store {
  readonly #storage: DurableObjectSqlStorage;

  /**
   * Whether this storage already holds a store, without writing anything: opening a store creates
   * its schema, so an object that must answer without writing (an expired or never-created tenant,
   * ADR 0013) asks this first.
   */
  static exists(storage: DurableObjectSqlStorage): boolean {
    return hasMetaTable(storage.sql);
  }

  /**
   * Opens the store, applying every migration above the stored schema version (absent means 0)
   * in one transaction that also records the new version, so a migration that throws leaves the
   * storage as it was.
   * Throws a StoreVersionError, and changes nothing, when the stored version is newer than this
   * code knows or is not a version at all.
   */
  constructor(storage: DurableObjectSqlStorage) {
    this.#storage = storage;
    storage.transactionSync(() => {
      const stored = this.#storedSchemaVersion();
      if (stored > SCHEMA_VERSION) {
        throw new StoreVersionError(
          `This storage has schema version ${stored}, newer than version ${SCHEMA_VERSION}, ` +
            "the latest this orcid-mock release knows: a later release migrated it, and " +
            "orcid-mock cannot be downgraded over such storage. Deploy that release or a later one.",
          stored,
        );
      }
      if (stored === SCHEMA_VERSION) return;
      for (const migrate of MIGRATIONS.slice(stored)) migrate(storage.sql);
      this.#setMeta(SCHEMA_VERSION_KEY, SCHEMA_VERSION);
    });
  }

  async getUser(orcid: string): Promise<StoredUser | null> {
    const [row] = this.#all<RecordRow>("SELECT record FROM users WHERE orcid = ?", orcid);
    return row ? readUser(row.record) : null;
  }

  async listUsers(): Promise<StoredUser[]> {
    return this.#all<RecordRow>("SELECT record FROM users ORDER BY seq").map((row) =>
      readUser(row.record),
    );
  }

  async insertUser(user: StoredUser): Promise<"created" | "conflict"> {
    return this.#storage.transactionSync(() => {
      if (this.#hasUser(user.orcid)) return "conflict";
      this.#write(
        `user ${user.orcid}`,
        JSON.stringify(user),
        "INSERT INTO users (orcid, record) VALUES (?, ?)",
        user.orcid,
      );
      return "created";
    });
  }

  async upsertUser(user: StoredUser): Promise<"created" | "replaced"> {
    return this.#storage.transactionSync(() => {
      const existed = this.#hasUser(user.orcid);
      // An upsert keeps the row, and so its place in the order, when the user exists.
      this.#write(
        `user ${user.orcid}`,
        JSON.stringify(user),
        "INSERT INTO users (orcid, record) VALUES (?, ?) " +
          "ON CONFLICT (orcid) DO UPDATE SET record = excluded.record",
        user.orcid,
      );
      return existed ? "replaced" : "created";
    });
  }

  async deleteUser(orcid: string): Promise<boolean> {
    return this.#storage.transactionSync(() => {
      const existed = this.#hasUser(orcid);
      this.#all("DELETE FROM users WHERE orcid = ?", orcid);
      this.#all("DELETE FROM codes WHERE orcid = ?", orcid);
      // A deleted token takes its refresh-token index entry with it.
      this.#all("DELETE FROM tokens WHERE orcid = ?", orcid);
      this.#all("DELETE FROM sessions WHERE orcid = ?", orcid);
      return existed;
    });
  }

  async getClient(clientId: string): Promise<StoredClient | null> {
    const [row] = this.#all<RecordRow>("SELECT record FROM clients WHERE client_id = ?", clientId);
    return row ? readClient(row.record) : null;
  }

  async listClients(): Promise<StoredClient[]> {
    return this.#all<RecordRow>("SELECT record FROM clients ORDER BY seq").map((row) =>
      readClient(row.record),
    );
  }

  async upsertClient(client: StoredClient): Promise<"created" | "replaced"> {
    return this.#storage.transactionSync(() => {
      const existed =
        this.#all("SELECT 1 FROM clients WHERE client_id = ?", client.client_id).length > 0;
      this.#write(
        `client ${client.client_id}`,
        JSON.stringify(client),
        "INSERT INTO clients (client_id, record) VALUES (?, ?) " +
          "ON CONFLICT (client_id) DO UPDATE SET record = excluded.record",
        client.client_id,
      );
      return existed ? "replaced" : "created";
    });
  }

  async putCode(code: AuthCode): Promise<void> {
    this.#storage.transactionSync(() => {
      this.#sweepExpired("codes");
      this.#write(
        `authorization code for client ${code.client_id}`,
        JSON.stringify(code),
        "INSERT OR REPLACE INTO codes (code, orcid, record) VALUES (?, ?, ?)",
        code.code,
        code.orcid,
      );
    });
  }

  async consumeCode(code: string): Promise<AuthCode | null> {
    return this.#storage.transactionSync(() => {
      const [row] = this.#all<RecordRow>("SELECT record FROM codes WHERE code = ?", code);
      if (!row) return null;
      this.#all("DELETE FROM codes WHERE code = ?", code);
      return readCode(row.record);
    });
  }

  async putTokens(token: TokenRecord): Promise<void> {
    this.#storage.transactionSync(() => this.#insertToken(JSON.stringify(token), token));
  }

  async getAccessToken(accessToken: string): Promise<TokenRecord | null> {
    const [row] = this.#all<RecordRow>(
      "SELECT record FROM tokens WHERE access_token = ?",
      accessToken,
    );
    return row ? readToken(row.record) : null;
  }

  async getRefreshToken(refreshToken: string): Promise<TokenRecord | null> {
    const row = this.#byRefresh(refreshToken);
    return row ? readToken(row.record) : null;
  }

  async rotateRefresh(
    oldRefreshToken: string,
    next: TokenRecord,
    revokeOld: boolean,
  ): Promise<TokenRecord | null> {
    return this.#storage.transactionSync(() => {
      const row = this.#byRefresh(oldRefreshToken);
      if (!row) return null;
      const old = readToken(row.record);
      if (old.revoked) return null;
      if (revokeOld) this.#markRevoked(row.access_token, old);
      const text = JSON.stringify(next);
      this.#insertToken(text, next);
      return readToken(text);
    });
  }

  async revoke(token: string): Promise<boolean> {
    return this.#storage.transactionSync(() => {
      const [byAccess] = this.#all<TokenRow>(
        "SELECT access_token, record FROM tokens WHERE access_token = ?",
        token,
      );
      const row = byAccess ?? this.#byRefresh(token);
      if (!row) return false;
      this.#markRevoked(row.access_token, readToken(row.record));
      return true;
    });
  }

  async putSession(session: Session): Promise<void> {
    this.#storage.transactionSync(() => {
      this.#sweepExpired("sessions");
      this.#write(
        `session for ${session.orcid}`,
        JSON.stringify(session),
        "INSERT OR REPLACE INTO sessions (id, orcid, record) VALUES (?, ?, ?)",
        session.id,
        session.orcid,
      );
    });
  }

  async getSession(id: string): Promise<Session | null> {
    const [row] = this.#all<RecordRow>("SELECT record FROM sessions WHERE id = ?", id);
    return row ? readSession(row.record) : null;
  }

  async deleteSession(id: string): Promise<void> {
    this.#all("DELETE FROM sessions WHERE id = ?", id);
  }

  async nextPutCode(): Promise<number> {
    return this.#draw(NEXT_PUT_CODE_KEY, EMPTY_COUNTERS.next_put_code);
  }

  async nextMintSeq(): Promise<number> {
    return this.#draw(NEXT_MINT_SEQ_KEY, EMPTY_COUNTERS.next_mint_seq);
  }

  async clockOffsetMs(): Promise<number> {
    return this.#clockOffset();
  }

  async advanceClock(seconds: number): Promise<number> {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new ClockRangeError("advanceClock expects a finite, non-negative number of seconds");
    }
    return this.#storage.transactionSync(() => {
      const next = this.#clockOffset() + seconds * 1000;
      // Date.now() + offset must stay a valid Date, or every expiry computation turns into NaN.
      if (!Number.isFinite(next) || Date.now() + next > MAX_DATE_MS) {
        throw new ClockRangeError(
          "advanceClock would move the clock past the end of the Date range",
        );
      }
      this.#setMeta(CLOCK_OFFSET_KEY, next);
      return next;
    });
  }

  async getSigningKey(): Promise<SigningKey | null> {
    const text = this.#getMetaText(SIGNING_KEY_KEY);
    return text === null ? null : readSigningKey(text);
  }

  async putSigningKeyIfAbsent(key: SigningKey): Promise<SigningKey> {
    return this.#storage.transactionSync(() => {
      const stored = this.#getMetaText(SIGNING_KEY_KEY);
      if (stored !== null) return readSigningKey(stored);
      const text = JSON.stringify(key);
      this.#write(
        `signing key ${key.kid}`,
        text,
        "INSERT INTO meta (key, value) VALUES (?, ?)",
        SIGNING_KEY_KEY,
      );
      return readSigningKey(text);
    });
  }

  async setBaseline(snapshot: Snapshot): Promise<void> {
    this.#storage.transactionSync(() => this.#replaceBaseline(snapshot));
  }

  /**
   * Loads the baseline a deploy configured, as `setBaseline` does, unless `digest`, the digest of
   * its text, is the one stored by the last such load: then it changes nothing and returns false.
   * The comparison, the baseline, the reset, and the new digest are one transaction, so storage
   * never holds the digest of one baseline with the users of another (ADR 0030).
   * Not part of `Store`: only the self-hosted Worker has a deploy-time baseline.
   */
  loadDeployBaseline(snapshot: Snapshot, digest: string): boolean {
    return this.#storage.transactionSync(() => {
      if (this.#getMetaText(DEPLOY_BASELINE_KEY) === JSON.stringify(digest)) return false;
      this.#setMeta(DEPLOY_BASELINE_KEY, digest);
      this.#replaceBaseline(snapshot);
      return true;
    });
  }

  async reset(): Promise<void> {
    this.#storage.transactionSync(() => this.#restoreBaseline());
  }

  /** Stores the snapshot as the baseline and resets to it. Runs inside the caller's transaction. */
  #replaceBaseline(snapshot: Snapshot): void {
    this.#all("DELETE FROM meta WHERE key >= ? AND key < ?", ...prefixRange(BASELINE_PREFIX));
    this.#setMeta(BASELINE_COUNTERS_KEY, {
      next_put_code: snapshot.next_put_code,
      next_mint_seq: snapshot.next_mint_seq,
    });
    snapshot.users.forEach((user, index) => {
      this.#write(
        `baseline user ${user.orcid}`,
        JSON.stringify(user),
        "INSERT INTO meta (key, value) VALUES (?, ?)",
        baselineKey(BASELINE_USER_PREFIX, index),
      );
    });
    snapshot.clients.forEach((client, index) => {
      this.#write(
        `baseline client ${client.client_id}`,
        JSON.stringify(client),
        "INSERT INTO meta (key, value) VALUES (?, ?)",
        baselineKey(BASELINE_CLIENT_PREFIX, index),
      );
    });
    this.#restoreBaseline();
  }

  /**
   * Users, clients, and counters back to the baseline; codes, tokens, sessions, and the clock
   * offset cleared. The signing key is kept (ADR 0006): a client that cached the JSON Web Key Set
   * stays valid across resets. Runs inside the caller's transaction, so a baseline row that cannot
   * be read leaves everything as it was.
   */
  #restoreBaseline(): void {
    for (const table of ["users", "clients", "codes", "tokens", "sessions"]) {
      this.#all(`DELETE FROM ${table}`);
    }
    for (const { value } of this.#baselineRows(BASELINE_USER_PREFIX)) {
      const { orcid } = readUser(value);
      this.#write(`user ${orcid}`, value, "INSERT INTO users (orcid, record) VALUES (?, ?)", orcid);
    }
    for (const { value } of this.#baselineRows(BASELINE_CLIENT_PREFIX)) {
      const { client_id } = readClient(value);
      this.#write(
        `client ${client_id}`,
        value,
        "INSERT INTO clients (client_id, record) VALUES (?, ?)",
        client_id,
      );
    }
    const counters = this.#getMetaText(BASELINE_COUNTERS_KEY);
    const { next_put_code, next_mint_seq } =
      counters === null ? EMPTY_COUNTERS : readCounters(counters);
    this.#setMeta(NEXT_PUT_CODE_KEY, next_put_code);
    this.#setMeta(NEXT_MINT_SEQ_KEY, next_mint_seq);
    this.#setMeta(CLOCK_OFFSET_KEY, 0);
  }

  #baselineRows(prefix: string): ValueRow[] {
    return this.#all<ValueRow>(
      "SELECT value FROM meta WHERE key >= ? AND key < ? ORDER BY key",
      ...prefixRange(prefix),
    );
  }

  /** The stored schema version: 0 for storage that has never held a store. */
  #storedSchemaVersion(): number {
    if (!hasMetaTable(this.#storage.sql)) return 0;
    const text = this.#getMetaText(SCHEMA_VERSION_KEY);
    let version: unknown = null;
    try {
      version = text === null ? null : JSON.parse(text);
    } catch (error) {
      throw new StoreVersionError(
        `This storage's schema version is not JSON (found ${text}), so this orcid-mock release ` +
          "cannot tell how to open it.",
        null,
        { cause: error },
      );
    }
    if (!Number.isSafeInteger(version) || (version as number) < 1) {
      throw new StoreVersionError(
        `This storage has a meta table but no readable schema version (found ${text}), ` +
          "so this orcid-mock release cannot tell how to open it.",
        null,
      );
    }
    return version as number;
  }

  /** The token that this refresh token finds, as MemoryStore's refresh index points at it. */
  #byRefresh(refreshToken: string): TokenRow | undefined {
    const [row] = this.#all<TokenRow>(
      "SELECT access_token, record FROM tokens WHERE refresh_token = ?",
      refreshToken,
    );
    return row;
  }

  /**
   * Stores a token under its access token, as MemoryStore's #insertToken does: the refresh token
   * now finds this token alone, so it is cleared from any token that held it, and a token stored
   * before under the same access token is replaced, its refresh token with it. Then the client's
   * tokens beyond MAX_TOKENS_PER_CLIENT go (see #capTokens).
   * Runs inside the caller's transaction.
   */
  #insertToken(text: string, token: TokenRecord): void {
    this.#all(
      "UPDATE tokens SET refresh_token = NULL WHERE refresh_token = ?",
      token.refresh_token,
    );
    this.#write(
      `token for client ${token.client_id}`,
      text,
      "INSERT INTO tokens (access_token, refresh_token, orcid, record) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (access_token) DO UPDATE SET refresh_token = excluded.refresh_token, " +
        "orcid = excluded.orcid, record = excluded.record",
      token.access_token,
      token.refresh_token,
      token.orcid,
    );
    this.#capTokens(token);
  }

  /**
   * Deletes the client's oldest tokens other than `written`, by `issued_at_ms` and then by access
   * token, until the client keeps MAX_TOKENS_PER_CLIENT, `written` among them, as MemoryStore does;
   * a deleted row takes its refresh-token index entry with it. The client and the time are read
   * inside the stored JSON, so the bound needs no column or index (ADR 0012), and the scan runs
   * only once the table holds more tokens than one client may keep. A row that is not JSON is
   * passed over, so it cannot make every later token write fail; a read of it still reports it.
   * Runs inside the caller's transaction.
   */
  #capTokens(written: TokenRecord): void {
    const [total] = this.#all<CountRow>("SELECT COUNT(*) AS count FROM tokens");
    if ((total?.count ?? 0) <= MAX_TOKENS_PER_CLIENT) return;
    this.#all(
      "DELETE FROM tokens WHERE access_token IN (SELECT access_token FROM tokens " +
        "WHERE json_valid(record) AND json_extract(record, '$.client_id') = ? " +
        "AND access_token <> ? " +
        "ORDER BY json_extract(record, '$.issued_at_ms') DESC, access_token DESC " +
        "LIMIT -1 OFFSET ?)",
      written.client_id,
      written.access_token,
      MAX_TOKENS_PER_CLIENT - 1,
    );
  }

  /**
   * Deletes up to SWEEP_LIMIT rows whose record expired before server time, the time every expiry
   * check uses; the caller still checks the expiry of what it reads. The expiry is read inside the
   * stored JSON, so the bound needs no column or index (ADR 0012); a row that is not JSON is passed
   * over, so it cannot make every later write fail, and a read of it still reports it.
   * Runs inside the caller's transaction.
   */
  #sweepExpired(table: keyof typeof SWEPT): void {
    const key = SWEPT[table];
    this.#all(
      `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} ` +
        "WHERE json_valid(record) AND json_extract(record, '$.expires_at_ms') < ? LIMIT ?)",
      Date.now() + this.#clockOffset(),
      SWEEP_LIMIT,
    );
  }

  #markRevoked(accessToken: string, token: TokenRecord): void {
    this.#all(
      "UPDATE tokens SET record = ? WHERE access_token = ?",
      JSON.stringify({ ...token, revoked: true }),
      accessToken,
    );
  }

  #hasUser(orcid: string): boolean {
    return this.#all("SELECT 1 FROM users WHERE orcid = ?", orcid).length > 0;
  }

  #draw(key: string, initial: number): number {
    return this.#storage.transactionSync(() => {
      const value = this.#metaNumber(key, isSafeInteger, "an integer", initial);
      this.#setMeta(key, value + 1);
      return value;
    });
  }

  #clockOffset(): number {
    return this.#metaNumber(CLOCK_OFFSET_KEY, isFiniteNumber, "a finite number", 0);
  }

  /**
   * A number kept in `meta`: the fallback when the row is absent (a store that has never been
   * reset), and a StoredRecordError when the row holds anything but a number of the right kind.
   */
  #metaNumber(
    key: string,
    accepts: (value: unknown) => value is number,
    kind: string,
    fallback: number,
  ): number {
    const text = this.#getMetaText(key);
    if (text === null) return fallback;
    const value = parseStored(text, "meta", key);
    if (!accepts(value)) {
      throw new StoredRecordError(`The meta value ${key} is ${text}, not ${kind}`, "meta", key);
    }
    return value;
  }

  #getMetaText(key: string): string | null {
    const [row] = this.#all<ValueRow>("SELECT value FROM meta WHERE key = ?", key);
    return row ? row.value : null;
  }

  #setMeta(key: string, value: unknown): void {
    this.#all(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      JSON.stringify(value),
    );
  }

  /**
   * Runs one statement that writes `text` as its last binding, and reports a record SQLite refuses
   * for its size as a RecordTooLargeError naming `what`; the caller's transaction rolls back.
   */
  #write(what: string, text: string, query: string, ...keys: SqlStorageValue[]): void {
    try {
      this.#all(query, ...keys, text);
    } catch (error) {
      if (!isTooBig(error)) throw error;
      throw new RecordTooLargeError(what, new TextEncoder().encode(text).byteLength, {
        cause: error,
      });
    }
  }

  /** Runs one statement and reads its cursor to the end. */
  #all<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#storage.sql.exec<T>(query, ...bindings).toArray();
  }
}
