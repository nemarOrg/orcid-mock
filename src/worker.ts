// The self-hosted Cloudflare Worker entry (path 3): one orcid-mock on the deployer's own account,
// durable and admin-gated (Architecture Decision Records (ADRs) 0011 to 0014).
//
// The Worker in front checks its bindings and routes; the app and its store live in one
// SQLite-backed Durable Object of the class `OrcidMockTenant`, named `default`, whose store keeps
// users, clients, codes, tokens, sessions, and the signing key across requests, isolates, and
// deploys (ADR 0012). The Worker is reachable from the internet, so it refuses to serve without
// `ADMIN_TOKEN`, and the object serves the app behind the admin gate and a 2 MiB body cap, never
// `app.fetch`, which skips both (ADR 0014).
//
// `PUBLIC_BASE_URL` comes from its binding and nowhere else; deriving it from the request would
// trust the `Host` header, which the architecture forbids. A path in it is removed from each
// request before the object sees it, because a Cloudflare route never strips one (ADR 0013).
//
// Workers forbid random values, outbound requests, and code generation while a module is being
// evaluated, so nothing random or asynchronous runs at module scope: the object builds its store
// and app on its first request and keeps them for its life.
import { createMockApp, digestAdminToken, type FetchHandler } from "./bootstrap";
import { ConfigError, parseAdminToken, parsePublicBaseUrl } from "./config";
import { FixtureError, parseUsersFile } from "./fixtures/load";
import { STARTER_USERS_FILE } from "./fixtures/starter";
import { createLogger } from "./log";
import { requestTarget } from "./request-target";
import {
  type DurableObjectSqlStorage,
  DurableObjectStore,
  StoreVersionError,
} from "./store/durable-object";
import type { Snapshot } from "./store/types";

// The structural types of the few runtime objects used here, declared instead of depending on
// @cloudflare/workers-types, whose globals clash with the portable type check (ADR 0012).

/** What this entry uses of the `TENANT` binding: an object by name, and its `fetch`. */
interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

/** What `OrcidMockTenant` uses of its state: the SQLite-backed storage (ADR 0012). */
interface TenantState {
  /** `deleteAll` drops every table of a SQLite-backed object, as ADR 0013's expiry relies on. */
  storage: DurableObjectSqlStorage & { deleteAll(): Promise<void> };
}

/**
 * The bindings. A text binding is a string, but a `[vars]` entry written without quotes arrives as
 * a number, a boolean, or an object, so the two settings are `unknown` until checked.
 */
export interface WorkerEnv {
  /** Absolute http(s) URL of this Worker as callers reach it; a variable, not a secret. */
  PUBLIC_BASE_URL?: unknown;
  /** The admin API's bearer token, which this entry requires (ADR 0014); a secret. */
  ADMIN_TOKEN?: unknown;
  /** The Durable Object namespace of `OrcidMockTenant`, bound in wrangler.toml. */
  TENANT?: DurableObjectNamespaceLike;
}

/** The one object of a self-hosted Worker, which has tenancy off (ADR 0011). */
const TENANT_NAME = "default";

/**
 * The request-body cap, 2 MiB instead of the default 8 MiB: parsing an 8 MiB users file took about
 * 94 MB of memory (step A1.4 of the production plan), and a Worker isolate has 128 MB (ADR 0014).
 */
const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024;

interface Settings {
  /** `PUBLIC_BASE_URL`, validated, without trailing slashes. */
  baseUrl: string;
  /** `ADMIN_TOKEN`, validated; never echoed. */
  adminToken: string;
}

type Checked = { ok: true; settings: Settings } | { ok: false; response: Response };

/** This entry's own log lines, in the app's JSON-lines format; a logger is only closures. */
const log = createLogger("info");

/**
 * The misconfiguration messages this isolate has logged, so that each is logged once and not on
 * every request. ADR 0002 keeps module state out of the portable layer proper; this entry is the
 * isolate's boundary, and the set holds only messages, which never show the token.
 */
const loggedMisconfigurations = new Set<string>();

/** The 500 for a setting that is missing or refused, logged once per message. */
function misconfigured(message: string): Response {
  if (!loggedMisconfigurations.has(message)) {
    loggedMisconfigurations.add(message);
    log.error("misconfigured", { message });
  }
  return Response.json({ error: "misconfigured", message }, { status: 500 });
}

