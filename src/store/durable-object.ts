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
// at most 8 MB and a whole snapshot could exceed it (ADR 0012). The fixed-width index in each key
// keeps the snapshot's order when the keys are sorted.
const BASELINE_PREFIX = "baseline/";
const BASELINE_COUNTERS_KEY = "baseline/counters";
const BASELINE_USER_PREFIX = "baseline/user/";
const BASELINE_CLIENT_PREFIX = "baseline/client/";
const BASELINE_INDEX_WIDTH = 8;

/** The counters of a store that has no baseline yet, as MemoryStore starts. */
const EMPTY_COUNTERS: Pick<Snapshot, "next_put_code" | "next_mint_seq"> = {
  next_put_code: 1000,
  next_mint_seq: 1,
};

/** Storage this code cannot open: a schema version newer than it knows, or an unreadable one. */
export class StoreVersionError extends Error {
  override name = "StoreVersionError";
}

/** A stored record that is not a JSON object or lacks a field it cannot do without. */
export class StoredRecordError extends Error {
  override name = "StoredRecordError";
}

/**
 * Reads a stored record tolerantly (ADR 0012): fields the reader does not ask for are ignored,
 * and an optional field that is missing takes its default, so a release can add a field without
 * a migration.
 */
function recordReader<T>(text: string, what: string) {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new StoredRecordError(`A stored ${what} is not a JSON object`);
  }
  const fields = parsed as Partial<Record<keyof T, unknown>>;
  return {
    required<K extends keyof T>(key: K): T[K] {
      const value = fields[key];
      if (value === undefined) {
        throw new StoredRecordError(`A stored ${what} has no ${String(key)}`);
      }
      return value as T[K];
    },
    optional<K extends keyof T>(key: K, fallback: T[K]): T[K] {
      const value = fields[key];
      return value === undefined ? fallback : (value as T[K]);
    },
    /** The whole parsed record, for a reader that has checked the fields it needs. */
    asWritten(): T {
      return parsed as T;
    },
  };
}

/**
 * A user is the fixture loader's normalized record, nested several levels deep, and is read as it
 * was written: its optional sections that are absent stay absent, as StoredUser says, and a field
 * no reader knows is passed through untouched rather than mirrored here from the fixture schema.
 */
function readUser(text: string): StoredUser {
  const r = recordReader<StoredUser>(text, "user");
  r.required("orcid");
  r.required("name");
  return r.asWritten();
}

function readClient(text: string): StoredClient {
  const r = recordReader<StoredClient>(text, "client");
  return {
    client_id: r.required("client_id"),
    client_secret: r.required("client_secret"),
    name: r.required("name"),
    redirect_uris: r.required("redirect_uris"),
    member: r.optional("member", false),
  };
}

function readCode(text: string): AuthCode {
  const r = recordReader<AuthCode>(text, "authorization code");
  return {
    code: r.required("code"),
    client_id: r.required("client_id"),
    orcid: r.required("orcid"),
    scopes: r.required("scopes"),
    redirect_uri: r.required("redirect_uri"),
    nonce: r.optional("nonce", null),
    auth_time_ms: r.required("auth_time_ms"),
    amr: r.optional("amr", null),
    expires_at_ms: r.required("expires_at_ms"),
  };
}

function readToken(text: string): TokenRecord {
  const r = recordReader<TokenRecord>(text, "token");
  return {
    access_token: r.required("access_token"),
    refresh_token: r.required("refresh_token"),
    client_id: r.required("client_id"),
    orcid: r.optional("orcid", null),
    scopes: r.required("scopes"),
    issued_at_ms: r.required("issued_at_ms"),
    expires_at_ms: r.required("expires_at_ms"),
    revoked: r.optional("revoked", false),
    auth_time_ms: r.optional("auth_time_ms", null),
    nonce: r.optional("nonce", null),
  };
}

function readSession(text: string): Session {
  const r = recordReader<Session>(text, "session");
  return {
    id: r.required("id"),
    orcid: r.required("orcid"),
    auth_time_ms: r.required("auth_time_ms"),
    expires_at_ms: r.required("expires_at_ms"),
  };
}

function readSigningKey(text: string): SigningKey {
  const r = recordReader<SigningKey>(text, "signing key");
  return {
    kid: r.required("kid"),
    private_jwk: r.required("private_jwk"),
    public_jwk: r.required("public_jwk"),
    created_ms: r.required("created_ms"),
  };
}

function readCounters(text: string): Pick<Snapshot, "next_put_code" | "next_mint_seq"> {
  const r = recordReader<Snapshot>(text, "baseline counter row");
  return { next_put_code: r.required("next_put_code"), next_mint_seq: r.required("next_mint_seq") };
}

function baselineKey(prefix: string, index: number): string {
  return `${prefix}${String(index).padStart(BASELINE_INDEX_WIDTH, "0")}`;
}

