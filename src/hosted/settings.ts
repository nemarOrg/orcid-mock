// The hosted Worker's settings: its two secrets, its variables, its three Durable Object bindings,
// and its two rate-limit bindings, checked on every request (Architecture Decision Records (ADRs)
// 0014, 0015, and 0024).
// Until both secrets, `TENANT_ID_KEY` and the operator's `ADMIN_TOKEN`, are set and valid, every
// request on every route answers `500 {"error":"misconfigured"}` naming the missing or refused
// secret, never its value, and addresses no object. Every message comes from here or from
// `ConfigError`, and none shows a secret.
import { ConfigError, parseAdminToken, parsePublicBaseUrl } from "../config";
import { isTenantIdKey } from "./ids";
import { decimalId } from "./oidc";
import {
  BUDGET_WINDOW_MS,
  CREATOR_QUOTA_WINDOW_MS,
  OWNER_DAILY_CREATIONS,
  OWNER_LIVE_TENANTS,
  POOL_DAILY_CREATIONS,
  POOL_LIVE_TENANTS,
  type RateLimiterLike,
  SHARED_DAILY_CREATIONS,
  SHARED_LIVE_TENANTS,
  TENANT_DAILY_REQUESTS,
} from "./quotas";
import type {
  CreationCaps,
  DirectoryStub,
  DurableObjectNamespaceLike,
  HostedTenantStub,
  LimiterStub,
} from "./types";

/**
 * The bindings. A text binding is a string, but a `[vars]` entry written without quotes arrives as
 * a number, a boolean, or an object, so every setting is `unknown` until checked.
 */
export interface HostedEnv {
  /**
   * The https URL of the hosted Worker, a variable passed at deploy (step C5); http is allowed only
   * on a test host: localhost, 127.0.0.1, [::1], or a name under `.test`.
   */
  PUBLIC_BASE_URL?: unknown;
  /** The operator token (ADR 0015), at least 32 visible ASCII characters; a secret. */
  ADMIN_TOKEN?: unknown;
  /** 32 random bytes as 64 hexadecimal characters (ADR 0015); a secret. */
  TENANT_ID_KEY?: unknown;
  /** The audience a creation token must name: the Worker's own name (wrangler.hosted.toml). */
  OIDC_AUDIENCE?: unknown;
  /** Kill switches, `true` when unset (ADR 0015). */
  CREATION_ENABLED?: unknown;
  SERVING_ENABLED?: unknown;
  /**
   * The GitHub owners, organizations or users, allowed to create: decimal ids separated by
   * commas, passed at deploy from the environment's `HOSTED_ALLOWED_OWNER_IDS`; empty or unset
   * allows no one (ADR 0024).
   */
  ALLOWED_OWNER_IDS?: unknown;
  /**
   * The repository id of the probe, passed at deploy from `github.repository_id`, whose probe
   * workflow on `main` alone creates in the reserved pool; unset, nothing does (ADR 0024).
   */
  PROBE_REPOSITORY_ID?: unknown;
  /**
   * Test-only settings, which production never sets and which are refused unless
   * `PUBLIC_BASE_URL` is a test host (localhost, 127.0.0.1, [::1], or a name under `.test`): an
   * issuer whose keys a test serves, at `{issuer}/.well-known/jwks` as GitHub's are, and a shorter
   * lifetime and renewal cap.
   */
  TEST_ONLY_OIDC_ISSUER?: unknown;
  TEST_ONLY_TENANT_TTL_SECONDS?: unknown;
  TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS?: unknown;
  /**
   * Test-only settings that lower ADR 0015's and ADR 0024's caps and budget, never raise them:
   * the creations a UTC day and the live tenants outside the probe's pool, and those of one owner;
   * a tenant's requests per budget window, that window's length, and the length of the creator's
   * quota window.
   */
  TEST_ONLY_DAILY_CREATIONS?: unknown;
  TEST_ONLY_LIVE_TENANTS?: unknown;
  TEST_ONLY_OWNER_DAILY_CREATIONS?: unknown;
  TEST_ONLY_OWNER_LIVE_TENANTS?: unknown;
  TEST_ONLY_TENANT_DAILY_REQUESTS?: unknown;
  TEST_ONLY_BUDGET_WINDOW_SECONDS?: unknown;
  TEST_ONLY_CREATOR_WINDOW_SECONDS?: unknown;
  /**
   * Test-only fault (step C14): `tombstone` makes a tenant's self-deletion fail to write its
   * tombstone; `registry` makes the tenant's own calls that remove its registry row fail, the
   * self-deletion's and the alarm's, so a test can follow each failure.
   */
  TEST_ONLY_FAIL_SELF_DELETE?: unknown;
  /** The namespace of `OrcidMockHostedTenant`, one object per tenant. */
  HOSTED_TENANT?: DurableObjectNamespaceLike<HostedTenantStub>;
  /** The namespace of `OrcidMockDirectory`, whose one object is named `directory`. */
  DIRECTORY?: DurableObjectNamespaceLike<DirectoryStub>;
  /** The namespace of `OrcidMockLimiter`, one object per creator pseudonym (step C3). */
  LIMITER?: DurableObjectNamespaceLike<LimiterStub>;
  /** The burst guards, rate-limit bindings: 60 creations a minute per location (ADR 0015). */
  CREATION_BURST?: unknown;
  /** 1,200 requests per 60 seconds per tenant and location (ADR 0015). */
  TENANT_BURST?: unknown;
}

