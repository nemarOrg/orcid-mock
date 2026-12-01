// The hosted Worker's router (Architecture Decision Records (ADRs) 0013 to 0015): it checks the
// settings, strips the base path of `PUBLIC_BASE_URL`, and then, on the raw path,
// - `POST /tenants` creates a tenant from a GitHub Actions OpenID Connect token;
// - `GET /tenants`, `GET /tenants/metrics`, and `DELETE /tenants/{digest}` are the operator's,
//   behind the Worker's own `ADMIN_TOKEN`;
// - `/t/{id}`, followed by `/` or by nothing, is a tenant: the id's tag is verified in constant
//   time before any object is addressed, and the rest of the request goes to the object
//   `idFromName(id)`;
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
  type TenantKeys,
  tenantDigest,
  toHex,
  verifyTenantId,
} from "./ids";
import { verifyCreationToken } from "./oidc";
import type { RefusalTally } from "./refusals";
import { type HostedEnv, type HostedSettings, isTestHost, readHostedSettings } from "./settings";
import { tenantNotFound } from "./tenant";
import type { DirectoryStub } from "./types";

/** The challenge of a refused creation token (RFC 6750, section 3). */
const CREATION_REALM = 'Bearer realm="orcid-mock-hosted"';

/** The size of a tenant's admin token before encoding: 32 random bytes (ADR 0014). */
const ADMIN_TOKEN_BYTES = 32;

/** What the router needs from the isolate around it. */
export interface RouterDeps {
  /** The issuer's key set, kept per isolate, because `createRemoteJWKSet` caches what it fetched. */
  keySet(url: string): JWTVerifyGetKey;
  /** The keys derived from `TENANT_ID_KEY`, kept per isolate and derived again when it changes. */
  keys(tenantIdKey: string): Promise<TenantKeys>;
  log: Logger;
  /** Refused creations not yet written to the directory, kept per isolate. */
  refusals: RefusalTally;
  /** The 500 for a setting that is missing or refused; the entry logs each message once. */
  misconfigured(message: string): Response;
  /** Called on every request that runs with a test-only setting; the entry warns once. */
  testOnly(): void;
}

/**
 * What a failed request's log line says beyond the error: the route, and the tenant's digest and
 * the creator pseudonym once they are known. The tenant id is kept only to work out the digest.
 */
