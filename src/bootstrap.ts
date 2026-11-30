// The portable composition root: a users file (or a store the caller built) in, a mock app and its
// store out. server.ts and the Worker's Durable Object both use it, so they build the app the same
// way.
import type { Hono } from "hono";
import { ADMIN_TOKEN_DIGEST_BYTES, withAdminGate } from "./admin-gate";
import { type AppEnv, createApp, type FetchHandler } from "./app";
import { DEFAULT_MAX_REQUEST_BODY_BYTES, withBodyCap } from "./body-cap";
import type { CoreConfig } from "./config";
import { FixtureError, parseUsersFile } from "./fixtures/load";
import { createLogger, type Logger } from "./log";
import { MemoryStore } from "./store/memory";
import type { Store } from "./store/types";

export { digestAdminToken } from "./admin-gate";
export type { FetchHandler } from "./app";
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
  const store = opts.store ?? (await storeFromUsers(opts));
  const log = opts.log ?? createLogger(opts.config.logLevel);
  // A copy, so that a caller who reuses its array cannot change the token afterwards.
  const tokenDigest = digest === null ? null : new Uint8Array(digest);
  const app = createApp({ config: opts.config, store, log, adminTokenDigest: tokenDigest });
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