/** GitHub Actions' OpenID Connect issuer; its keys are at `{issuer}/.well-known/jwks` (ADR 0015). */
export const GITHUB_ACTIONS_ISSUER = "https://token.actions.githubusercontent.com";

/** A tenant lives 24 hours, and a renewal never moves its expiry past 7 days from creation. */
export const TENANT_TTL_MS = 24 * 60 * 60 * 1000;
export const TENANT_MAX_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const TEST_ONLY_SETTINGS = [
  "TEST_ONLY_OIDC_ISSUER",
  "TEST_ONLY_TENANT_TTL_SECONDS",
  "TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS",
  "TEST_ONLY_DAILY_CREATIONS",
  "TEST_ONLY_LIVE_TENANTS",
  "TEST_ONLY_OWNER_DAILY_CREATIONS",
  "TEST_ONLY_OWNER_LIVE_TENANTS",
  "TEST_ONLY_TENANT_DAILY_REQUESTS",
  "TEST_ONLY_BUDGET_WINDOW_SECONDS",
  "TEST_ONLY_CREATOR_WINDOW_SECONDS",
  "TEST_ONLY_FAIL_SELF_DELETE",
] as const;

export interface HostedSettings {
  /** `PUBLIC_BASE_URL`, validated, without trailing slashes. */
  baseUrl: string;
  /** The operator token; never echoed. */
  adminToken: string;
  /** `TENANT_ID_KEY`; never echoed. */
  tenantIdKey: string;
  audience: string;
  creationEnabled: boolean;
  servingEnabled: boolean;
  /** The owner ids allowed to create, in decimal without leading zeros; empty allows no one. */
  allowedOwnerIds: ReadonlySet<string>;
  /** The probe's repository id, in decimal without leading zeros; null when none is set. */
  probeRepositoryId: string | null;
  issuer: string;
  jwksUrl: string;
  ttlMs: number;
  maxLifetimeMs: number;
  /** The creation caps: for everyone, per owner, and the probe's pool (ADRs 0015 and 0024). */
  caps: CreationCaps;
  /** A tenant's requests per budget window, and the window (ADR 0015). */
  requestBudget: number;
  budgetWindowMs: number;
  /** The window of the creator's hourly quota: an hour (ADR 0015). */
  creatorWindowMs: number;
  /** Whether any test-only setting is in use. */
  testOnly: boolean;
  tenants: DurableObjectNamespaceLike<HostedTenantStub>;
  directory: DurableObjectNamespaceLike<DirectoryStub>;
  limiter: DurableObjectNamespaceLike<LimiterStub>;
  creationBurst: RateLimiterLike;
  tenantBurst: RateLimiterLike;
}

export type SettingsResult =
  | { ok: true; settings: HostedSettings }
  | { ok: false; message: string };

/** What a binding that is set but not text holds, for a message that never shows its value. */
function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
}