interface FailureContext {
  route: "create" | "operator" | "tenant";
  tenant?: string;
  creator?: string;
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
 * Logs a refused creation and answers it. A refusal with a token (an invalid one, or one whose
 * issuer's keys could not be had) is also counted in the isolate, and the counts reach the
 * directory in batches: with the next confirmed creation, or at most once a minute through
 * `waitUntil`. A refusal while creation is off, or without a token, is only logged, so neither the
 * kill switch nor a flood of empty requests ever writes to the directory.
 */
function refuseCreation(
  settings: HostedSettings,
  deps: RouterDeps,
  ctx: ExecutionContextLike | undefined,
  reason: "creation_disabled" | "missing_token" | "invalid_token" | "issuer_unavailable",
  response: Response,
): Response {
  deps.log.info("tenant_creation_refused", { reason });
  if (reason === "creation_disabled" || reason === "missing_token") return response;
  deps.refusals.add(reason);
  if (ctx === undefined || !deps.refusals.due(Date.now())) return response;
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
  return response;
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
      "creation_disabled",
      json({ error: "disabled" }, 503),
    );
  }
  const keys = await deps.keys(settings.tenantIdKey);
  const checked = await verifyCreationToken(request.headers.get("authorization"), {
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
        "issuer_unavailable",
        // A job may try again in half a minute; `jose` refetches the keys after its cooldown.
        json({ error: "issuer_unavailable" }, 503, { "Retry-After": "30" }),
      );
    }
    const presented = checked.reason === "invalid_token";
    return refuseCreation(
      settings,
      deps,
      ctx,
      checked.reason,
      json({ error: presented ? "invalid_token" : "unauthorized" }, 401, {
        "WWW-Authenticate": presented ? `${CREATION_REALM}, error="invalid_token"` : CREATION_REALM,
      }),
    );
  }

  const creator = await creatorPseudonym(keys, checked.repositoryId);
  failure.creator = creator;
  const id = await mintTenantId(keys);
  const digest = await tenantDigest(id);
  failure.tenant = digest;
  const objectId = settings.tenants.idFromName(id);
  const baseUrl = `${settings.baseUrl}/t/${id}`;
  const createdMs = Date.now();
  const expiresMs = createdMs + settings.ttlMs;
  const adminToken = base64url(crypto.getRandomValues(new Uint8Array(ADMIN_TOKEN_BYTES)));
  const directory = directoryOf(settings);
  const tenant = settings.tenants.get(objectId);
  // The directory first, where step C3 adds the creation caps; the row counts only once the
  // tenant is provisioned and confirmed, and a creation that fails takes it back out.
  await directory.register({
    digest,
    objectId: objectId.toString(),
    creator,
    createdMs,
    expiresMs,
  });
  let provisioned = false;
  try {
    await tenant.provision({
      digest,
      baseUrl,
      adminTokenDigest: toHex(await digestAdminToken(adminToken)),
      createdMs,
      expiresMs,
      ttlMs: settings.ttlMs,
      maxExpiresMs: createdMs + settings.maxLifetimeMs,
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
  deps.log.info("tenant_created", { tenant: digest, creator, expires_at: isoTime(expiresMs) });
  // The admin token appears here and nowhere else; the tenant keeps only its digest.
  return json({ base_url: baseUrl, admin_token: adminToken, expires_at: isoTime(expiresMs) }, 201, {
    "Cache-Control": "no-store",
  });
}

/** Which operator endpoint a request is for, or null for none. */
function operatorRoute(method: string, path: string): "list" | "metrics" | "delete" | null {
  if (method === "GET" && path === "/tenants") return "list";
  if (method === "GET" && path === "/tenants/metrics") return "metrics";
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

/** The operator endpoints, after the operator token; `POST /tenants` never reaches here. */
async function operate(
  request: Request,
  path: string,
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
          state: row.state,
          created_at: isoTime(row.createdMs),
          expires_at: isoTime(row.expiresMs),
        })),
      },
      200,
    );
  }
  if (route === "metrics") {
    const metrics = await directory.metrics();
    return json(
      {
        live_tenants: metrics.liveTenants,
        creations_today: metrics.creationsToday,
        // Counted per isolate and written in batches, so approximate.
        refusals_today: metrics.refusalsToday,
        // The kill switches as this Worker reads them, so an operator sees a change took effect.
        creation_enabled: settings.creationEnabled,
        serving_enabled: settings.servingEnabled,
      },
      200,
    );
  }
  // Only a digest's form reaches the directory (ADR 0015).
  const digest = path.slice("/tenants/".length);
  if (!isTenantDigest(digest)) return tenantNotFound();
  failure.tenant = digest;
  const found = await directory.lookup(digest);
  if (found === null) return tenantNotFound();
  failure.creator = found.creator;
  // The storage first, then the row: a failure leaves the row, so the operator can try again.
  const held = await settings.tenants.get(settings.tenants.idFromString(found.objectId)).destroy();
  if (!held) {
    // The registry named a tenant whose object holds none (it expired, or its creation failed).
    deps.log.warn("registry_mismatch", { tenant: digest, step: "delete" });
  }
  await directory.remove(digest);
  deps.log.info("tenant_deleted", { tenant: digest, creator: found.creator });
  return new Response(null, { status: 204 });
}

/** A tenant's request: verified, then forwarded without the base path and `/t/{id}`. */
async function forward(
  request: Request,
  path: string,
  query: string,
  settings: HostedSettings,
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
  const rest = end === -1 ? "/" : path.slice(end);
  const origin = new URL(settings.baseUrl).origin;
  const forwarded = new Request(`${origin}${rest}${query}`, request);
  return settings.tenants.get(settings.tenants.idFromName(id)).fetch(forwarded);
}

/** The hosted Worker's `fetch`. */
export async function handleHostedRequest(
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
  const isCreation = path === "/tenants" && request.method === "POST";
  const isOperation = !isCreation && (path === "/tenants" || path.startsWith("/tenants/"));
  if (!isCreation && !isOperation && !path.startsWith("/t/")) return tenantNotFound();
  const failure: FailureContext = {
    route: isCreation ? "create" : isOperation ? "operator" : "tenant",
  };
  try {
    if (isCreation) return await createTenant(request, settings, deps, ctx, failure);
    if (isOperation) return await operate(request, path, settings, deps, failure);
    const keys = await deps.keys(settings.tenantIdKey);
    return await forward(request, path, query, settings, keys, failure);
  } catch (error) {
    if (failure.id !== undefined) failure.tenant = await tenantDigest(failure.id);
    deps.log.error("hosted_request_failed", {
      route: failure.route,
      ...(failure.tenant === undefined ? {} : { tenant: failure.tenant }),
      ...(failure.creator === undefined ? {} : { creator: failure.creator }),
      ...describe(error),
    });
    return json({ error: "internal_error" }, 500);
  }
}