/** Logs one line for an error, as its class and message (neither ever holds the token). */
function logFailure(event: string, error: unknown): void {
  log.error(event, {
    error_class: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
  });
}

/**
 * The JSON 500 for a failure nothing else answers, instead of the runtime's own error page, with
 * the error logged.
 */
function failed(event: string, error: unknown): Response {
  logFailure(event, error);
  return Response.json({ error: "internal_error" }, { status: 500 });
}

/** What a binding that is set but not text holds, for a message that never shows its value. */
function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
}

/**
 * The bindings, validated, or the 500 that names the first one missing or refused. Each message
 * comes from here or from `ConfigError`, and none shows the token.
 */
function readSettings(env: WorkerEnv): Checked {
  const rawBaseUrl = env.PUBLIC_BASE_URL;
  if (rawBaseUrl === undefined || rawBaseUrl === "") {
    return {
      ok: false,
      response: misconfigured(
        "The PUBLIC_BASE_URL binding is not set. Set it to the absolute URL callers use to " +
          "reach this Worker, for example https://orcid-mock.example.workers.dev; orcid-mock " +
          "puts it in every URL it emits and never derives it from the Host header.",
      ),
    };
  }
  if (typeof rawBaseUrl !== "string") {
    return {
      ok: false,
      response: misconfigured(
        `The PUBLIC_BASE_URL binding is ${kindOf(rawBaseUrl)}, not text. Set it as a quoted ` +
          "string under [vars] in wrangler.toml, or with --var PUBLIC_BASE_URL:https://...",
      ),
    };
  }
  try {
    const baseUrl = parsePublicBaseUrl(rawBaseUrl);
    const rawToken = env.ADMIN_TOKEN;
    if (rawToken === undefined || rawToken === "") {
      return {
        ok: false,
        response: misconfigured(
          "The ADMIN_TOKEN binding is not set. A Worker is reachable from the internet, so its " +
            "admin API always requires a bearer token: set a secret of at least 32 visible ASCII " +
            "characters with `bun x wrangler@4 secret put ADMIN_TOKEN`.",
        ),
      };
    }
    // A token that is not text would skip parseAdminToken's length check, and its value would be
    // compared as text: `ADMIN_TOKEN = 1234` under [vars] would open the admin API to `Bearer 1234`.
    if (typeof rawToken !== "string") {
      return {
        ok: false,
        response: misconfigured(
          `The ADMIN_TOKEN binding is ${kindOf(rawToken)}, not text, so it is not used as a ` +
            "token (the value is not shown). Set it as a secret with " +
            "`bun x wrangler@4 secret put ADMIN_TOKEN`, never under [vars].",
        ),
      };
    }
    return { ok: true, settings: { baseUrl, adminToken: parseAdminToken(rawToken) } };
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, response: misconfigured(error.message) };
    throw error;
  }
}

/**
 * The request as the object serves it, or null when its path is outside the base path, the path
 * of `PUBLIC_BASE_URL` (ADR 0013). The base path is matched on the raw request path as whole
 * segments and removed (`/` when nothing is left), and the rest of the path and the query are kept
 * as sent. With no base path the request goes on untouched. A new URL is built on the origin of
 * `PUBLIC_BASE_URL`, never on the request's.
 */
function withoutBasePath(request: Request, baseUrl: string): Request | null {
  const origin = new URL(baseUrl).origin;
  // parsePublicBaseUrl returns the origin followed by the path without its trailing slashes.
  const basePath = baseUrl.slice(origin.length);
  if (basePath === "") return request;
  const { path, search } = requestTarget(request.url);
  if (path !== basePath && !path.startsWith(`${basePath}/`)) return null;
  const rest = path.slice(basePath.length) || "/";
  // Only a query can hold a `?`, so this also keeps an empty query's `?`.
  const query = request.url.includes("?") ? `?${search}` : "";
  return new Request(`${origin}${rest}${query}`, request);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const checked = readSettings(env);
    if (!checked.ok) return checked.response;
    const namespace = env.TENANT;
    if (namespace === undefined) {
      return misconfigured(
        "The TENANT Durable Object binding is not set. Deploy with the repository's " +
          "wrangler.toml, which binds TENANT to the class OrcidMockTenant.",
      );
    }
    const forwarded = withoutBasePath(request, checked.settings.baseUrl);
    if (forwarded === null) return Response.json({ error: "not_found" }, { status: 404 });
    try {
      return await namespace.get(namespace.idFromName(TENANT_NAME)).fetch(forwarded);
    } catch (error) {
      // No test: the harness cannot make the stub reject without a mock (PR #122, round 1).
      return failed("tenant_fetch_failed", error);
    }
  },
};