const isUnset = (value: unknown) => value === undefined || value === "";

/** Why `TENANT_ID_KEY` is refused, or null when it is valid. */
function tenantIdKeyProblem(raw: unknown): string | null {
  if (isUnset(raw)) {
    return (
      "The TENANT_ID_KEY secret is not set. The hosted Worker derives its tenant ids and " +
      "creator pseudonyms from it: set 32 random bytes as 64 hexadecimal characters with " +
      "`openssl rand -hex 32 | bun x wrangler@4 secret put TENANT_ID_KEY --config wrangler.hosted.toml`."
    );
  }
  if (typeof raw !== "string") {
    return (
      `The TENANT_ID_KEY binding is ${kindOf(raw)}, not text (the value is not shown). ` +
      "Set it as a secret, never under [vars]."
    );
  }
  if (!isTenantIdKey(raw)) {
    return (
      "The TENANT_ID_KEY secret must be 64 hexadecimal characters, 32 bytes (the value is not " +
      "shown)."
    );
  }
  return null;
}

/** Why the operator's `ADMIN_TOKEN` is refused, or null when it is valid. */
function adminTokenProblem(raw: unknown): string | null {
  if (isUnset(raw)) {
    return (
      "The ADMIN_TOKEN secret is not set. It is the hosted Worker's operator token: set a secret " +
      "of at least 32 visible ASCII characters with " +
      "`bun x wrangler@4 secret put ADMIN_TOKEN --config wrangler.hosted.toml`."
    );
  }
  if (typeof raw !== "string") {
    return (
      `The ADMIN_TOKEN binding is ${kindOf(raw)}, not text, so it is not used as a token (the ` +
      "value is not shown). Set it as a secret, never under [vars]."
    );
  }
  try {
    parseAdminToken(raw);
    return null;
  } catch (error) {
    // "ADMIN_TOKEN: must be at least 32 characters (the value is not shown)", and the like.
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
}

/** A kill switch: `true` when unset, and otherwise `true` or `false`, as text or a boolean. */
function switchValue(name: string, raw: unknown): boolean | string {
  if (isUnset(raw) || raw === true || raw === "true") return true;
  if (raw === false || raw === "false") return false;
  return `The ${name} variable must be true or false; it is refused, so nothing is served.`;
}

/** A whole number of seconds (or of `unit`) from 1 to `max`, as text or a number. */
function secondsValue(name: string, raw: unknown, max: number, unit = "seconds"): number | string {
  const text = typeof raw === "number" ? String(raw) : raw;
  if (typeof text === "string" && /^[1-9][0-9]*$/.test(text) && Number(text) <= max) {
    return Number(text);
  }
  return `The ${name} variable must be a whole number of ${unit} from 1 to ${max}.`;
}

/** A test-only setting that may only lower a shipped value, or the shipped value when unset. */
function lowered(name: string, raw: unknown, shipped: number, unit: string): number | string {
  return isUnset(raw) ? shipped : secondsValue(name, raw, shipped, unit);
}

/**
 * `ALLOWED_OWNER_IDS` as a set of decimal ids, or the message that refuses it, which never shows
 * the value: unset or blank is the empty set, which allows no one (ADR 0024).
 */
function allowedOwnersValue(raw: unknown): ReadonlySet<string> | string {
  const refused =
    "The ALLOWED_OWNER_IDS variable must be GitHub owner ids, each in decimal digits, separated " +
    "by commas; it is refused, so nothing is served (the value is not shown).";
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return new Set();
  if (typeof raw === "number") {
    const id = decimalId(raw);
    return id === null ? refused : new Set([id]);
  }
  if (typeof raw !== "string") return refused;
  const ids = new Set<string>();
  for (const entry of raw.split(",")) {
    const id = decimalId(entry.trim());
    if (id === null) return refused;
    ids.add(id);
  }
  return ids;
}

/** `PROBE_REPOSITORY_ID` in decimal, null when unset, or the message that refuses it. */
function probeRepositoryValue(
  raw: unknown,
): { ok: true; id: string | null } | { ok: false; message: string } {
  if (isUnset(raw)) return { ok: true, id: null };
  const id = decimalId(raw);
  if (id !== null) return { ok: true, id };
  return {
    ok: false,
    message:
      "The PROBE_REPOSITORY_ID variable must be a repository id in decimal digits; it is " +
      "refused, so nothing is served (the value is not shown).",
  };
}

function isRateLimiter(value: unknown): value is RateLimiterLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { limit?: unknown }).limit === "function"
  );
}