/** Whether the storage has the `meta` table, which migration 1 creates; reads only. */
function hasMetaTable(sql: Sql): boolean {
  const query = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'";
  return sql.exec(query).toArray().length > 0;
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
   * in one transaction that also records the new version.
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
      this.#all(
        "INSERT INTO users (orcid, record) VALUES (?, ?)",
        user.orcid,
        JSON.stringify(user),
      );
      return "created";
    });
  }

  async upsertUser(user: StoredUser): Promise<"created" | "replaced"> {
    return this.#storage.transactionSync(() => {
      const existed = this.#hasUser(user.orcid);
      // An upsert keeps the row, and so its place in the order, when the user exists.
      this.#all(
        "INSERT INTO users (orcid, record) VALUES (?, ?) " +
          "ON CONFLICT (orcid) DO UPDATE SET record = excluded.record",
        user.orcid,
        JSON.stringify(user),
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
      this.#all(
        "INSERT INTO clients (client_id, record) VALUES (?, ?) " +
          "ON CONFLICT (client_id) DO UPDATE SET record = excluded.record",
        client.client_id,
        JSON.stringify(client),
      );
      return existed ? "replaced" : "created";
    });
  }

  async putCode(code: AuthCode): Promise<void> {
    this.#all(
      "INSERT OR REPLACE INTO codes (code, orcid, record) VALUES (?, ?, ?)",
      code.code,
      code.orcid,
      JSON.stringify(code),
    );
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
    this.#all(
      "INSERT OR REPLACE INTO sessions (id, orcid, record) VALUES (?, ?, ?)",
      session.id,
      session.orcid,
      JSON.stringify(session),
    );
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
    return this.#getMeta<number>(CLOCK_OFFSET_KEY) ?? 0;
  }

  async advanceClock(seconds: number): Promise<number> {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new ClockRangeError("advanceClock expects a finite, non-negative number of seconds");
    }
    return this.#storage.transactionSync(() => {
      const next = (this.#getMeta<number>(CLOCK_OFFSET_KEY) ?? 0) + seconds * 1000;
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
      this.#setMetaText(SIGNING_KEY_KEY, text);
      return readSigningKey(text);
    });
  }

  async setBaseline(snapshot: Snapshot): Promise<void> {
    this.#storage.transactionSync(() => {
      this.#all("DELETE FROM meta WHERE key LIKE ?", `${BASELINE_PREFIX}%`);
      this.#setMeta(BASELINE_COUNTERS_KEY, {
        next_put_code: snapshot.next_put_code,
        next_mint_seq: snapshot.next_mint_seq,
      });
      snapshot.users.forEach((user, index) => {
        this.#setMetaText(baselineKey(BASELINE_USER_PREFIX, index), JSON.stringify(user));
      });
      snapshot.clients.forEach((client, index) => {
        this.#setMetaText(baselineKey(BASELINE_CLIENT_PREFIX, index), JSON.stringify(client));
      });
      this.#restoreBaseline();
    });
  }

  async reset(): Promise<void> {
    this.#storage.transactionSync(() => this.#restoreBaseline());
  }

  /**
   * Users, clients, and counters back to the baseline; codes, tokens, sessions, and the clock
   * offset cleared. The signing key is kept (ADR 0006): a client that cached the JSON Web Key Set
   * stays valid across resets. Runs inside the caller's transaction.
   */
  #restoreBaseline(): void {
    for (const table of ["users", "clients", "codes", "tokens", "sessions"]) {
      this.#all(`DELETE FROM ${table}`);
    }
    for (const { value } of this.#baselineRows(BASELINE_USER_PREFIX)) {
      this.#all("INSERT INTO users (orcid, record) VALUES (?, ?)", readUser(value).orcid, value);
    }
    for (const { value } of this.#baselineRows(BASELINE_CLIENT_PREFIX)) {
      this.#all(
        "INSERT INTO clients (client_id, record) VALUES (?, ?)",
        readClient(value).client_id,
        value,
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
      "SELECT value FROM meta WHERE key LIKE ? ORDER BY key",
      `${prefix}%`,
    );
  }

  /** The stored schema version: 0 for storage that has never held a store. */
  #storedSchemaVersion(): number {
    if (!hasMetaTable(this.#storage.sql)) return 0;
    const text = this.#getMetaText(SCHEMA_VERSION_KEY);
    const version: unknown = text === null ? null : JSON.parse(text);
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
      throw new StoreVersionError(
        `This storage has a meta table but no readable schema version (found ${text}), ` +
          "so this orcid-mock release cannot tell how to open it.",
      );
    }
    return version;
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
   * before under the same access token is replaced, its refresh token with it.
   * MemoryStore also forgets a refresh token when a token that once carried it, and has since
   * lost it to a later token, is replaced or deleted; here that later token keeps it.
   * Runs inside the caller's transaction.
   */
  #insertToken(text: string, token: TokenRecord): void {
    this.#all(
      "UPDATE tokens SET refresh_token = NULL WHERE refresh_token = ?",
      token.refresh_token,
    );
    this.#all(
      "INSERT INTO tokens (access_token, refresh_token, orcid, record) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT (access_token) DO UPDATE SET refresh_token = excluded.refresh_token, " +
        "orcid = excluded.orcid, record = excluded.record",
      token.access_token,
      token.refresh_token,
      token.orcid,
      text,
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
      const value = this.#getMeta<number>(key) ?? initial;
      this.#setMeta(key, value + 1);
      return value;
    });
  }

  #getMetaText(key: string): string | null {
    const [row] = this.#all<ValueRow>("SELECT value FROM meta WHERE key = ?", key);
    return row ? row.value : null;
  }

  #getMeta<T>(key: string): T | null {
    const text = this.#getMetaText(key);
    return text === null ? null : (JSON.parse(text) as T);
  }

  #setMetaText(key: string, text: string): void {
    this.#all(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      text,
    );
  }

  #setMeta(key: string, value: unknown): void {
    this.#setMetaText(key, JSON.stringify(value));
  }

  /** Runs one statement and reads its cursor to the end. */
  #all<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#storage.sql.exec<T>(query, ...bindings).toArray();
  }
}
