// The portable composition root: a users file (or a store the caller built) in, a mock app and its
// store out. server.ts and the Worker's Durable Object both use it, so they build the app the same
// way.
import type { Hono } from "hono";
import { ADMIN_TOKEN_DIGEST_BYTES, withAdminGate } from "./admin-gate";
import { type AppEnv, createApp, type FetchHandler, FixtureLimitError } from "./app";
import { DEFAULT_MAX_REQUEST_BODY_BYTES, withBodyCap } from "./body-cap";
import type { CoreConfig } from "./config";
import { FixtureError, parseUsersFile } from "./fixtures/load";
import { createLogger, type Logger } from "./log";
import { MemoryStore } from "./store/memory";
import type { Store } from "./store/types";

export { digestAdminToken } from "./admin-gate";
export type { FetchHandler } from "./app";
export { FixtureLimitError } from "./app";
export { DEFAULT_MAX_REQUEST_BODY_BYTES } from "./body-cap";

/** What every way of building the app takes. */
interface MockBaseOptions {
  /**
   * Kept by reference, not copied: a caller that learns its bound address after building the app
   * may set `publicBaseUrl` afterwards, and the app reads it on every request.
   */
  config: CoreConfig;
  /** Defaults to a logger at `config.logLevel`. */
  log?: Logger;
  /**
   * The SHA-256 digest of the admin API's bearer token (`digestAdminToken`), or null or absent for
   * none (ADR 0014). The app keeps only the digest, so a caller that stored one need not keep the
   * token.
   */
  adminTokenDigest?: Uint8Array | null;
  /** The largest request body `fetch` hands to the app, in bytes; default 8 MiB (ADR 0014). */
  maxRequestBodyBytes?: number;
  /**
   * The most users and clients the store may hold, each unlimited when absent: the hosted mode's
   * 200 and 5 (ADR 0015). A write that would pass one, a new user or client or a baseline that holds
   * too many, is `400 {"error":"limit_exceeded"}` and changes nothing; replacing one is never
   * refused. The limits sit on the returned store, so a caller's own writes meet them too.
   */
  fixtureLimits?: FixtureLimits;
  /**
   * When true, a redirect of /oauth/authorize to a host that is not the caller's own machine
   * (loopback, `.localhost`, or `.test`) is a page with no script and one link to it, instead of
   * ORCID's 302; default false, and every redirect is ORCID's. Only the hosted mode turns it on,
   * where any tenant registers any redirect URI (ADR 0025).
   */
  redirectInterstitial?: boolean;
}

/** The most users and clients a store may hold; see `MockBaseOptions.fixtureLimits`. */
export interface FixtureLimits {
  users?: number;
  clients?: number;
}

/** Builds the app on a fresh MemoryStore whose baseline is `users`. */
export interface MockOptions extends MockBaseOptions {
  /** A users file already parsed from JSON. */
  users: unknown;
  /** Stamped on every dated item; the caller's clock, so this stays free of I/O. */
  nowMs: number;
  /** What the users came from, for the error message (a file path, say). */
  source?: string;
  /** Never set here: a caller with a store of its own passes `MockStoreOptions`. */
  store?: undefined;
}

/**
 * Builds the app on a store the caller built and seeded, such as the Worker's Durable Object store
 * (ADR 0012), whose baseline and state outlive the app.
 */
export interface MockStoreOptions extends MockBaseOptions {
  /** Served as it is: nothing is loaded into it, so its baseline is the one the caller set. */
  store: Store;
}

export interface MockApp {
  /**
   * What an entry serves: the app behind the admin gate and the body cap. Serving `app.fetch`
   * directly skips both, leaving only the admin router's own middleware.
   */
  fetch: FetchHandler;
  app: Hono<AppEnv>;
  store: Store;
}

/**
 * Builds the app: on a fresh MemoryStore whose baseline is the validated users, or on the caller's
 * own store.
 */
