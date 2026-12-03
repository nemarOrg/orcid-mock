// The hosted Worker's router (Architecture Decision Records (ADRs) 0013 to 0015, and 0024): it
// checks the settings, strips the base path of `PUBLIC_BASE_URL`, and then, on the raw path,
// - `POST /tenants` creates a tenant from a GitHub Actions OpenID Connect token whose owner is on
//   the allowlist `ALLOWED_OWNER_IDS`;
// - `GET /tenants`, `GET /tenants/metrics`, `DELETE /tenants/{digest}`, and
//   `DELETE /tenants?owner=` or `?creator=` are the operator's, behind the Worker's own
//   `ADMIN_TOKEN`;
// - `/t/{id}`, followed by `/` or by nothing, is a tenant: the id's tag is verified in constant
//   time before any object is addressed, and the rest of the request goes to the object
//   `idFromName(id)`; a renewal first rechecks that the tenant's owner is still allowed, and
//   `DELETE /t/{id}/__admin/tenant`, with the tenant's own admin token, deletes it (step C12);
// - `GET` and `HEAD /policy` are the service's policy page, and `GET` and `HEAD /` its landing page
//   (ADR 0028), both static, whatever the kill switches say;
// - anything else is 404.
// Every absolute URL derives from `PUBLIC_BASE_URL`, never from the `Host` header.
import type { JWTVerifyGetKey } from "jose";
import { adminRefusal, digestAdminToken, refusalResponse } from "../admin-gate";
import type { Logger } from "../log";
import { requestTarget } from "../request-target";
import { DIRECTORY_NAME, isoTime } from "./directory";
import {
  creatorPseudonym,
  isTenantDigest,
  mintTenantId,
  ownerPseudonym,
  type TenantKeys,
  tenantDigest,
  toHex,
  verifyTenantId,
} from "./ids";
import { LANDING_PATH, landingResponse } from "./landing";
import { bearerToken, decimalId, verifyCreationToken } from "./oidc";
import { POLICY_PATH, policyResponse, policyUrl } from "./policy";
import {
  BURST_PERIOD_SECONDS,
  type BudgetRefusals,
  CREATOR_HOURLY_CREATIONS,
  type CreationCapScope,
  POOL_BURST_KEY,
  POOL_TTL_MS,
  PROBE_WORKFLOW_REF,
  retryAfterSeconds,
} from "./quotas";
import type { RefusalTally } from "./refusals";
import { type HostedEnv, type HostedSettings, isTestHost, readHostedSettings } from "./settings";
import {
  BUDGET_UNTIL_HEADER,
  INTERNAL_HEADER_PREFIX,
  isRenewal,
  isSelfDeletion,
  OWNER_ALLOWED_HEADER,
  OWNER_REFUSED_HEADER,
  ownerNotAllowed,
  tenantNotFound,
} from "./tenant";
import type { DirectoryStub, FoundTenant } from "./types";

/** The challenge of a refused creation token (RFC 6750, section 3). */
const CREATION_REALM = 'Bearer realm="orcid-mock-hosted"';

/** The size of a tenant's admin token before encoding: 32 random bytes (ADR 0014). */
const ADMIN_TOKEN_BYTES = 32;

/** How many tenants' owners an isolate remembers: far above the 100 that can be live at once. */
const KNOWN_OWNERS = 1_000;

/**
 * The pseudonyms of the listed owners, kept per isolate for the keys derived from `TENANT_ID_KEY`
 * and the list as the settings read it, so that a renewal costs no keyed hash per listed owner;
 * another key or another list makes them again (ADR 0024).
 */
export class AllowedOwners {
  #cached: {
    keys: TenantKeys;
    list: string;
    pseudonyms: Promise<ReadonlySet<string>>;
  } | null = null;

  pseudonyms(keys: TenantKeys, ids: ReadonlySet<string>): Promise<ReadonlySet<string>> {
    const list = [...ids].sort().join(",");
    if (this.#cached === null || this.#cached.keys !== keys || this.#cached.list !== list) {
      const pseudonyms = Promise.all([...ids].map((id) => ownerPseudonym(keys, id))).then(
        (all) => new Set(all),
      );
      this.#cached = { keys, list, pseudonyms };
      // A computation that fails is not kept, so the next renewal computes again.
      pseudonyms.catch(() => {
        if (this.#cached?.pseudonyms === pseudonyms) this.#cached = null;
      });
    }
    return this.#cached.pseudonyms;
  }
}

