// The hosted mode's creation quotas and request budgets (Architecture Decision Records (ADRs) 0015
// and 0024, decision D11, step C3), and the pure arithmetic behind their `Retry-After` values.
//
// The exact counts live in Durable Objects: the creator's hourly quota in its `OrcidMockLimiter`
// (src/hosted/limiter.ts), the daily and live caps, the owner's own and the probe's pool, in the
// directory, and a tenant's budget in its own object. Cloudflare's rate-limit binding counts
// approximately and per location, over 10 or 60 seconds only, so the two bindings here are burst
// guards and nothing more
// (https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/, modified
// 2026-11-12, read 2026-12-01: "Rate limits are approximate and apply separately in each
// Cloudflare location", and the period "Must be either 10 or 60").

/** At most 10 creations an hour per creator (ADR 0015). */
export const CREATOR_HOURLY_CREATIONS = 10;
export const CREATOR_QUOTA_WINDOW_MS = 60 * 60 * 1000;
/** At most 300 creations a Coordinated Universal Time (UTC) day, and 100 live tenants, in all. */
export const DAILY_CREATIONS = 300;
export const LIVE_TENANTS = 100;
/**
 * Of those, the probe's reserved pool: 8 creations a UTC day and 2 live tenants, so that no one
 * can lock the uptime probe out (ADR 0024). A pool tenant lives 1 hour, and no renewal moves it
 * past 1 hour from its creation: the probe needs minutes and runs every 6 hours, so one scheduled
 * run holds a place at a time, the other is for a dispatched run, and the 8 a day cover 4 of each
 * (the lead's ruling lead-c10-2).
 */
export const POOL_DAILY_CREATIONS = 8;
export const POOL_LIVE_TENANTS = 2;
export const POOL_TTL_MS = 60 * 60 * 1000;
/** The creation burst guard's key for the pool, apart from every owner's (lead-c10-1). */
export const POOL_BURST_KEY = "pool";
/** The rest, 292 a day and 98 live, for every other creation. */
export const SHARED_DAILY_CREATIONS = DAILY_CREATIONS - POOL_DAILY_CREATIONS;
export const SHARED_LIVE_TENANTS = LIVE_TENANTS - POOL_LIVE_TENANTS;
/** At most 60 creations a UTC day and 20 live tenants per GitHub owner, outside the pool. */
export const OWNER_DAILY_CREATIONS = 60;
export const OWNER_LIVE_TENANTS = 20;
/**
 * The `workflow_ref` of the probe's own scheduled workflow on `main`, which alone, from the
 * repository `PROBE_REPOSITORY_ID` names, creates in the pool; compared exactly (ADR 0024).
 */
export const PROBE_WORKFLOW_REF =
  "nemarOrg/orcid-mock/.github/workflows/probe-hosted.yml@refs/heads/main";
/** At most 10,000 requests per tenant in each 24-hour window from its creation (lead-c1-3). */
export const TENANT_DAILY_REQUESTS = 10_000;
export const BUDGET_WINDOW_MS = 24 * 60 * 60 * 1000;
/** A tenant writes its count every 100 requests, so an eviction loses at most 99 (ADR 0015). */
export const BUDGET_WRITE_EVERY = 100;
/** The period of both burst guards, in seconds, which their `Retry-After` names. */
export const BURST_PERIOD_SECONDS = 60;

/** What the hosted entry uses of a rate-limit binding. */
export interface RateLimiterLike {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** A refusal's scope, which `GET /tenants/metrics` counts it by. */
export type CreationCapScope =
  | "daily"
  | "live"
  | "owner_daily"
  | "owner_live"
  | "pool_daily"
  | "pool_live";

/**
 * Whole seconds from `nowMs` until `untilMs`, rounded up and at least 1, as `Retry-After` takes
 * them (RFC 9110, section 10.2.3).
 */
export function retryAfterSeconds(untilMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((untilMs - nowMs) / 1000));
}

/** The next 00:00 UTC after `nowMs`, in epoch milliseconds. */
export function nextUtcMidnight(nowMs: number): number {
  const day = new Date(nowMs);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1);
}

/**
 * The budget window that `nowMs` falls in, for a tenant created at `createdMs`: windows of
 * `windowMs` counted from the creation, whatever the UTC date, so that a tenant of 24 hours that
 * spans two UTC days still gets one budget, not two (the lead's ruling lead-c1-3).
 */
export function budgetWindow(
  createdMs: number,
  nowMs: number,
  windowMs: number,
): { index: number; endsMs: number } {
  const index = Math.max(0, Math.floor((nowMs - createdMs) / windowMs));
  return { index, endsMs: createdMs + (index + 1) * windowMs };
}

/**
 * The tenants this isolate has seen refused for their budget, by the id's digest, until the end of
 * the window the refusal named, so that later requests are refused here without addressing the
 * object (the lead's ruling lead-c1-1). Only tenants that exist reach it, and at most 100 are live,
 * so it stays small; entries are dropped once their window ends.
 */
export class BudgetRefusals {
  readonly #until = new Map<string, number>();

  /** The end of the refusal's window, or null when the tenant is not known to be refused. */
  refusedUntil(digest: string, nowMs: number): number | null {
    const until = this.#until.get(digest);
    if (until === undefined) return null;
    if (until > nowMs) return until;
    this.#until.delete(digest);
    return null;
  }

  /**
   * Remembers a refusal until `untilMs`, never past one budget window (`windowMs`) from now,
   * whatever the object's answer said.
   */
  remember(digest: string, untilMs: number, nowMs: number, windowMs: number): void {
    for (const [known, until] of this.#until) if (until <= nowMs) this.#until.delete(known);
    const until = Math.min(untilMs, nowMs + windowMs);
    if (until > nowMs) this.#until.set(digest, until);
  }
}
