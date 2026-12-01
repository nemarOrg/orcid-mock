// The structural types of the hosted mode's runtime objects and of the remote procedure calls (RPC)
// between its Worker and its two Durable Object classes, declared instead of depending on
// @cloudflare/workers-types, whose globals clash with the portable type check (ADR 0012).
import type { DurableObjectSqlStorage } from "../store/durable-object";
import type { CreationCapScope } from "./quotas";

/** A Durable Object id: `toString()` is its 64-hexadecimal form, which `idFromString` reads. */
export interface DurableObjectIdLike {
  toString(): string;
}

/** What the hosted entry uses of a Durable Object namespace binding. */
export interface DurableObjectNamespaceLike<Stub> {
  idFromName(name: string): DurableObjectIdLike;
  idFromString(id: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): Stub;
}

/** What a hosted object uses of its SQLite-backed storage, its alarm included. */
export interface HostedStorage extends DurableObjectSqlStorage {
  /** Drops every table and, from compatibility date 2026-02-24, the alarm too (ADR 0013). */
  deleteAll(): Promise<void>;
  setAlarm(scheduledTimeMs: number): Promise<void>;
  /** The scheduled alarm, in epoch milliseconds, or null when none is set. */
  getAlarm(): Promise<number | null>;
}

/** What a hosted object uses of its state. */
export interface HostedState {
  storage: HostedStorage;
}

/** What the entry hands a new tenant's object, once, through RPC (ADR 0015). */
export interface ProvisionRequest {
  /** The tenant id's digest, which the object reports to the directory; never the id. */
  digest: string;
  /** `PUBLIC_BASE_URL` plus `/t/{id}`: the tenant's issuer and the base of its every URL. */
  baseUrl: string;
  /** SHA-256 of the tenant's admin token, in lowercase hexadecimal; the token is never stored. */
  adminTokenDigest: string;
  createdMs: number;
  expiresMs: number;
  /** How far a renewal moves the expiry: 24 hours (ADR 0015). */
  ttlMs: number;
  /** The latest expiry a renewal may set: 7 days from creation (ADR 0015). */
  maxExpiresMs: number;
  /** The requests the tenant may serve in each budget window: 10,000 (ADR 0015). */
  requestBudget: number;
  /** The budget window, counted from the creation: 24 hours (the lead's ruling lead-c1-3). */
  budgetWindowMs: number;
}

/** A tenant's budget as its object counts it, for the hosted entry and the tests. */
export interface BudgetUsage {
  /** The window, counted from 0 at the creation. */
  window: number;
  /** The requests served in it. */
  used: number;
  /** The requests this object itself refused in it, since it was last loaded. */
  refused: number;
}

/** The RPC surface of `OrcidMockHostedTenant`, and its `fetch` for forwarded requests. */
export interface HostedTenantStub {
  fetch(request: Request): Promise<Response>;
  provision(request: ProvisionRequest): Promise<void>;
  /** Deletes the tenant's storage at once; whether it held a tenant. */
  destroy(): Promise<boolean>;
  /** The tenant's budget in its current window; null when the object holds no tenant. */
  budget(): Promise<BudgetUsage | null>;
}

/**
 * What a creation tells the directory's caps: the caps themselves, so a test may lower them. Each
 * counts confirmed creations and pending ones (ADRs 0015 and 0024).
 */
export interface CreationCaps {
  /** Creations outside the probe's pool per UTC day: 292. */
  daily: number;
  /** Live tenants outside the pool: 98. */
  live: number;
  /** One owner's creations outside the pool per UTC day: 60. */
  ownerDaily: number;
  /** One owner's live tenants outside the pool: 20. */
  ownerLive: number;
  /** The probe's pool: 8 creations a UTC day, and 2 live tenants. */
  poolDaily: number;
  poolLive: number;
}

/** A registration: taken, or refused by a cap with the time at which a place frees. */
export type Registration = { ok: true } | { ok: false; scope: CreationCapScope; retryAtMs: number };

/** The RPC surface of `OrcidMockLimiter`, one object per creator pseudonym. */
export interface LimiterStub {
  /**
   * Takes a place for a creation, unless `limit` fall in the past `windowMs`; then the time at
   * which the oldest leaves it.
   */
  acquire(
    limit: number,
    windowMs: number,
  ): Promise<{ ok: true; atMs: number } | { ok: false; retryAtMs: number }>;
  /** Gives back the place taken at `atMs`. */
  release(atMs: number): Promise<void>;
}

/** One row of the registry as a creation writes it: never the tenant id, only its digest. */
export interface RegistryRow {
  digest: string;
  /** `DurableObjectId.toString()` of the tenant's object, for `idFromString` (lead-c1-1). */
  objectId: string;
  /** The creator pseudonym, of the repository. */
  creator: string;
  /** The owner pseudonym, of the repository's owner (ADR 0024). */
  owner: string;
  /** Whether the creation counts against the probe's reserved pool, not its owner's caps. */
  pool: boolean;
  createdMs: number;
  expiresMs: number;
}

/** What `GET /tenants` lists of a row: the object id stays inside. */
export interface ListedTenant extends Omit<RegistryRow, "objectId" | "owner"> {
  /** Null for a row written before directory migration 2, which counts against no owner. */
  owner: string | null;
  /** `pending` until the tenant is provisioned, `live` until its expiry, `expired` after. */
  state: "pending" | "live" | "expired";
}

/** What the directory tells the Worker of one row, for a deletion or a renewal. */
export interface FoundTenant {
  digest: string;
  objectId: string;
  creator: string;
  /** Null for a row written before directory migration 2. */
  owner: string | null;
}

export interface DirectoryMetrics {
  /** Confirmed tenants whose expiry has not passed. */
  liveTenants: number;
  /** Confirmed creations in the current Coordinated Universal Time (UTC) day. */
  creationsToday: number;
  /** Refusals in the current UTC day, by reason. */
  refusalsToday: Record<string, number>;
  /** The probe's pool: its confirmed live tenants, and its confirmed creations today. */
  poolLiveTenants: number;
  poolCreationsToday: number;
}

/** The RPC surface of `OrcidMockDirectory`. */
export interface DirectoryStub {
  /**
   * Records a tenant about to be provisioned, unless a cap refuses it; it counts as a creation only
   * once confirmed, but takes its place under the caps at once.
   */
  register(row: RegistryRow, caps?: CreationCaps): Promise<Registration>;
  /**
   * A tenant whose object was provisioned, with the isolate's pending refusal counts; false when
   * the registry has no such pending row.
   */
  confirmed(digest: string, refusals?: Record<string, number>): Promise<boolean>;
  list(): Promise<ListedTenant[]>;
  lookup(digest: string): Promise<FoundTenant | null>;
  /** Every row of one owner or one creator, by pseudonym, for the operator's bulk deletion. */
  matching(by: "owner" | "creator", pseudonym: string): Promise<FoundTenant[]>;
  /** Removes a row; the pseudonyms it held, or null when there was none. */
  remove(digest: string): Promise<{ creator: string; owner: string | null } | null>;
  /** A tenant's renewal; false when the registry has no such tenant. */
  renewed(digest: string, expiresMs: number): Promise<boolean>;
  /** A tenant's expiry, from its alarm: the row goes. */
  expired(digest: string): Promise<void>;
  /** Adds an isolate's batch of refusal counts, by reason, to today's. */
  refused(batch: Record<string, number>): Promise<void>;
  metrics(): Promise<DirectoryMetrics>;
  /** Removes rows long past their expiry; how many. */
  sweep(): Promise<number>;
}
