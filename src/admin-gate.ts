// The admin API's guard: the `Origin` and `Host` rules of ADR 0009 and the optional bearer token of
// ADR 0014. These are orcid-mock's own rules, not ORCID's.
// It runs twice: in a `fetch` wrapper in front of Hono, on the path exactly as Hono's router will
// route it, so neither a percent-encoded path nor a routing bug can skip it, and again in the admin
// router's own middleware (`src/routes/admin.ts`) as a second layer. Both layers call
// `adminRefusal`, so they cannot disagree.
import type { FetchHandler } from "./app";
import type { CoreConfig } from "./config";
import type { Logger } from "./log";

/** The length of a SHA-256 digest, the only form in which the app holds the admin token. */
export const ADMIN_TOKEN_DIGEST_BYTES = 32;

/** The challenge of a refused token (RFC 6750, section 3). */
export const ADMIN_TOKEN_CHALLENGE = 'Bearer realm="orcid-mock-admin"';

export type AdminRefusal =
  | { status: 403; error: "forbidden_origin" | "forbidden_host" }
  | { status: 401; error: "unauthorized" };

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

// `host` or `[ipv6]`, then an optional `:port`; nothing else (no userinfo, path, or list).
const HOST_HEADER = /^(\[[0-9a-f:.]+\]|[^\s:[\]/?#@\\,]+)(?::[0-9]*)?$/i;

// An authentication scheme, one or more spaces, and the credentials (RFC 9110, section 11.4).
// The header value reaches here with its surrounding whitespace already removed.
const AUTHORIZATION = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+) +(.+)$/;

/** Whether `path`, as Hono's router routes it, is the admin API's: `/__admin` or under it. */
export function isAdminPath(path: string): boolean {
  return path === "/__admin" || path.startsWith("/__admin/");
}

/**
 * The hostname of a `Host` header value, lowercased, or null when the value is not a host and an
 * optional port. A bare `::1` has no port to strip, so it is its own hostname.
 */
function hostnameOf(host: string | null): string | null {
  if (host === null) return null;
  if (host === "::1") return host;
  const match = HOST_HEADER.exec(host);
  return match?.[1] === undefined ? null : match[1].toLowerCase();
}

/** The SHA-256 digest of an admin token: what `createMockApp` takes, and all the app keeps. */
export async function digestAdminToken(token: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

/**
 * Compares two digests in time that does not depend on where they differ: an exclusive-or
 * accumulated over every byte. Standard Web Crypto has no timing-safe comparison, and
 * Cloudflare's `timingSafeEqual` is an extension that Bun lacks (ADR 0014). Both digests are
 * SHA-256, so their lengths are fixed and reveal nothing.
 */
function sameDigest(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

/**
 * Whether two secrets are equal, compared as the admin token is: by their SHA-256 digests, in time
 * that depends neither on where they differ nor on their lengths. For a client secret, which the
 * token and revoke endpoints compare with the stored one.
 */
export async function sameSecret(presented: string, stored: string): Promise<boolean> {
  const [a, b] = await Promise.all([digestAdminToken(presented), digestAdminToken(stored)]);
  return sameDigest(a, b);
}

/** Whether `Authorization` carries `Bearer <token>` whose digest is `digest`. */
async function presentsToken(authorization: string | null, digest: Uint8Array): Promise<boolean> {
  const match = authorization === null ? null : AUTHORIZATION.exec(authorization);
  // RFC 9110, section 11.1: the scheme is matched without regard to case.
  if (match?.[1]?.toLowerCase() !== "bearer" || match[2] === undefined) return false;
  return sameDigest(await digestAdminToken(match[2]), digest);
}

export interface AdminRequest {
  method: string;
  /** The path as Hono's router routes it (decoded with `decodeURI`), not the raw target. */
  path: string;
  headers: Headers;
}

/**
 * Why the admin API refuses `request`, or null when it may proceed. In order:
 * - the `Origin` rule: an `Origin` other than that of PUBLIC_BASE_URL is refused. Browsers always
 *   send `Origin` on a cross-origin request, and curl and test clients send none, so this stops a
 *   web page without getting in the way of either.
 * - the `Host` rule: a DNS-rebinding page is same-origin to the browser, which sends no `Origin` on
 *   a GET, but its `Host` is the attacker's name, so only a loopback name or the hostname of
 *   PUBLIC_BASE_URL (what callers outside this machine, such as another container, use to reach
 *   the mock) is served. Fail closed: a missing or malformed `Host` is refused.
 * - the token, when one is configured: `Authorization: Bearer <token>`.
 * `GET /__admin/health` is exempt from the last two, so an orchestrator's probe that sends
 * `Host: <pod-ip>:9700` works without a token; it reveals two counts.
 */
export async function adminRefusal(
  request: AdminRequest,
  publicBaseUrl: string,
  tokenDigest: Uint8Array | null,
): Promise<AdminRefusal | null> {
  const base = new URL(publicBaseUrl);
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== base.origin) return { status: 403, error: "forbidden_origin" };
  if (request.method === "GET" && request.path === "/__admin/health") return null;
  const hostname = hostnameOf(request.headers.get("host"));
  if (hostname === null || !(LOOPBACK_HOSTNAMES.has(hostname) || hostname === base.hostname)) {
    return { status: 403, error: "forbidden_host" };
  }
  if (
    tokenDigest !== null &&
    !(await presentsToken(request.headers.get("authorization"), tokenDigest))
  ) {
    return { status: 401, error: "unauthorized" };
  }
  return null;
}

/** The answer to a refused admin request, the same from both layers. */
export function refusalResponse(refusal: AdminRefusal): Response {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (refusal.status === 401) headers.set("WWW-Authenticate", ADMIN_TOKEN_CHALLENGE);
  return new Response(JSON.stringify({ error: refusal.error }), {
    status: refusal.status,
    headers,
  });
}

export interface AdminGateOptions {
  /**
   * The app's own path function (`app.getPath`), so that the gate judges the path the router will
   * route: Hono decodes it with `decodeURI`, so `/%5F%5Fadmin/users` is `/__admin/users`.
   */
  getPath: (request: Request) => string;
  /** Read on every request, as the app reads it: the Bun server sets the base URL once bound. */
  config: CoreConfig;
  /** The SHA-256 digest of the admin token, or null when the admin API has none. */
  tokenDigest: Uint8Array | null;
  /** Refused requests never reach the app's request log, so the gate logs them itself. */
  log: Logger;
}

/** Wraps `next` so that every admin request passes `adminRefusal` before Hono sees it. */
export function withAdminGate(next: FetchHandler, opts: AdminGateOptions): FetchHandler {
  return async (request, env, executionCtx) => {
    const path = opts.getPath(request);
    if (!isAdminPath(path)) return next(request, env, executionCtx);
    const started = performance.now();
    const refusal = await adminRefusal(
      { method: request.method, path, headers: request.headers },
      opts.config.publicBaseUrl,
      opts.tokenDigest,
    );
    if (refusal === null) return next(request, env, executionCtx);
    opts.log.info("request", {
      method: request.method,
      path,
      status: refusal.status,
      ms: Math.round((performance.now() - started) * 10) / 10,
    });
    return refusalResponse(refusal);
  };
}