/** What the registry says of a tenant's owner: null when it holds no such tenant. */
type KnownOwner = { owner: string | null } | null;

/**
 * The owner pseudonym of each tenant whose renewal this isolate checked, by the id's digest, so
 * that renewals of one tenant ask the one directory object once per isolate, not once each
 * (ADR 0024). Neither answer goes stale: a tenant's owner never changes, and a registry row that is
 * gone never comes back, because tenant ids are random. Whether the owner is allowed is decided
 * again on every renewal, against the Worker's current list (`AllowedOwners`).
 */
export class TenantOwners {
  readonly #known = new Map<string, KnownOwner>();

  async of(digest: string, lookup: () => Promise<KnownOwner>): Promise<KnownOwner> {
    if (this.#known.has(digest)) return this.#known.get(digest) ?? null;
    const known = await lookup();
    // The oldest entry makes room; Map keeps insertion order.
    const oldest = this.#known.keys().next();
    if (this.#known.size >= KNOWN_OWNERS && !oldest.done) this.#known.delete(oldest.value);
    this.#known.set(digest, known);
    return known;
  }
}

/** What the router needs from the isolate around it. */
export interface RouterDeps {
  /** The issuer's key set, kept per isolate, because `createRemoteJWKSet` caches what it fetched. */
  keySet(url: string): JWTVerifyGetKey;
  /** The keys derived from `TENANT_ID_KEY`, kept per isolate and derived again when it changes. */
  keys(tenantIdKey: string): Promise<TenantKeys>;
  log: Logger;
  /** Refusals not yet written to the directory, kept per isolate. */
  refusals: RefusalTally;
  /** The tenants this isolate saw refused for their budget, until their window ends. */
  budgetRefusals: BudgetRefusals;
  /** The owners of the tenants whose renewals this isolate checked. */
  tenantOwners: TenantOwners;
  /** The listed owners' pseudonyms, for the renewal's owner check. */
  allowedOwners: AllowedOwners;
  /** The 500 for a setting that is missing or refused; the entry logs each message once. */
  misconfigured(message: string): Response;
  /** Called on every request that runs with a test-only setting; the entry warns once. */
  testOnly(): void;
}

/**
 * What a failed request's log line says beyond the error: the route, and the tenant's digest and
 * the creator and owner pseudonyms once they are known. The tenant id is kept only to work out the
 * digest.
 */
interface FailureContext {
  route: "create" | "operator" | "tenant";
  tenant?: string;
  creator?: string;
  owner?: string;
  id?: string;
}

/** What the router uses of the Worker's execution context. */
export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

const json = (body: unknown, status: number, headers?: Record<string, string>) =>
  Response.json(body, { status, ...(headers === undefined ? {} : { headers }) });

/** An error as a log line's fields: its class and message, never a stack. */
function describe(error: unknown): { error_class: string; message: string } {
  return {
    error_class: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
  };
}

/** Base64url without padding (RFC 4648, section 5), from Web APIs only. */
function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The raw path after the base path, and the query with its `?`, or null when the path is outside
 * the base path. The base path is matched as whole segments (ADR 0013).
 */
function withinBasePath(url: string, baseUrl: string): { path: string; query: string } | null {
  const origin = new URL(baseUrl).origin;
  const basePath = baseUrl.slice(origin.length);
  const { path, search } = requestTarget(url);
  // Only a query can hold a `?`, so this also keeps an empty query's `?`.
  const query = url.includes("?") ? `?${search}` : "";
  if (basePath === "") return { path, query };
  if (path !== basePath && !path.startsWith(`${basePath}/`)) return null;
  return { path: path.slice(basePath.length) || "/", query };
}

function directoryOf(settings: HostedSettings): DirectoryStub {
  return settings.directory.get(settings.directory.idFromName(DIRECTORY_NAME));
}

/**
 * Counts a refusal in the isolate under `name` (its reason, or its reason and scope); the counts
 * reach the directory in batches: with the next confirmed creation, with the next read of the
 * metrics, or at most once a minute through `waitUntil`.
 */
function countRefusal(
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  name: string,
): void {
  deps.refusals.add(name);
  if (ctx === undefined || !deps.refusals.due(Date.now())) return;
  const batch = deps.refusals.take();
  if (batch !== undefined) {
    ctx.waitUntil(
      directoryOf(settings)
        .refused(batch)
        .catch((error: unknown) => {
          deps.refusals.restore(batch);
          deps.log.error("refusal_count_failed", describe(error));
        }),
    );
  }
}

/** The reasons a creation is refused for, the scopes of the two that have one, and pseudonyms. */
type CreationRefusal =
  | { reason: "creation_disabled" | "missing_token" | "invalid_token" | "issuer_unavailable" }
  | { reason: "owner_not_allowed"; owner: string }
  | { reason: "rate_limited"; scope: "creation"; owner: string }
  | {
      reason: "quota_exceeded";
      scope: "creator" | CreationCapScope;
      creator: string;
      owner: string;
    };

/**
 * Logs a refused creation and answers it. A refusal with a token (an invalid one, or one whose
 * issuer's keys could not be had), a quota's, or the burst guard's is also counted, by its reason
 * and scope (`countRefusal`). A refusal while creation is off, without a token, or with a value
 * that is not even shaped like a token (`counted` false) is only logged, so neither the kill switch
 * nor a flood of requests that never carried a token ever writes to the directory.
 */
function refuseCreation(
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  refusal: CreationRefusal,
  response: Response,
  counted = true,
): Response {
  const scope = "scope" in refusal ? refusal.scope : undefined;
  deps.log.info("tenant_creation_refused", {
    reason: refusal.reason,
    ...(scope === undefined ? {} : { scope }),
    ...("creator" in refusal ? { creator: refusal.creator } : {}),
    ...("owner" in refusal ? { owner: refusal.owner } : {}),
  });
  if (!counted || refusal.reason === "creation_disabled" || refusal.reason === "missing_token") {
    return response;
  }
  countRefusal(
    settings,
    deps,
    ctx,
    scope === undefined ? refusal.reason : `${refusal.reason}:${scope}`,
  );
  return response;
}

/** The 401 of a creation without a token (`presented` false) or with an invalid one. */
function unauthorized(presented: boolean): Response {
  return json({ error: presented ? "invalid_token" : "unauthorized" }, 401, {
    "WWW-Authenticate": presented ? `${CREATION_REALM}, error="invalid_token"` : CREATION_REALM,
  });
}

/** A JSON Web Signature in compact form: three base64url segments (RFC 7515, section 7.1). */
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** A 429 with its body and `Retry-After` in whole seconds. */
function tooMany(body: Record<string, string>, retryAfter: number): Response {
  return json(body, 429, { "Retry-After": String(retryAfter) });
}

async function createTenant(
  request: Request,
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  failure: FailureContext,
): Promise<Response> {
  if (!settings.creationEnabled) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "creation_disabled" },
      json({ error: "disabled" }, 503),
    );
  }
  // A header-only check first: no Bearer credentials, or credentials that are not three base64url
  // segments, answer 401 at once, spend no burst guard, and count nothing (the lead's ruling
  // lead-c3-1), so a flood without a real token can neither lock creation out nor write anything.
  const authorization = request.headers.get("authorization");
  const presented = bearerToken(authorization);
  if (presented === null) {
    return refuseCreation(settings, deps, ctx, { reason: "missing_token" }, unauthorized(false));
  }
  if (!COMPACT_JWS.test(presented)) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "invalid_token" },
      unauthorized(true),
      false,
    );
  }
  const keys = await deps.keys(settings.tenantIdKey);
  const checked = await verifyCreationToken(authorization, {
    issuer: settings.issuer,
    audience: settings.audience,
    keys: deps.keySet(settings.jwksUrl),
    nowMs: Date.now(),
  });
  if (!checked.ok) {
    if (checked.reason === "issuer_unavailable") {
      deps.log.error("issuer_unavailable", {
        error_class: checked.error instanceof Error ? checked.error.name : typeof checked.error,
        message: checked.error instanceof Error ? checked.error.message : String(checked.error),
      });
      return refuseCreation(
        settings,
        deps,
        ctx,
        { reason: "issuer_unavailable" },
        // A job may try again in half a minute; `jose` refetches the keys after its cooldown.
        json({ error: "issuer_unavailable" }, 503, { "Retry-After": "30" }),
      );
    }
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: checked.reason },
      unauthorized(checked.reason === "invalid_token"),
    );
  }
  // The allowlist, in the isolate, once the token is verified and before any burst guard, quota,
  // or tenant or limiter object (ADR 0024, after the security review's finding H1): any GitHub
  // Actions job can mint a valid token, so only a listed owner may go on. An empty list allows no
  // one. The refusal joins the isolate's refusal tally (src/hosted/refusals.ts), as `invalid_token`
  // does (the lead's ruling lead-c10-1).
  const owner = await ownerPseudonym(keys, checked.ownerId);
  failure.owner = owner;
  if (!settings.allowedOwnerIds.has(checked.ownerId)) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "owner_not_allowed", owner },
      ownerNotAllowed(),
    );
  }
  // The probe's reserved pool: its repository, and exactly its scheduled workflow on `main`
  // (ADR 0024). Anything else from that repository, a dispatch from another branch included, meets
  // its owner's caps like any creation.
  const pool =
    settings.probeRepositoryId !== null &&
    decimalId(checked.repositoryId) === settings.probeRepositoryId &&
    checked.workflowRef === PROBE_WORKFLOW_REF;
  // The burst guard after the token check and the allowlist (the lead's ruling lead-c3-1), keyed by
  // the owner (finding M1), so one owner's flood cannot lock another out of creating, and a flood
  // without a valid token or a listed owner spends nothing; the pool spends its own key, so a flood
  // from the probe's own owner cannot block the probe either (lead-c10-1). Approximate and per
  // location, so the exact quotas below do the real work.
  if (!(await settings.creationBurst.limit({ key: pool ? POOL_BURST_KEY : owner })).success) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "rate_limited", scope: "creation", owner },
      tooMany({ error: "rate_limited" }, BURST_PERIOD_SECONDS),
    );
  }

  const creator = await creatorPseudonym(keys, checked.repositoryId);
  failure.creator = creator;
  // A pool creation skips the creator's hourly quota and meets the pool's own caps only, so the
  // repository's other workflows cannot spend the probe's places (the lead's ruling lead-c10-2).
  if (pool) {
    return registerAndProvision(settings, deps, ctx, failure, keys, { creator, owner, pool });
  }
  // The creator's hourly quota, in the creator's own limiter object (decision D11); keyed by the
  // verified token's repository, so no header, address, or location changes whose quota it is.
  const limiter = settings.limiter.get(settings.limiter.idFromName(creator));
  const acquired = await limiter.acquire(CREATOR_HOURLY_CREATIONS, settings.creatorWindowMs);
  if (!acquired.ok) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "quota_exceeded", scope: "creator", creator, owner },
      tooMany(
        { error: "quota_exceeded", scope: "creator" },
        retryAfterSeconds(acquired.retryAtMs, Date.now()),
      ),
    );
  }
  // Every way out below that creates nothing gives the creator's place back.
  let created = false;
  try {
    const response = await registerAndProvision(settings, deps, ctx, failure, keys, {
      creator,
      owner,
      pool,
    });
    created = response.status === 201;
    return response;
  } finally {
    if (!created) {
      await limiter.release(acquired.atMs).catch((error: unknown) => {
        deps.log.error("quota_release_failed", { creator, ...describe(error) });
      });
    }
  }
}