/**
 * Whether a URL names a test host, which alone may go with test-only settings: exactly localhost,
 * 127.0.0.1, or [::1], or a name under `.test`, a top-level domain reserved for testing (RFC 6761,
 * section 6.2) that no production hostname can have. A URL that does not parse names none.
 */
export function isTestHost(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return false;
  }
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname.endsWith(".test")
  );
}

/** The step of a tenant's self-deletion that a test makes fail (step C14). */
export type SelfDeleteFault = "tombstone" | "registry";

const SELF_DELETE_FAULTS: readonly string[] = ["tombstone", "registry"];

/**
 * The test-only fault a tenant's object should inject, or null (step C14): only when
 * `TEST_ONLY_FAIL_SELF_DELETE` names a step and `PUBLIC_BASE_URL` names a test host, which the
 * object checks itself, since it does not read the rest of the settings.
 */
export function selfDeleteFault(env: HostedEnv): SelfDeleteFault | null {
  const value = env.TEST_ONLY_FAIL_SELF_DELETE;
  if (typeof value !== "string" || !SELF_DELETE_FAULTS.includes(value)) return null;
  if (typeof env.PUBLIC_BASE_URL !== "string" || !isTestHost(env.PUBLIC_BASE_URL)) return null;
  return value as SelfDeleteFault;
}

function isNamespace(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { idFromName?: unknown }).idFromName === "function" &&
    typeof (value as { idFromString?: unknown }).idFromString === "function" &&
    typeof (value as { get?: unknown }).get === "function"
  );
}

/**
 * The settings, validated, or the message that names what is missing or refused. The two secrets
 * come first, and both are named when both are wrong, so that nothing else is checked, and no
 * object addressed, until both are right.
 */
