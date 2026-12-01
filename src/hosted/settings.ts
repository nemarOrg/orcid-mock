// The hosted Worker's settings: its two secrets, its variables, and its two Durable Object
// bindings, checked on every request (Architecture Decision Records (ADRs) 0014 and 0015).
// Until both secrets, `TENANT_ID_KEY` and the operator's `ADMIN_TOKEN`, are set and valid, every
// request on every route answers `500 {"error":"misconfigured"}` naming the missing or refused
// secret, never its value, and addresses no object. Every message comes from here or from
// `ConfigError`, and none shows a secret.
import { ConfigError, parseAdminToken, parsePublicBaseUrl } from "../config";
import { isTenantIdKey } from "./ids";
import type { DirectoryStub, DurableObjectNamespaceLike, HostedTenantStub } from "./types";

/**
 * The bindings. A text binding is a string, but a `[vars]` entry written without quotes arrives as
 * a number, a boolean, or an object, so every setting is `unknown` until checked.
 */
export interface HostedEnv {
  /** Absolute http(s) URL of the hosted Worker; a variable, passed at deploy (step C5). */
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
   * Test-only settings, which production never sets and which are refused unless
   * `PUBLIC_BASE_URL` is a loopback or `.test` address: an issuer whose keys a test serves, at
   * `{issuer}/.well-known/jwks` as GitHub's are, and a shorter lifetime and renewal cap.
   */
  TEST_ONLY_OIDC_ISSUER?: unknown;
  TEST_ONLY_TENANT_TTL_SECONDS?: unknown;
  TEST_ONLY_TENANT_MAX_LIFETIME_SECONDS?: unknown;
  /** The namespace of `OrcidMockHostedTenant`, one object per tenant. */
  HOSTED_TENANT?: DurableObjectNamespaceLike<HostedTenantStub>;
  /** The namespace of `OrcidMockDirectory`, whose one object is named `directory`. */
  DIRECTORY?: DurableObjectNamespaceLike<DirectoryStub>;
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
  issuer: string;
  jwksUrl: string;
  ttlMs: number;
  maxLifetimeMs: number;
  /** Whether any test-only setting is in use. */
  testOnly: boolean;
  tenants: DurableObjectNamespaceLike<HostedTenantStub>;
  directory: DurableObjectNamespaceLike<DirectoryStub>;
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

/** A whole number of seconds from 1 to `max`, as text or a number. */
function secondsValue(name: string, raw: unknown, max: number): number | string {
  const text = typeof raw === "number" ? String(raw) : raw;
  if (typeof text === "string" && /^[1-9][0-9]*$/.test(text) && Number(text) <= max) {
    return Number(text);
  }
  return `The ${name} variable must be a whole number of seconds from 1 to ${max}.`;
}

/**
 * Whether a URL names a test host, which alone may go with test-only settings: loopback, or a name
 * under `.test`, a top-level domain reserved for testing (RFC 6761, section 6.2) that no production
 * hostname can have. A URL that does not parse names none.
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

  const testOnly = TEST_ONLY_SETTINGS.filter((name) => !isUnset(env[name]));
  if (testOnly.length > 0 && !isTestHost(baseUrl)) {
    return {
      ok: false,
      message:
        `${testOnly.join(", ")} ${testOnly.length === 1 ? "is" : "are"} set, but PUBLIC_BASE_URL ` +
        "is not a loopback or .test address; test-only settings are refused outside tests.",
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
          "TEST_ONLY_OIDC_ISSUER: must be a loopback or .test address; test-only settings are " +
            "refused outside tests",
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

  return {
    ok: true,
    settings: {
      baseUrl,
      adminToken,
      tenantIdKey,
      audience,
      creationEnabled,
      servingEnabled,
      issuer,
      jwksUrl: `${issuer}/.well-known/jwks`,
      ttlMs,
      maxLifetimeMs,
      testOnly: testOnly.length > 0,
      tenants,
      directory,
    },
  };
}