/**
 * The rest of a creation, once the creator's quota has a place for it, or at once for the pool.
 * A pool tenant lives at most `POOL_TTL_MS`, 1 hour from its creation, and no renewal moves it
 * further (the lead's ruling lead-c10-2): the probe needs minutes and runs every 6 hours.
 */
async function registerAndProvision(
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  failure: FailureContext,
  keys: TenantKeys,
  who: { creator: string; owner: string; pool: boolean },
): Promise<Response> {
  const { creator, owner, pool } = who;
  const id = await mintTenantId(keys);
  const digest = await tenantDigest(id);
  failure.tenant = digest;
  const objectId = settings.tenants.idFromName(id);
  const baseUrl = `${settings.baseUrl}/t/${id}`;
  const createdMs = Date.now();
  const ttlMs = pool ? Math.min(settings.ttlMs, POOL_TTL_MS) : settings.ttlMs;
  const maxLifetimeMs = pool
    ? Math.min(settings.maxLifetimeMs, POOL_TTL_MS)
    : settings.maxLifetimeMs;
  const expiresMs = createdMs + ttlMs;
  const adminToken = base64url(crypto.getRandomValues(new Uint8Array(ADMIN_TOKEN_BYTES)));
  const directory = directoryOf(settings);
  const tenant = settings.tenants.get(objectId);
  // The directory first, which keeps the caps and writes nothing when one refuses; the row counts
  // as a creation only once the tenant is provisioned and confirmed, and a creation that fails
  // takes it back out.
  const registration = await directory.register(
    { digest, objectId: objectId.toString(), creator, owner, pool, createdMs, expiresMs },
    settings.caps,
  );
  if (!registration.ok) {
    return refuseCreation(
      settings,
      deps,
      ctx,
      { reason: "quota_exceeded", scope: registration.scope, creator, owner },
      tooMany(
        { error: "quota_exceeded", scope: registration.scope },
        retryAfterSeconds(registration.retryAtMs, Date.now()),
      ),
    );
  }
  let provisioned = false;
  try {
    await tenant.provision({
      digest,
      baseUrl,
      adminTokenDigest: toHex(await digestAdminToken(adminToken)),
      createdMs,
      expiresMs,
      ttlMs,
      maxExpiresMs: createdMs + maxLifetimeMs,
      requestBudget: settings.requestBudget,
      budgetWindowMs: settings.budgetWindowMs,
    });
    provisioned = true;
    const refusals = deps.refusals.take();
    let confirmed: boolean;
    try {
      confirmed = await directory.confirmed(digest, refusals);
    } catch (error) {
      if (refusals !== undefined) deps.refusals.restore(refusals);
      throw error;
    }
    if (!confirmed) throw new Error("The registry lost the row of a tenant being created.");
  } catch (error) {
    deps.log.error("tenant_creation_failed", {
      tenant: digest,
      creator,
      owner,
      step: provisioned ? "confirm" : "provision",
      ...describe(error),
    });
    // The id was never handed out: nothing of the tenant is kept.
    try {
      if (provisioned) await tenant.destroy();
      await directory.remove(digest);
    } catch (cleanup) {
      deps.log.error("registry_cleanup_failed", { tenant: digest, ...describe(cleanup) });
    }
    throw error;
  }
  deps.log.info("tenant_created", {
    tenant: digest,
    creator,
    owner,
    pool,
    expires_at: isoTime(expiresMs),
  });
  // The admin token appears here and nowhere else; the tenant keeps only its digest.
  return json(
    {
      base_url: baseUrl,
      admin_token: adminToken,
      expires_at: isoTime(expiresMs),
      policy_url: policyUrl(settings.baseUrl),
    },
    201,
    { "Cache-Control": "no-store" },
  );
}

