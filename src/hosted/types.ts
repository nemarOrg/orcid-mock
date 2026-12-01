// The structural types of the hosted mode's runtime objects and of the remote procedure calls (RPC)
// between its Worker and its two Durable Object classes, declared instead of depending on
// @cloudflare/workers-types, whose globals clash with the portable type check (ADR 0012).
import type { DurableObjectSqlStorage } from "../store/durable-object";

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
}

/** The RPC surface of `OrcidMockHostedTenant`, and its `fetch` for forwarded requests. */
export interface HostedTenantStub {
  fetch(request: Request): Promise<Response>;
  provision(request: ProvisionRequest): Promise<void>;
  /** Deletes the tenant's storage at once; whether it held a tenant. */
  destroy(): Promise<boolean>;
}

/** One row of the registry: never the tenant id, only its digest (ADR 0015). */
export interface RegistryRow {
  digest: string;
  /** `DurableObjectId.toString()` of the tenant's object, for `idFromString` (lead-c1-1). */
  objectId: string;
  /** The creator pseudonym. */
  creator: string;
  createdMs: number;
  expiresMs: number;
}

/** What `GET /tenants` lists of a row: the object id stays inside. */
export interface ListedTenant extends Omit<RegistryRow, "objectId"> {
  /** `pending` until the tenant is provisioned, `live` until its expiry, `expired` after. */
  state: "pending" | "live" | "expired";
}

export interface DirectoryMetrics {
  /** Confirmed tenants whose expiry has not passed. */
  liveTenants: number;
  /** Confirmed creations in the current Coordinated Universal Time (UTC) day. */
  creationsToday: number;
  /** Refusals in the current UTC day, by reason. */
  refusalsToday: Record<string, number>;
}

/** The RPC surface of `OrcidMockDirectory`. */
export interface DirectoryStub {
  /** Records a tenant about to be provisioned; it counts only once confirmed. */
  register(row: RegistryRow): Promise<void>;
  /**
   * A tenant whose object was provisioned, with the isolate's pending refusal counts; false when
   * the registry has no such pending row.
   */
  confirmed(digest: string, refusals?: Record<string, number>): Promise<boolean>;
  list(): Promise<ListedTenant[]>;
  lookup(digest: string): Promise<{ objectId: string; creator: string } | null>;
  /** Removes a row; the creator it held, or null when there was none. */
  remove(digest: string): Promise<{ creator: string } | null>;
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
