// The hosted mode's directory: one Durable Object, named `directory`, that keeps the registry of
// live tenants and the counts behind `GET /tenants/metrics` (Architecture Decision Records (ADRs)
// 0015 and 0024). A registry row holds the tenant id's digest, the tenant's Durable Object id, the
// creator and owner pseudonyms, whether the probe's reserved pool holds it, and the creation and
// expiry times, never the tenant id itself (the lead's ruling lead-c1-1). A row is registered
// before its tenant is provisioned and confirmed after, and only a confirmed row counts as a
// creation or a live tenant. An hourly alarm sweeps rows that are long past their expiry, whose
// tenant's own alarm could not remove them: it deletes the tenant's storage first and the row only
// after, so no storage is left that nothing can reach. It also keeps the creation caps, for
// everyone, per owner, and for the probe's pool, because it registers every tenant before it is
// provisioned (step C3, ADR 0024).
//
// Its storage outlives deploys, so, like the store of ADR 0012, it carries a schema version and
// migrations that only move forward, applied in one `transactionSync` when the object starts.
// Every method runs its statements synchronously, so no other call interleaves with it.
import { createLogger, type Logger } from "../log";
import type { DurableObjectSqlStorage, SqlStorageValue } from "../store/durable-object";
import {
  nextUtcMidnight,
  OWNER_DAILY_CREATIONS,
  OWNER_LIVE_TENANTS,
  POOL_DAILY_CREATIONS,
  POOL_LIVE_TENANTS,
  SHARED_DAILY_CREATIONS,
  SHARED_LIVE_TENANTS,
} from "./quotas";
import type { RefusalBatch } from "./refusals";
import type {
  CreationCaps,
  DirectoryMetrics,
  FoundTenant,
  HostedStorage,
  ListedTenant,
  Registration,
  RegistryRow,
} from "./types";

type Sql = DurableObjectSqlStorage["sql"];

/**
 * Migration `n` (1-based) moves the directory from version `n - 1` to `n`. Append only: a released
 * migration is never edited, removed, or reordered.
 */
const MIGRATIONS: ReadonlyArray<(sql: Sql) => void> = [
  (sql) => {
    for (const statement of [
      "CREATE TABLE directory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      // `confirmed` is 1 once the tenant's object was provisioned, and 0 until then.
      "CREATE TABLE tenants (digest TEXT PRIMARY KEY, object_id TEXT NOT NULL, " +
        "creator TEXT NOT NULL, created_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, " +
        "confirmed INTEGER NOT NULL DEFAULT 0)",
      // One count per Coordinated Universal Time (UTC) day and name: `creations`, or `refused:`
      // and the reason.
      "CREATE TABLE counts (day TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL, " +
        "PRIMARY KEY (day, name))",
    ]) {
      sql.exec(statement).toArray();
    }
  },
  // ADR 0024: the owner pseudonym, null on every row written before this migration, which so
  // counts against no owner's caps; and 1 for a row that the probe's reserved pool holds. The
  // counts gain names, not columns: `creations:pool`, and `creations:owner:` and the pseudonym.
  (sql) => {
    for (const statement of [
      "ALTER TABLE tenants ADD COLUMN owner TEXT",
      "ALTER TABLE tenants ADD COLUMN pool INTEGER NOT NULL DEFAULT 0",
    ]) {
      sql.exec(statement).toArray();
    }
  },
];

/** The directory's schema version: the number of its last migration. */
export const DIRECTORY_SCHEMA_VERSION = MIGRATIONS.length;

/** The one directory object's name. */
export const DIRECTORY_NAME = "directory";

/**
 * How long a row may outlive its expiry before the sweep removes it: a tenant's own alarm removes
 * its row at expiry, retrying that only as far as it can, so a row still there an hour later is
 * stale.
 */
export const SWEEP_GRACE_MS = 60 * 60 * 1000;
/**
 * How long a pending row holds its place under the creation caps: a creation registers, provisions,
 * and confirms within one request, so a row still pending after 5 minutes belongs to one that died.
 */
export const PENDING_MAX_MS = 5 * 60 * 1000;
/** How often the directory's alarm sweeps, while it holds any row. */
export const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