/** Which operator endpoint a request is for, or null for none. */
function operatorRoute(
  method: string,
  path: string,
): "list" | "metrics" | "delete" | "delete-matching" | null {
  if (method === "GET" && path === "/tenants") return "list";
  if (method === "GET" && path === "/tenants/metrics") return "metrics";
  // Every tenant of one owner or one creator, named in the query (ADR 0024).
  if (method === "DELETE" && path === "/tenants") return "delete-matching";
  // `/tenants/` and one more segment, whatever it holds; its form is checked after the token.
  if (
    method === "DELETE" &&
    path.startsWith("/tenants/") &&
    !path.includes("/", "/tenants/".length)
  ) {
    return "delete";
  }
  return null;
}

/**
 * Deletes one tenant the registry named: its storage first, then its row, so a failure leaves the
 * row and the operator can try again; whether this call removed the row.
 */
async function deleteTenant(
  settings: HostedSettings,
  deps: RouterDeps,
  directory: DirectoryStub,
  found: FoundTenant,
): Promise<boolean> {
  const held = await settings.tenants.get(settings.tenants.idFromString(found.objectId)).destroy();
  if (!held) {
    // The registry named a tenant whose object holds none (it expired, or its creation failed).
    deps.log.warn("registry_mismatch", { tenant: found.digest, step: "delete" });
  }
  const removed = await directory.remove(found.digest);
  deps.log.info("tenant_deleted", {
    tenant: found.digest,
    creator: found.creator,
    owner: found.owner,
  });
  return removed !== null;
}