export function readHostedSettings(env: HostedEnv): SettingsResult {
  const secretProblems = [
    tenantIdKeyProblem(env.TENANT_ID_KEY),
    adminTokenProblem(env.ADMIN_TOKEN),
  ].filter((problem): problem is string => problem !== null);
  if (secretProblems.length > 0) return { ok: false, message: secretProblems.join(" ") };
  const tenantIdKey = env.TENANT_ID_KEY as string;
  const adminToken = env.ADMIN_TOKEN as string;

  const rawBaseUrl = env.PUBLIC_BASE_URL;
  if (isUnset(rawBaseUrl)) {
    return {
      ok: false,
      message:
        "The PUBLIC_BASE_URL variable is not set. Set it to the https URL of the hosted service's " +
        "hostname at deploy (`--var PUBLIC_BASE_URL:https://...`); every tenant's URL derives from it.",
    };
  }
  if (typeof rawBaseUrl !== "string") {
    return {
      ok: false,
      message: `The PUBLIC_BASE_URL binding is ${kindOf(rawBaseUrl)}, not text.`,
    };
  }
  let baseUrl: string;
  try {
    baseUrl = parsePublicBaseUrl(rawBaseUrl);
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, message: error.message };
    throw error;
  }
  // Outside a test host, the hosted service serves only https: every absolute address it answers
  // derives from this value (ADR 0013), and the deploy workflow always passes https.
  // Only a test host may keep http, and isTestHost accepts exactly localhost, 127.0.0.1, [::1],
  // and a name under .test.
  if (baseUrl.startsWith("http:") && !isTestHost(baseUrl)) {
    return {
      ok: false,
      message:
        "PUBLIC_BASE_URL: the hosted service needs https unless its host is localhost, " +
        `127.0.0.1, [::1], or a name under .test, got ${JSON.stringify(rawBaseUrl)}`,
    };
  }

  const audience = env.OIDC_AUDIENCE;
  if (typeof audience !== "string" || audience === "") {
    return {
      ok: false,
      message:
        "The OIDC_AUDIENCE variable is not set as text. wrangler.hosted.toml sets it to the " +
        "Worker's own name, the audience a creation token must name.",
    };
  }

  const creationEnabled = switchValue("CREATION_ENABLED", env.CREATION_ENABLED);
  if (typeof creationEnabled === "string") return { ok: false, message: creationEnabled };
  const servingEnabled = switchValue("SERVING_ENABLED", env.SERVING_ENABLED);
  if (typeof servingEnabled === "string") return { ok: false, message: servingEnabled };
  const allowedOwnerIds = allowedOwnersValue(env.ALLOWED_OWNER_IDS);
  if (typeof allowedOwnerIds === "string") return { ok: false, message: allowedOwnerIds };
  const probe = probeRepositoryValue(env.PROBE_REPOSITORY_ID);
  if (!probe.ok) return probe;

  const testOnly = TEST_ONLY_SETTINGS.filter((name) => !isUnset(env[name]));
  if (testOnly.length > 0 && !isTestHost(baseUrl)) {
    return {
      ok: false,
      message:
        `${testOnly.join(", ")} ${testOnly.length === 1 ? "is" : "are"} set, but PUBLIC_BASE_URL ` +
        "is not localhost, 127.0.0.1, [::1], or a name under .test; " +
        "test-only settings are refused outside tests.",
    };
  }
  let issuer = GITHUB_ACTIONS_ISSUER;
  if (!isUnset(env.TEST_ONLY_OIDC_ISSUER)) {
    const raw = env.TEST_ONLY_OIDC_ISSUER;
    try {
      if (typeof raw !== "string") throw new ConfigError("TEST_ONLY_OIDC_ISSUER: not text");
      issuer = parsePublicBaseUrl(raw, "TEST_ONLY_OIDC_ISSUER");
      // A test issuer lives on the test's own machine; anywhere else, anyone who ran it could
      // create tenants.
      if (!isTestHost(issuer)) {
        throw new ConfigError(
          "TEST_ONLY_OIDC_ISSUER: must be localhost, 127.0.0.1, [::1], or a name under .test; " +
            "test-only settings are refused outside tests",
        );
      }
    } catch (error) {
      if (error instanceof ConfigError) return { ok: false, message: error.message };
      throw error;
    }
  }
  let ttlMs = TENANT_TTL_MS;
  if (!isUnset(env.TEST_ONLY_TENANT_TTL_SECONDS)) {
    const seconds = secondsValue(
      "TEST_ONLY_TENANT_TTL_SECONDS",
      env.TEST_ONLY_TENANT_TTL_SECONDS,
      TENANT_TTL_MS / 1000,
    );
    if (typeof seconds === "string") return { ok: false, message: seconds };
    ttlMs = seconds * 1000;
  }
  let maxLifetimeMs = TENANT_MAX_LIFETIME_MS;
  if (!isUnset(env.TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS)) {
    const seconds = secondsValue(
      "TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS",
      env.TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS,
      TENANT_MAX_LIFETIME_MS / 1000,
    );
    if (typeof seconds === "string") return { ok: false, message: seconds };
    maxLifetimeMs = seconds * 1000;
  }
  if (maxLifetimeMs < ttlMs) {
    return {
      ok: false,
      message: "A tenant's maximum lifetime cannot be shorter than its time-to-live.",
    };
  }

  const daily = lowered(
    "TEST_ONLY_DAILY_CREATIONS",
    env.TEST_ONLY_DAILY_CREATIONS,
    SHARED_DAILY_CREATIONS,
    "creations",
  );
  if (typeof daily === "string") return { ok: false, message: daily };
  const live = lowered(
    "TEST_ONLY_LIVE_TENANTS",
    env.TEST_ONLY_LIVE_TENANTS,
    SHARED_LIVE_TENANTS,
    "tenants",
  );
  if (typeof live === "string") return { ok: false, message: live };
  const ownerDaily = lowered(
    "TEST_ONLY_OWNER_DAILY_CREATIONS",
    env.TEST_ONLY_OWNER_DAILY_CREATIONS,
    OWNER_DAILY_CREATIONS,
    "creations",
  );
  if (typeof ownerDaily === "string") return { ok: false, message: ownerDaily };
  const ownerLive = lowered(
    "TEST_ONLY_OWNER_LIVE_TENANTS",
    env.TEST_ONLY_OWNER_LIVE_TENANTS,
    OWNER_LIVE_TENANTS,
    "tenants",
  );
  if (typeof ownerLive === "string") return { ok: false, message: ownerLive };
  const requestBudget = lowered(
    "TEST_ONLY_TENANT_DAILY_REQUESTS",
    env.TEST_ONLY_TENANT_DAILY_REQUESTS,
    TENANT_DAILY_REQUESTS,
    "requests",
  );
  if (typeof requestBudget === "string") return { ok: false, message: requestBudget };
  const budgetWindowSeconds = lowered(
    "TEST_ONLY_BUDGET_WINDOW_SECONDS",
    env.TEST_ONLY_BUDGET_WINDOW_SECONDS,
    BUDGET_WINDOW_MS / 1000,
    "seconds",
  );
  if (typeof budgetWindowSeconds === "string") return { ok: false, message: budgetWindowSeconds };
  const creatorWindowSeconds = lowered(
    "TEST_ONLY_CREATOR_WINDOW_SECONDS",
    env.TEST_ONLY_CREATOR_WINDOW_SECONDS,
    CREATOR_QUOTA_WINDOW_MS / 1000,
    "seconds",
  );
  if (typeof creatorWindowSeconds === "string") {
    return { ok: false, message: creatorWindowSeconds };
  }
  const fault = env.TEST_ONLY_FAIL_SELF_DELETE;
  if (!isUnset(fault) && !(typeof fault === "string" && SELF_DELETE_FAULTS.includes(fault))) {
    return {
      ok: false,
      message:
        "The TEST_ONLY_FAIL_SELF_DELETE variable must be tombstone or registry when it is set.",
    };
  }

  const tenants = env.HOSTED_TENANT;
  if (!isNamespace(tenants) || tenants === undefined) {
    return {
      ok: false,
      message:
        "The HOSTED_TENANT Durable Object binding is not set. Deploy with wrangler.hosted.toml, " +
        "which binds it to the class OrcidMockHostedTenant.",
    };
  }
  const directory = env.DIRECTORY;
  if (!isNamespace(directory) || directory === undefined) {
    return {
      ok: false,
      message:
        "The DIRECTORY Durable Object binding is not set. Deploy with wrangler.hosted.toml, which " +
        "binds it to the class OrcidMockDirectory.",
    };
  }
  const limiter = env.LIMITER;
  if (!isNamespace(limiter) || limiter === undefined) {
    return {
      ok: false,
      message:
        "The LIMITER Durable Object binding is not set. Deploy with wrangler.hosted.toml, which " +
        "binds it to the class OrcidMockLimiter.",
    };
  }
  for (const name of ["CREATION_BURST", "TENANT_BURST"] as const) {
    if (!isRateLimiter(env[name])) {
      return {
        ok: false,
        message:
          `The ${name} rate-limit binding is not set. Deploy with wrangler.hosted.toml, which ` +
          "declares it under [[ratelimits]].",
      };
    }
  }

  return {
    ok: true,
    settings: {
      baseUrl,
      adminToken,
      tenantIdKey,
      audience,
      creationEnabled,
      servingEnabled,
      allowedOwnerIds,
      probeRepositoryId: probe.id,
      issuer,
      jwksUrl: `${issuer}/.well-known/jwks`,
      ttlMs,
      maxLifetimeMs,
      caps: {
        daily,
        live,
        ownerDaily,
        ownerLive,
        poolDaily: POOL_DAILY_CREATIONS,
        poolLive: POOL_LIVE_TENANTS,
      },
      requestBudget,
      budgetWindowMs: budgetWindowSeconds * 1000,
      creatorWindowMs: creatorWindowSeconds * 1000,
      testOnly: testOnly.length > 0,
      tenants,
      directory,
      limiter,
      creationBurst: env.CREATION_BURST as RateLimiterLike,
      tenantBurst: env.TENANT_BURST as RateLimiterLike,
    },
  };
}