/** Every confirmed creation of a UTC day, the pool's included. */
const CREATIONS = "creations";
/** The confirmed creations of a UTC day that the probe's pool holds. */
const POOL_CREATIONS = "creations:pool";
/** One owner's confirmed creations of a UTC day outside the pool: this prefix and its pseudonym. */
const OWNER_CREATIONS_PREFIX = "creations:owner:";
/** ADR 0015's and ADR 0024's creation caps, which only a test-only setting lowers. */
const SHIPPED_CAPS: CreationCaps = {
  daily: SHARED_DAILY_CREATIONS,
  live: SHARED_LIVE_TENANTS,
  ownerDaily: OWNER_DAILY_CREATIONS,
  ownerLive: OWNER_LIVE_TENANTS,
  poolDaily: POOL_DAILY_CREATIONS,
  poolLive: POOL_LIVE_TENANTS,
};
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
  /** Null on a row written before migration 2. */
  owner: string | null;
  /** 1 when the probe's pool holds the row. */
  pool: number;
  created_ms: number;
  expires_ms: number;
  confirmed: number;
}

/** A row as the Worker learns of it. */
const found = (row: TenantRow): FoundTenant => ({
  digest: row.digest,
  objectId: row.object_id,
  creator: row.creator,
  owner: row.owner,
});

export class Directory {
  readonly #storage: HostedStorage;
  readonly #sql: Sql;
  readonly #log: Logger;
  readonly #now: () => number;
  readonly #destroyTenant: (objectId: string) => Promise<boolean>;