/**
 * `DELETE /tenants?owner={pseudonym}` or `DELETE /tenants?creator={pseudonym}`: deletes every
 * tenant of one owner or one creator, pending ones included, one at a time as
 * `DELETE /tenants/{digest}` does, and answers how many it deleted (ADR 0024). The query names
 * exactly one of the two, once, with 64 lowercase hexadecimal characters; anything else is 400 and
 * reaches no object. A failure part of the way answers 500 and leaves the rest, so the same
 * request can be sent again.
 */
async function deleteMatching(
  query: string,
  settings: HostedSettings,
  deps: RouterDeps,
): Promise<Response> {
  const entries = [...new URLSearchParams(query.slice(1))];
  const [entry] = entries;
  if (
    entries.length !== 1 ||
    entry === undefined ||
    (entry[0] !== "owner" && entry[0] !== "creator") ||
    !isTenantDigest(entry[1])
  ) {
    return json(
      {
        error: "invalid_request",
        message:
          "Name one owner or one creator: ?owner= or ?creator= and its pseudonym, 64 lowercase " +
          "hexadecimal characters, as GET /tenants lists it.",
      },
      400,
    );
  }
  const [by, pseudonym] = entry;
  const directory = directoryOf(settings);
  let deleted = 0;
  for (const found of await directory.matching(by, pseudonym)) {
    if (await deleteTenant(settings, deps, directory, found)) deleted++;
  }
  deps.log.info("tenants_deleted", { [by]: pseudonym, deleted });
  return json({ deleted }, 200);
}