/** The bundled starter users as a baseline, validated as a users file is. */
function starterSnapshot(nowMs: number): Snapshot {
  const loaded = parseUsersFile(STARTER_USERS_FILE, nowMs);
  if (!loaded.ok) throw new FixtureError(loaded.issues, "the bundled starter users");
  return loaded.snapshot;
}

/**
 * The Durable Object that holds the self-hosted mock: the store on the object's SQLite storage,
 * and the app around it.
 *
 * The class name `OrcidMockTenant` is frozen from 1.1.0 on (ADR 0012): a namespace's objects and
 * their storage belong to it, so a rename would need a `renamed_classes` migration in wrangler.toml,
 * or every deployer's data would be left behind.
 */
export class OrcidMockTenant {
  readonly #storage: TenantState["storage"];
  readonly #env: WorkerEnv;
  /** The app's `fetch`, built on the first request; a build that fails is not kept. */
  #handler: Promise<FetchHandler> | undefined;

  constructor(ctx: TenantState, env: WorkerEnv) {
    this.#storage = ctx.storage;
    this.#env = env;
  }

  async fetch(request: Request): Promise<Response> {
    // An object's bindings are fixed for its life, so these are the settings its app was built
    // with. A new secret or variable is a new version of the Worker, which a running object adopts
    // only when it restarts: at once with the `immediate` code update strategy, and otherwise when
    // it hibernates, or after 300 seconds by default (Cloudflare, "Durable Objects code updates").
    // Until then the Worker in front may run the new version while the object keeps the old one.
    const checked = readSettings(this.#env);
    if (!checked.ok) return checked.response;
    this.#handler ??= this.#build(checked.settings);
    const building = this.#handler;
    let handler: FetchHandler;
    try {
      handler = await building;
    } catch (error) {
      // The next request tries again.
      if (this.#handler === building) this.#handler = undefined;
      // Storage that a later release migrated: the deploy is what is wrong, and the message says
      // how to put it right.
      if (error instanceof StoreVersionError) return misconfigured(error.message);
      return failed("tenant_build_failed", error);
    }
    return handler(request);
  }

  async #build({ baseUrl, adminToken }: Settings): Promise<FetchHandler> {
    // Opening the store creates its schema, so whether the storage is empty is asked first.
    // Nothing awaits between that question, the opening, and the seed (the store runs every
    // statement synchronously, ADR 0012), so no other request to this object can find a store
    // without a baseline.
    const starter = DurableObjectStore.exists(this.#storage) ? null : starterSnapshot(Date.now());
    const store = new DurableObjectStore(this.#storage);
    if (starter !== null) {
      try {
        await store.setBaseline(starter);
      } catch (error) {
        // The schema is committed in a transaction of its own, so a seed that fails would leave
        // a store that exists but was never seeded, and every later build would skip the seed
        // and serve an empty mock. The storage held nothing before this build, so it goes back to
        // empty, and the next build seeds it again.
        // No test: the starter's seed cannot be made to fail without a mock (PR #122, round 1).
        try {
          await this.#storage.deleteAll();
        } catch (cleanup) {
          // The seed's failure is the one the request reports; this one is only logged.
          logFailure("tenant_seed_cleanup_failed", cleanup);
        }
        throw error;
      }
    }
    const mock = await createMockApp({
      store,
      config: { publicBaseUrl: baseUrl, logLevel: "info" },
      adminTokenDigest: await digestAdminToken(adminToken),
      maxRequestBodyBytes: MAX_REQUEST_BODY_BYTES,
    });
    return mock.fetch;
  }
}