  constructor(
    storage: HostedStorage,
    opts: {
      log?: Logger;
      now?: () => number;
      /** Deletes the storage of the tenant object with this id, for the sweep. */
      destroyTenant?: (objectId: string) => Promise<boolean>;
    } = {},
  ) {
    this.#destroyTenant =
      opts.destroyTenant ??
      (() => Promise.reject(new Error("The directory has no tenant namespace to sweep.")));
    this.#storage = storage;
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

  /**
   * Records a tenant about to be provisioned, not yet confirmed, and makes sure the sweep's alarm
   * is set; unless a creation cap refuses it, and then nothing is written (ADRs 0015 and 0024).
   * A pending row takes its place under its caps at once, for up to 5 minutes, so creations racing
   * each other cannot pass a cap together; a creation that fails removes its row and frees its
   * place.
   */
  async register(row: RegistryRow, caps: CreationCaps = SHIPPED_CAPS): Promise<Registration> {
    const refused = this.#capRefusal(row, caps);
    if (refused !== null) return refused;
    this.#all(
      "INSERT INTO tenants (digest, object_id, creator, owner, pool, created_ms, expires_ms) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
      row.digest,
      row.objectId,
      row.creator,
      row.owner,
      row.pool ? 1 : 0,
      row.createdMs,
      row.expiresMs,
    );
    if ((await this.#storage.getAlarm()) === null) {
      await this.#storage.setAlarm(this.#now() + SWEEP_INTERVAL_MS);
    }
    return { ok: true };
  }

  /**
   * The cap that refuses a creation, or null. The day is the creation's UTC day; live tenants are
   * the confirmed ones whose expiry has not passed, so an expired or deleted tenant frees its place
   * at once, and pending ones count under their caps for up to 5 minutes (`PENDING_MAX_MS`).
   * A creation in the probe's pool meets the pool's two caps only. Any other meets its owner's two
   * caps, then those for everyone outside the pool (ADR 0024); a row with no owner, written before
   * migration 2, counts against no owner's caps, but against everyone's.
   */
  #capRefusal(row: RegistryRow, caps: CreationCaps): Registration | null {
    const now = this.#now();
    const day = utcDay(row.createdMs);
    const midnight = nextUtcMidnight(row.createdMs);
    const counted = (name: string) =>
      this.#all<{ count: number }>(
        "SELECT count FROM counts WHERE day = ? AND name = ?",
        day,
        name,
      )[0]?.count ?? 0;
    // A pending row holds a place only while its creation can still be under way, so a creation
    // whose Worker died between registering and confirming does not hold one for long.
    const pendingSince = now - PENDING_MAX_MS;
    const pendingToday = this.#all<{ created_ms: number; owner: string | null; pool: number }>(
      "SELECT created_ms, owner, pool FROM tenants WHERE confirmed = 0 AND created_ms > ?",
      pendingSince,
    ).filter((pending) => utcDay(pending.created_ms) === day);
    // `where` is one of the fixed conditions below, never a value.
    const held = (where: string, ...bindings: SqlStorageValue[]) => {
      const [live] = this.#all<{ count: number; soonest: number | null }>(
        "SELECT COUNT(*) AS count, MIN(expires_ms) AS soonest FROM tenants " +
          `WHERE ((confirmed = 0 AND created_ms > ?) OR (confirmed = 1 AND expires_ms > ?)) AND ${where}`,
        pendingSince,
        now,
        ...bindings,
      );
      return { count: live?.count ?? 0, soonest: live?.soonest ?? now };
    };

    if (row.pool) {
      const poolDaily =
        counted(POOL_CREATIONS) + pendingToday.filter((pending) => pending.pool === 1).length;
      if (poolDaily >= caps.poolDaily) {
        return { ok: false, scope: "pool_daily", retryAtMs: midnight };
      }
      const pool = held("pool = 1");
      if (pool.count >= caps.poolLive) {
        return { ok: false, scope: "pool_live", retryAtMs: pool.soonest };
      }
      return null;
    }
    const ownerDaily =
      counted(`${OWNER_CREATIONS_PREFIX}${row.owner}`) +
      pendingToday.filter((pending) => pending.pool === 0 && pending.owner === row.owner).length;
    if (ownerDaily >= caps.ownerDaily) {
      return { ok: false, scope: "owner_daily", retryAtMs: midnight };
    }
    const owner = held("pool = 0 AND owner = ?", row.owner);
    if (owner.count >= caps.ownerLive) {
      return { ok: false, scope: "owner_live", retryAtMs: owner.soonest };
    }
    const daily =
      counted(CREATIONS) -
      counted(POOL_CREATIONS) +
      pendingToday.filter((pending) => pending.pool === 0).length;
    if (daily >= caps.daily) {
      return { ok: false, scope: "daily", retryAtMs: midnight };
    }
    const shared = held("pool = 0");
    if (shared.count >= caps.live) {
      return { ok: false, scope: "live", retryAtMs: shared.soonest };
    }
    return null;
  }

  /**
   * A tenant whose object was provisioned: its row counts from now on, and its creation in the UTC
   * day it was made, as the pool's or as its owner's. False when the registry has no such row.
   */
  confirmed(digest: string, refusals: RefusalBatch = {}): boolean {
    return this.#storage.transactionSync(() => {
      // The isolate's pending refusal counts come along, so a creation writes them for free.
      this.refused(refusals);
      const [row] = this.#all<TenantRow>(
        "UPDATE tenants SET confirmed = 1 WHERE digest = ? AND confirmed = 0 " +
          "RETURNING created_ms, owner, pool",
        digest,
      );
      if (row === undefined) return false;
      const day = utcDay(row.created_ms);
      this.#count(day, CREATIONS);
      if (row.pool === 1) this.#count(day, POOL_CREATIONS);
      else if (row.owner !== null) this.#count(day, `${OWNER_CREATIONS_PREFIX}${row.owner}`);
      return true;
    });
  }

  /**
   * Every row, oldest first, without the object ids, each with its state: `pending` until its
   * tenant is confirmed, then `live` until its expiry, and `expired` after it, until the tenant's
   * alarm or the sweep removes it.
   */
  list(): ListedTenant[] {
    const now = this.#now();
    return this.#all<TenantRow>(
      "SELECT digest, creator, owner, pool, created_ms, expires_ms, confirmed FROM tenants " +
        "ORDER BY created_ms, digest",
    ).map((row) => ({
      digest: row.digest,
      creator: row.creator,
      owner: row.owner,
      pool: row.pool === 1,
      createdMs: row.created_ms,
      expiresMs: row.expires_ms,
      state: row.confirmed === 0 ? "pending" : row.expires_ms > now ? "live" : "expired",
    }));
  }

  /**
   * Removes the rows that passed their expiry more than an hour ago, each with one log line; how
   * many it removed. Each row's tenant storage is deleted first, because a tenant whose own alarm
   * stopped retrying may still hold it, and only the row lets the operator or this sweep reach it;
   * a row whose storage cannot be deleted stays, logged, for the next sweep.
   */
  async sweep(): Promise<number> {
    const stale = this.#all<TenantRow>(
      "SELECT digest, object_id, creator, owner FROM tenants WHERE expires_ms < ?",
      this.#now() - SWEEP_GRACE_MS,
    );
    let removed = 0;
    for (const row of stale) {
      try {
        await this.#destroyTenant(row.object_id);
      } catch (error) {
        this.#log.error("registry_sweep_failed", {
          tenant: row.digest,
          creator: row.creator,
          owner: row.owner,
          error_class: error instanceof Error ? error.name : typeof error,
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      this.#all("DELETE FROM tenants WHERE digest = ?", row.digest);
      this.#log.warn("registry_swept", {
        tenant: row.digest,
        creator: row.creator,
        owner: row.owner,
      });
      removed++;
    }
    return removed;
  }

  /** The directory's alarm: a sweep, and another in an hour while any row is left. */
  async alarm(): Promise<void> {
    await this.sweep();
    const [left] = this.#all<{ count: number }>("SELECT COUNT(*) AS count FROM tenants");
    if ((left?.count ?? 0) > 0) await this.#storage.setAlarm(this.#now() + SWEEP_INTERVAL_MS);
  }

  lookup(digest: string): FoundTenant | null {
    const [row] = this.#all<TenantRow>(
      "SELECT digest, object_id, creator, owner FROM tenants WHERE digest = ?",
      digest,
    );
    return row === undefined ? null : found(row);
  }

  /**
   * Every row of one owner or one creator, oldest first, pending ones included, for the operator's
   * bulk deletion (ADR 0024). A row with no owner matches no owner.
   */
  matching(by: "owner" | "creator", pseudonym: string): FoundTenant[] {
    let query: string;
    if (by === "owner") {
      query = "SELECT digest, object_id, creator, owner FROM tenants WHERE owner = ?";
    } else if (by === "creator") {
      query = "SELECT digest, object_id, creator, owner FROM tenants WHERE creator = ?";
    } else {
      throw new TypeError("Rows are matched by owner or by creator.");
    }
    return this.#all<TenantRow>(`${query} ORDER BY created_ms, digest`, pseudonym).map(found);
  }

  /** Removes a row; the pseudonyms it held, or null when there was none. */
  remove(digest: string): { creator: string; owner: string | null } | null {
    const [row] = this.#all<TenantRow>(
      "DELETE FROM tenants WHERE digest = ? RETURNING creator, owner",
      digest,
    );
    return row === undefined ? null : { creator: row.creator, owner: row.owner };
  }

  /** A renewal: the row's new expiry, logged with the creator and the owner. */
  renewed(digest: string, expiresMs: number): boolean {
    const [row] = this.#all<TenantRow>(
      "UPDATE tenants SET expires_ms = ? WHERE digest = ? RETURNING creator, owner",
      expiresMs,
      digest,
    );
    if (row === undefined) return false;
    this.#log.info("tenant_renewed", {
      tenant: digest,
      creator: row.creator,
      owner: row.owner,
      expires_at: isoTime(expiresMs),
    });
    return true;
  }

  /** An expiry, from the tenant's alarm: the row goes, and the line names its pseudonyms. */
  expired(digest: string): void {
    const removed = this.remove(digest);
    this.#log.info("tenant_expired", {
      tenant: digest,
      creator: removed?.creator ?? null,
      owner: removed?.owner ?? null,
    });
  }

  /** Adds an isolate's batch of refusals to today's counts. */
  refused(batch: RefusalBatch): void {
    const day = utcDay(this.#now());
    for (const [reason, count] of Object.entries(batch)) {
      if (Number.isSafeInteger(count) && count > 0)
        this.#count(day, `${REFUSED_PREFIX}${reason}`, count);
    }
  }

  metrics(): DirectoryMetrics {
    const now = this.#now();
    const [live] = this.#all<{ count: number; pool: number | null }>(
      "SELECT COUNT(*) AS count, SUM(pool) AS pool FROM tenants " +
        "WHERE confirmed = 1 AND expires_ms > ?",
      now,
    );
    let creationsToday = 0;
    let poolCreationsToday = 0;
    const refusalsToday: Record<string, number> = {};
    // One owner's count is not listed: the operator finds an owner's tenants with `GET /tenants`.
    for (const { name, count } of this.#all<{ name: string; count: number }>(
      "SELECT name, count FROM counts WHERE day = ? ORDER BY name",
      utcDay(now),
    )) {
      if (name === CREATIONS) creationsToday = count;
      else if (name === POOL_CREATIONS) poolCreationsToday = count;
      else if (name.startsWith(REFUSED_PREFIX))
        refusalsToday[name.slice(REFUSED_PREFIX.length)] = count;
    }
    return {
      liveTenants: live?.count ?? 0,
      creationsToday,
      refusalsToday,
      poolLiveTenants: live?.pool ?? 0,
      poolCreationsToday,
    };
  }

  #count(day: string, name: string, by = 1): void {
    this.#all(
      "INSERT INTO counts (day, name, count) VALUES (?, ?, ?) " +
        "ON CONFLICT (day, name) DO UPDATE SET count = count + excluded.count",
      day,
      name,
      by,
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