/** The operator endpoints, after the operator token; `POST /tenants` never reaches here. */
async function operate(
  request: Request,
  path: string,
  query: string,
  settings: HostedSettings,
  deps: RouterDeps,
  failure: FailureContext,
): Promise<Response> {
  const route = operatorRoute(request.method, path);
  if (route === null) return tenantNotFound();
  // The Origin and Host rules and the token, as for an admin API (ADR 0014): the Worker's own
  // ADMIN_TOKEN, which opens no tenant, and which no tenant's token can stand in for.
  const refusal = await adminRefusal(
    { method: request.method, path, headers: request.headers },
    settings.baseUrl,
    await digestAdminToken(settings.adminToken),
  );
  if (refusal !== null) return refusalResponse(refusal);
  const directory = directoryOf(settings);
  if (route === "list") {
    const tenants = await directory.list();
    return json(
      {
        tenants: tenants.map((row) => ({
          digest: row.digest,
          creator: row.creator,
          owner: row.owner,
          pool: row.pool,
          state: row.state,
          created_at: isoTime(row.createdMs),
          expires_at: isoTime(row.expiresMs),
        })),
      },
      200,
    );
  }
  if (route === "metrics") {
    // The isolate's pending refusal counts first, so the operator reads them too.
    const pending = deps.refusals.take();
    if (pending !== undefined) {
      try {
        await directory.refused(pending);
      } catch (error) {
        deps.refusals.restore(pending);
        throw error;
      }
    }
    const metrics = await directory.metrics();
    return json(
      {
        live_tenants: metrics.liveTenants,
        creations_today: metrics.creationsToday,
        // Counted per isolate and written in batches, so approximate.
        refusals_today: metrics.refusalsToday,
        // The probe's reserved pool, inside the two counts above (ADR 0024).
        pool_live_tenants: metrics.poolLiveTenants,
        pool_creations_today: metrics.poolCreationsToday,
        // The kill switches as this Worker reads them, so an operator sees a change took effect.
        creation_enabled: settings.creationEnabled,
        serving_enabled: settings.servingEnabled,
      },
      200,
    );
  }
  if (route === "delete-matching") return deleteMatching(query, settings, deps);
  // Only a digest's form reaches the directory (ADR 0015).
  const digest = path.slice("/tenants/".length);
  if (!isTenantDigest(digest)) return tenantNotFound();
  failure.tenant = digest;
  const found = await directory.lookup(digest);
  if (found === null) return tenantNotFound();
  failure.creator = found.creator;
  if (found.owner !== null) failure.owner = found.owner;
  await deleteTenant(settings, deps, directory, found);
  return new Response(null, { status: 204 });
}

/**
 * Whether a renewal's tenant still has a listed owner (finding L2, ADR 0024), and that owner's
 * pseudonym, from the registry. The entry only passes the decision on: the tenant's object checks
 * the renewal's admin token first, and refuses an authenticated renewal whose owner is no longer
 * listed (the lead's ruling lead-c10-2), so an anonymous or wrong-token renewal learns nothing of
 * the owner. A row with no owner, written before directory migration 2, cannot show a listed one.
 * A tenant the registry no longer holds goes on as before: the object finds it gone, or the
 * registry refuses to record its renewal, and answers 404.
 */
