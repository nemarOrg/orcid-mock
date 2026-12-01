// The hosted mode's directory: one Durable Object, named `directory`, that keeps the registry of
// live tenants and the counts behind `GET /tenants/metrics` (Architecture Decision Record (ADR)
// 0015). A registry row holds the tenant id's digest, the tenant's Durable Object id, the creator
// pseudonym, and the creation and expiry times, never the tenant id itself (the lead's ruling
// lead-c1-1). Step C3 adds the creation caps here.
//
// Its storage outlives deploys, so, like the store of ADR 0012, it carries a schema version and
// migrations that only move forward, applied in one `transactionSync` when the object starts.
// Every method runs its statements synchronously, so no other call interleaves with it.
import { createLogger, type Logger } from "../log";
import type { DurableObjectSqlStorage, SqlStorageValue } from "../store/durable-object";
import type { DirectoryMetrics, ListedTenant, RegistryRow } from "./types";

type Sql = DurableObjectSqlStorage["sql"];

/**
 * Migration `n` (1-based) moves the directory from version `n - 1` to `n`. Append only: a released
 * migration is never edited, removed, or reordered.
 */
const MIGRATIONS: ReadonlyArray<(sql: Sql) => void> = [
  (sql) => {
    for (const statement of [
      "CREATE TABLE directory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      "CREATE TABLE tenants (digest TEXT PRIMARY KEY, object_id TEXT NOT NULL, " +
        "creator TEXT NOT NULL, created_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL)",
      // One count per Coordinated Universal Time (UTC) day and name: `creations`, or `refused:`
      // and the reason.
      "CREATE TABLE counts (day TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL, " +
        "PRIMARY KEY (day, name))",
    ]) {
      sql.exec(statement).toArray();
    }
  },
];

/** The directory's schema version: the number of its last migration. */
export const DIRECTORY_SCHEMA_VERSION = MIGRATIONS.length;

/** The one directory object's name. */
export const DIRECTORY_NAME = "directory";

const CREATIONS = "creations";
const REFUSED_PREFIX = "refused:";

/** The UTC day of a time, as `YYYY-MM-DD`. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A time in epoch milliseconds as the operator endpoints and the logs show it. */
export function isoTime(ms: number): string {
  return new Date(ms).toISOString();
}

interface TenantRow extends Record<string, SqlStorageValue> {
  digest: string;
  object_id: string;
  creator: string;
  created_ms: number;
  expires_ms: number;
}

export class Directory {
  readonly #sql: Sql;
  readonly #log: Logger;
  readonly #now: () => number;

  constructor(storage: DurableObjectSqlStorage, opts: { log?: Logger; now?: () => number } = {}) {
    this.#sql = storage.sql;
    this.#log = opts.log ?? createLogger("info");
    this.#now = opts.now ?? Date.now;
    storage.transactionSync(() => {
      const stored = this.#schemaVersion();
      if (stored > DIRECTORY_SCHEMA_VERSION) {
        throw new Error(
          `The hosted directory has schema version ${stored}, newer than version ` +
            `${DIRECTORY_SCHEMA_VERSION}, the latest this release knows; deploy that release.`,
        );
      }
      if (stored === DIRECTORY_SCHEMA_VERSION) return;
      for (const migrate of MIGRATIONS.slice(stored)) migrate(this.#sql);
      this.#all(
        "INSERT INTO directory_meta (key, value) VALUES ('schema_version', ?) " +
          "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        String(DIRECTORY_SCHEMA_VERSION),
      );
    });
  }

  /** Records a new tenant and counts its creation in its UTC day. */
  register(row: RegistryRow): void {
    this.#all(
      "INSERT INTO tenants (digest, object_id, creator, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?)",
      row.digest,
      row.objectId,
      row.creator,
      row.createdMs,
      row.expiresMs,
    );
    this.#count(utcDay(row.createdMs), CREATIONS);
  }

  /** Every row, oldest first, without the object ids. */
  list(): ListedTenant[] {
    return this.#all<TenantRow>(
      "SELECT digest, creator, created_ms, expires_ms FROM tenants ORDER BY created_ms, digest",
    ).map((row) => ({
      digest: row.digest,
      creator: row.creator,
      createdMs: row.created_ms,
      expiresMs: row.expires_ms,
    }));
  }

  lookup(digest: string): { objectId: string; creator: string } | null {
    const [row] = this.#all<TenantRow>(
      "SELECT object_id, creator FROM tenants WHERE digest = ?",
      digest,
    );
    return row === undefined ? null : { objectId: row.object_id, creator: row.creator };
  }

  /** Removes a row; the creator it held, or null when there was none. */
  remove(digest: string): { creator: string } | null {
    const [row] = this.#all<TenantRow>(
      "DELETE FROM tenants WHERE digest = ? RETURNING creator",
      digest,
    );
    return row === undefined ? null : { creator: row.creator };
  }

  /** A renewal: the row's new expiry, logged with the creator. */
  renewed(digest: string, expiresMs: number): boolean {
    const [row] = this.#all<TenantRow>(
      "UPDATE tenants SET expires_ms = ? WHERE digest = ? RETURNING creator",
      expiresMs,
      digest,
    );
    if (row === undefined) return false;
    this.#log.info("tenant_renewed", {
      tenant: digest,
      creator: row.creator,
      expires_at: isoTime(expiresMs),
    });
    return true;
  }

  /** An expiry, from the tenant's alarm: the row goes, and the line names its creator. */
  expired(digest: string): void {
    const removed = this.remove(digest);
    this.#log.info("tenant_expired", { tenant: digest, creator: removed?.creator ?? null });
  }

  /** Counts a refusal in today's counts. */
  refused(reason: string): void {
    this.#count(utcDay(this.#now()), `${REFUSED_PREFIX}${reason}`);
  }

  metrics(): DirectoryMetrics {
    const now = this.#now();
    const [live] = this.#all<{ count: number }>(
      "SELECT COUNT(*) AS count FROM tenants WHERE expires_ms > ?",
      now,
    );
    let creationsToday = 0;
    const refusalsToday: Record<string, number> = {};
    for (const { name, count } of this.#all<{ name: string; count: number }>(
      "SELECT name, count FROM counts WHERE day = ? ORDER BY name",
      utcDay(now),
    )) {
      if (name === CREATIONS) creationsToday = count;
      else if (name.startsWith(REFUSED_PREFIX))
        refusalsToday[name.slice(REFUSED_PREFIX.length)] = count;
    }
    return { liveTenants: live?.count ?? 0, creationsToday, refusalsToday };
  }

  #count(day: string, name: string): void {
    this.#all(
      "INSERT INTO counts (day, name, count) VALUES (?, ?, 1) " +
        "ON CONFLICT (day, name) DO UPDATE SET count = count + 1",
      day,
      name,
    );
  }

  #schemaVersion(): number {
    const tables = this.#all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'directory_meta'",
    );
    if (tables.length === 0) return 0;
    const [row] = this.#all<{ value: string }>(
      "SELECT value FROM directory_meta WHERE key = 'schema_version'",
    );
    const version = Number(row?.value ?? "0");
    if (!Number.isSafeInteger(version) || version < 0) {
      throw new Error("The hosted directory's schema version is unreadable.");
    }
    return version;
  }

  #all<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#sql.exec<T>(query, ...bindings).toArray();
  }
}
