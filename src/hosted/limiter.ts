// One creator's hourly creation quota (Architecture Decision Record (ADR) 0015, decision D11): one
// `OrcidMockLimiter` Durable Object per creator, named by the creator pseudonym, keeps the times of
// that creator's creations in the past hour. A Durable Object, because Cloudflare's rate-limit
// binding counts approximately, per location, and over 60 seconds at most.
//
// `acquire` takes a place and `release` gives it back when the creation does not go on (the global
// caps refused it, or it failed), so a refused creation leaves nothing counted here. Each method
// runs its statements synchronously, so two creations by one creator never interleave. An alarm
// clears the object's storage once its last creation has left the hour, so a creator who stops
// creating leaves nothing behind.
import type { DurableObjectSqlStorage, SqlStorageValue } from "../store/durable-object";
import type { HostedStorage } from "./types";

type Sql = DurableObjectSqlStorage["sql"];

const TABLE = "creations";

export type Acquired = { ok: true; atMs: number } | { ok: false; retryAtMs: number };

export class CreatorLimiter {
  readonly #storage: HostedStorage;
  readonly #sql: Sql;
  readonly #now: () => number;

  constructor(storage: HostedStorage, opts: { now?: () => number } = {}) {
    this.#storage = storage;
    this.#sql = storage.sql;
    this.#now = opts.now ?? Date.now;
  }

  /**
   * Takes a place for a creation now, unless `limit` creations already fall in the past
   * `windowMs`; then the time at which the oldest of them leaves it. The alarm is set for when
   * this creation leaves the window; if it cannot be set, the place is given back before the call
   * fails, so a failed call never holds one.
   */
  async acquire(limit: number, windowMs: number): Promise<Acquired> {
    const now = this.#now();
    const acquired = this.#storage.transactionSync((): Acquired => {
      this.#ensureTable();
      this.#all(`DELETE FROM ${TABLE} WHERE at_ms <= ?`, now - windowMs);
      const times = this.#all<{ at_ms: number }>(`SELECT at_ms FROM ${TABLE} ORDER BY at_ms`);
      const oldest = times[0];
      if (times.length >= limit && oldest !== undefined) {
        return { ok: false, retryAtMs: oldest.at_ms + windowMs };
      }
      this.#all(`INSERT INTO ${TABLE} (at_ms, until_ms) VALUES (?, ?)`, now, now + windowMs);
      return { ok: true, atMs: now };
    });
    if (!acquired.ok) return acquired;
    try {
      // The newest creation leaves the window last, so its time is always the right alarm.
      await this.#storage.setAlarm(now + windowMs);
    } catch (error) {
      this.release(now);
      throw error;
    }
    return acquired;
  }

  /** Gives back the place taken at `atMs`, for a creation that did not go on. */
  release(atMs: number): void {
    if (!this.#hasTable()) return;
    this.#all(
      `DELETE FROM ${TABLE} WHERE rowid = (SELECT rowid FROM ${TABLE} WHERE at_ms = ? LIMIT 1)`,
      atMs,
    );
  }

  /**
   * Clears the storage once no creation is left in its window, or sets itself again for when the
   * last one leaves it. Each row keeps the end of its own window, so the alarm needs no window.
   */
  async alarm(): Promise<void> {
    if (!this.#hasTable()) return;
    const now = this.#now();
    const [last] = this.#all<{ until_ms: number | null }>(
      `SELECT MAX(until_ms) AS until_ms FROM ${TABLE}`,
    );
    const until = last?.until_ms ?? null;
    if (until === null || until <= now) {
      await this.#storage.deleteAll();
      return;
    }
    await this.#storage.setAlarm(until);
  }

  #hasTable(): boolean {
    return (
      this.#all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", TABLE).length >
      0
    );
  }

  #ensureTable(): void {
    if (!this.#hasTable())
      this.#all(`CREATE TABLE ${TABLE} (at_ms INTEGER NOT NULL, until_ms INTEGER NOT NULL)`);
  }

  #all<T extends Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: SqlStorageValue[]
  ): T[] {
    return this.#sql.exec<T>(query, ...bindings).toArray();
  }
}