async function renewalOwner(
  settings: HostedSettings,
  deps: RouterDeps,
  keys: TenantKeys,
  digest: string,
): Promise<{ owner: string | null; allowed: boolean }> {
  const known = await deps.tenantOwners.of(digest, async () => {
    const found = await directoryOf(settings).lookup(digest);
    return found === null ? null : { owner: found.owner };
  });
  if (known === null) return { owner: null, allowed: true };
  if (known.owner === null) return { owner: null, allowed: false };
  const listed = await deps.allowedOwners.pseudonyms(keys, settings.allowedOwnerIds);
  return { owner: known.owner, allowed: listed.has(known.owner) };
}

/** Logs and counts a tenant request that the Worker refused, and answers it. */
function refuseTenantRequest(
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  digest: string,
  reason: "rate_limited" | "budget_exceeded",
  response: Response,
): Response {
  deps.log.info("tenant_request_refused", { tenant: digest, reason });
  countRefusal(settings, deps, ctx, reason === "rate_limited" ? "rate_limited:tenant" : reason);
  return response;
}

/**
 * A tenant's request: verified, then forwarded without the base path and `/t/{id}`, unless this
 * isolate already saw the tenant refused for its budget, or the tenant's burst guard refuses it.
 */
async function forward(
  request: Request,
  path: string,
  query: string,
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  keys: TenantKeys,
  failure: FailureContext,
): Promise<Response> {
  if (!settings.servingEnabled) return json({ error: "disabled" }, 503);
  const end = path.indexOf("/", "/t/".length);
  const id = end === -1 ? path.slice("/t/".length) : path.slice("/t/".length, end);
  // The raw segment: an uppercase or percent-encoded id is not a tenant id, and an id whose tag
  // fails reaches no object.
  if (!(await verifyTenantId(keys, id))) return tenantNotFound();
  failure.id = id;
  const digest = await tenantDigest(id);
  failure.tenant = digest;
  const rest = end === -1 ? "/" : path.slice(end);
  // A renewal or a self-deletion skips this isolate's memory of a budget refusal, because only the
  // object knows the tenant's admin token: the object exempts an authorized renewal or deletion
  // from the budget and refuses any other past it, so one without the token still meets the
  // budget, there, and every one meets the burst guard below (lead-c3-1, step C12).
  const renewal = isRenewal(request.method, rest);
  const exempt = renewal || isSelfDeletion(request.method, rest);
  // A tenant this isolate saw refused for its budget is refused here until its window ends,
  // without a Durable Object request (the lead's ruling lead-c1-1).
  const refusedUntil = exempt ? null : deps.budgetRefusals.refusedUntil(digest, Date.now());
  if (refusedUntil !== null) {
    return refuseTenantRequest(
      settings,
      deps,
      ctx,
      digest,
      "budget_exceeded",
      tooMany({ error: "budget_exceeded" }, retryAfterSeconds(refusedUntil, Date.now())),
    );
  }
  if (!(await settings.tenantBurst.limit({ key: digest })).success) {
    return refuseTenantRequest(
      settings,
      deps,
      ctx,
      digest,
      "rate_limited",
      tooMany({ error: "rate_limited" }, BURST_PERIOD_SECONDS),
    );
  }
  const owner = renewal ? await renewalOwner(settings, deps, keys, digest) : null;
  const origin = new URL(settings.baseUrl).origin;
  const forwarded = new Request(`${origin}${rest}${query}`, request);
  // Headers named `x-orcid-mock-` are this entry's own, so none from the client reaches the
  // object (the lead's ruling lead-c3-1); the renewal's owner decision is set only after.
  for (const name of [...forwarded.headers.keys()]) {
    if (name.toLowerCase().startsWith(INTERNAL_HEADER_PREFIX)) forwarded.headers.delete(name);
  }
  if (owner !== null) forwarded.headers.set(OWNER_ALLOWED_HEADER, owner.allowed ? "true" : "false");
  const response = await settings.tenants.get(settings.tenants.idFromName(id)).fetch(forwarded);
  const until = response.headers.get(BUDGET_UNTIL_HEADER);
  const ownerRefused = response.headers.has(OWNER_REFUSED_HEADER);
  if (until === null && !ownerRefused) return response;
  if (ownerRefused) {
    // An authenticated renewal whose owner is no longer listed (ADR 0024).
    deps.log.info("tenant_renewal_refused", {
      tenant: digest,
      owner: owner?.owner ?? null,
      reason: "owner_not_allowed",
    });
    countRefusal(settings, deps, ctx, "owner_not_allowed:renewal");
  }
  if (until !== null) {
    // The object refused the tenant for its budget: remember it until the window ends, and count
    // it.
    const untilMs = Number(until);
    if (response.status === 429 && Number.isSafeInteger(untilMs)) {
      deps.budgetRefusals.remember(digest, untilMs, Date.now(), settings.budgetWindowMs);
      countRefusal(settings, deps, ctx, "budget_exceeded");
    } else {
      deps.log.warn("budget_header_invalid", { tenant: digest, status: response.status });
    }
  }
  // The answer goes on without the internal headers, which are for this entry only.
  const headers = new Headers(response.headers);
  headers.delete(BUDGET_UNTIL_HEADER);
  headers.delete(OWNER_REFUSED_HEADER);
  return new Response(response.body, { status: response.status, headers });
}

