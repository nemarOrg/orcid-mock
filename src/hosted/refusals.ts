// Refused creations, counted per isolate and written to the directory in batches, so that a flood
// of refused requests never funnels into the one directory object (review of PR #151, item 2).
// A creation refused because creation is off, or because no token came with it, is only logged:
// the kill switch stops every directory write. The counts are approximate: an isolate that is
// evicted before it writes loses what it held, as ADR 0015 accepts for the request budgets.

/** At most one batch a minute per isolate, besides the one a confirmed creation carries. */
export const REFUSAL_FLUSH_INTERVAL_MS = 60_000;

export type RefusalBatch = Record<string, number>;

export class RefusalTally {
  readonly #pending = new Map<string, number>();
  #lastFlushMs = Number.NEGATIVE_INFINITY;

  add(reason: string, count = 1): void {
    this.#pending.set(reason, (this.#pending.get(reason) ?? 0) + count);
  }

  /** Whether a batch is due: the first refusal in an isolate, then once a minute at most. */
  due(nowMs: number): boolean {
    if (nowMs - this.#lastFlushMs < REFUSAL_FLUSH_INTERVAL_MS) return false;
    this.#lastFlushMs = nowMs;
    return true;
  }

  /** The pending counts, which are then no longer pending; undefined when there are none. */
  take(): RefusalBatch | undefined {
    if (this.#pending.size === 0) return undefined;
    const batch = Object.fromEntries(this.#pending);
    this.#pending.clear();
    return batch;
  }

  /** Puts back a batch that could not be written. */
  restore(batch: RefusalBatch): void {
    for (const [reason, count] of Object.entries(batch)) this.add(reason, count);
  }
}