export async function createMockApp(opts: MockOptions | MockStoreOptions): Promise<MockApp> {
  const digest = opts.adminTokenDigest ?? null;
  if (digest !== null && digest.length !== ADMIN_TOKEN_DIGEST_BYTES) {
    throw new TypeError(
      `adminTokenDigest must be a ${ADMIN_TOKEN_DIGEST_BYTES}-byte SHA-256 digest`,
    );
  }
  const maxBytes = opts.maxRequestBodyBytes ?? DEFAULT_MAX_REQUEST_BODY_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxRequestBodyBytes must be a non-negative integer");
  }
  const limits = opts.fixtureLimits ?? {};
  for (const [name, max] of Object.entries(limits)) {
    if (max !== undefined && (!Number.isSafeInteger(max) || max < 0)) {
      throw new RangeError(`fixtureLimits.${name} must be a non-negative integer`);
    }
  }
  const redirectInterstitial = opts.redirectInterstitial ?? false;
  if (typeof redirectInterstitial !== "boolean") {
    throw new TypeError("redirectInterstitial must be true or false");
  }
  const unlimited = opts.store ?? (await storeFromUsers(opts));
  const store =
    limits.users === undefined && limits.clients === undefined
      ? unlimited
      : withFixtureLimits(unlimited, limits);
  const log = opts.log ?? createLogger(opts.config.logLevel);
  // A copy, so that a caller who reuses its array cannot change the token afterwards.
  const tokenDigest = digest === null ? null : new Uint8Array(digest);
  const app = createApp({
    config: opts.config,
    store,
    log,
    adminTokenDigest: tokenDigest,
    redirectInterstitial,
  });
  const getPath = (request: Request) => app.getPath(request);
  // The gate is outermost, so an admin request without the token is refused before its body is read.
  const fetch = withAdminGate(withBodyCap(app.fetch, { maxBytes, getPath, log }), {
    getPath,
    config: opts.config,
    tokenDigest,
    log,
  });
  return { fetch, app, store };
}

/** Validates the users and loads them into a fresh MemoryStore as its baseline. */
async function storeFromUsers(opts: MockOptions): Promise<Store> {
  const loaded = parseUsersFile(opts.users, opts.nowMs);
  if (!loaded.ok) throw new FixtureError(loaded.issues, opts.source);
  const store = new MemoryStore();
  await store.setBaseline(loaded.snapshot);
  return store;
}

/**
 * `inner` with the limits of `fixtureLimits`: a user or client that does not exist yet is refused
 * once the store holds the most it may, and so is a baseline with more than that. The count and
 * the write are separate calls, so two writes that interleave could pass a limit by one; in a
 * Durable Object every store call resolves without yielding to another request, so they do not.
 */
function withFixtureLimits(inner: Store, limits: FixtureLimits): Store {
  const refuseNewUser = async (orcid: string): Promise<void> => {
    if (limits.users === undefined || (await inner.getUser(orcid)) !== null) return;
    if ((await inner.listUsers()).length >= limits.users) {
      throw new FixtureLimitError("users", limits.users);
    }
  };
  const refuseNewClient = async (clientId: string): Promise<void> => {
    if (limits.clients === undefined || (await inner.getClient(clientId)) !== null) return;
    if ((await inner.listClients()).length >= limits.clients) {
      throw new FixtureLimitError("clients", limits.clients);
    }
  };
  return {
    getUser: (orcid) => inner.getUser(orcid),
    listUsers: () => inner.listUsers(),
    insertUser: async (user) => {
      await refuseNewUser(user.orcid);
      return inner.insertUser(user);
    },
    upsertUser: async (user) => {
      await refuseNewUser(user.orcid);
      return inner.upsertUser(user);
    },
    deleteUser: (orcid) => inner.deleteUser(orcid),
    getClient: (clientId) => inner.getClient(clientId),
    listClients: () => inner.listClients(),
    upsertClient: async (client) => {
      await refuseNewClient(client.client_id);
      return inner.upsertClient(client);
    },
    putCode: (code) => inner.putCode(code),
    consumeCode: (code) => inner.consumeCode(code),
    putTokens: (token) => inner.putTokens(token),
    getAccessToken: (accessToken) => inner.getAccessToken(accessToken),
    getRefreshToken: (refreshToken) => inner.getRefreshToken(refreshToken),
    rotateRefresh: (oldRefreshToken, next, revokeOld) =>
      inner.rotateRefresh(oldRefreshToken, next, revokeOld),
    revoke: (token) => inner.revoke(token),
    putSession: (session) => inner.putSession(session),
    getSession: (id) => inner.getSession(id),
    deleteSession: (id) => inner.deleteSession(id),
    nextPutCode: () => inner.nextPutCode(),
    nextMintSeq: () => inner.nextMintSeq(),
    clockOffsetMs: () => inner.clockOffsetMs(),
    advanceClock: (seconds) => inner.advanceClock(seconds),
    getSigningKey: () => inner.getSigningKey(),
    putSigningKeyIfAbsent: (key) => inner.putSigningKeyIfAbsent(key),
    setBaseline: async (snapshot) => {
      if (limits.users !== undefined && snapshot.users.length > limits.users) {
        throw new FixtureLimitError("users", limits.users);
      }
      if (limits.clients !== undefined && snapshot.clients.length > limits.clients) {
        throw new FixtureLimitError("clients", limits.clients);
      }
      return inner.setBaseline(snapshot);
    },
    reset: () => inner.reset(),
  };
}