/**
 * The answer with `X-Content-Type-Options: nosniff`, which every answer of the hosted Worker
 * carries, whatever produced it: a browser then never reads a body as anything but its declared
 * type. A tenant's answer comes from its object's `fetch`, whose headers workerd makes immutable,
 * so the answer is copied when it lacks the header.
 */
function withNosniff(response: Response): Response {
  if (response.headers.get("x-content-type-options") === "nosniff") return response;
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** The hosted Worker's `fetch`: every answer carries `nosniff` (`withNosniff`). */
export async function handleHostedRequest(
  request: Request,
  env: HostedEnv,
  deps: RouterDeps,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  return withNosniff(await answerHostedRequest(request, env, deps, ctx));
}

/** What the hosted Worker answers, before `handleHostedRequest` adds `nosniff`. */
async function answerHostedRequest(
  request: Request,
  env: HostedEnv,
  deps: RouterDeps,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  const checked = readHostedSettings(env);
  if (!checked.ok) return deps.misconfigured(checked.message);
  const { settings } = checked;
  if (settings.testOnly) {
    // Test-only settings serve only requests addressed to a test host, so a production route that
    // somehow carried them would still serve nothing.
    if (!isTestHost(request.url)) {
      return deps.misconfigured(
        "A TEST_ONLY_ setting is set, and this request's host is not a loopback or .test " +
          "address; test-only settings are refused outside tests.",
      );
    }
    deps.testOnly();
  }
  const target = withinBasePath(request.url, settings.baseUrl);
  if (target === null) return tenantNotFound();
  const { path, query } = target;
  // The policy page and the landing page are static: they answer before any kill switch, token,
  // limiter, or object; a misconfigured Worker still refuses them, as it refuses every request until
  // its settings are valid (ADRs 0015 and 0028). The landing page is built from `PUBLIC_BASE_URL`
  // alone, never from the request.
  if (request.method === "GET" || request.method === "HEAD") {
    if (path === POLICY_PATH) return policyResponse(request.method);
    if (path === LANDING_PATH) return landingResponse(request.method, settings.baseUrl);
  }
  const isCreation = path === "/tenants" && request.method === "POST";
  const isOperation = !isCreation && (path === "/tenants" || path.startsWith("/tenants/"));
  if (!isCreation && !isOperation && !path.startsWith("/t/")) return tenantNotFound();
  const failure: FailureContext = {
    route: isCreation ? "create" : isOperation ? "operator" : "tenant",
  };
  try {
    if (isCreation) return await createTenant(request, settings, deps, ctx, failure);
    if (isOperation) return await operate(request, path, query, settings, deps, failure);
    const keys = await deps.keys(settings.tenantIdKey);
    return await forward(request, path, query, settings, deps, ctx, keys, failure);
  } catch (error) {
    if (failure.id !== undefined && failure.tenant === undefined) {
      failure.tenant = await tenantDigest(failure.id);
    }
    deps.log.error("hosted_request_failed", {
      route: failure.route,
      ...(failure.tenant === undefined ? {} : { tenant: failure.tenant }),
      ...(failure.creator === undefined ? {} : { creator: failure.creator }),
      ...(failure.owner === undefined ? {} : { owner: failure.owner }),
      ...describe(error),
    });
    return json({ error: "internal_error" }, 500);
  }
}
