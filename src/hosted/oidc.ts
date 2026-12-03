// The creation token of the hosted mode: a GitHub Actions OpenID Connect (OIDC) token, verified
// with `jose` against the issuer's published keys (Architecture Decision Record (ADR) 0015):
// the algorithm RS256 only (GitHub's discovery document lists only it); the issuer and the
// audience exact; `exp` present and in the future; `iat` present, at most 10 minutes before now and
// at most 60 seconds ahead (the lead's ruling lead-c1-3); a decimal `repository_id`; and a decimal
// `repository_owner_id`, without which a token answers 401, because creation is by owner
// allowlist (ADR 0024). `workflow_ref` is read, never required, for the probe's reserved pool.
// GitHub's OIDC reference: https://docs.github.com/en/actions/reference/security/oidc, which
// describes `repository_owner_id` as "The ID of the organization in which the `repository` is
// stored" and `workflow_ref` as "The ref path to the workflow" (read 2026-12-01).
import { errors, type JWTVerifyGetKey, jwtVerify } from "jose";

/** How old an issue time may be, and how far ahead of this clock, in seconds (ADR 0015). */
export const MAX_TOKEN_AGE_SECONDS = 10 * 60;
export const MAX_TOKEN_AHEAD_SECONDS = 60;

// An authentication scheme, one or more spaces, and the credentials (RFC 9110, section 11.4).
const AUTHORIZATION = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+) +(.+)$/;

/** The longest repository or owner id accepted, in digits: a 64-bit integer has at most 20. */
const MAX_ID_DIGITS = 20;

/**
 * The errors that say the token is wrong, not that its keys could not be had. A key the issuer
 * publishes that cannot be read (`JWKInvalid`) is the issuer's fault, not the token's, so it is
 * not here and answers 503 like any other failure to get the keys.
 */
const TOKEN_ERRORS = [
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
];

export type CreationTokenResult =
  | {
      ok: true;
      repositoryId: string;
      /** The owner's id in decimal, without leading zeros (`decimalId`). */
      ownerId: string;
      /** `workflow_ref` when the token carries one as text; null otherwise. */
      workflowRef: string | null;
    }
  /** No bearer token, or one that fails a check: the caller answers 401. */
  | { ok: false; reason: "missing_token" | "invalid_token" }
  /** The issuer's keys could not be fetched or read: the caller answers 503 and logs `error`. */
  | { ok: false; reason: "issuer_unavailable"; error: unknown };

export interface CreationTokenOptions {
  issuer: string;
  audience: string;
  /** The issuer's key set, `createRemoteJWKSet` on `{issuer}/.well-known/jwks`. */
  keys: JWTVerifyGetKey;
  nowMs: number;
}

/** The credentials of `Authorization: Bearer <token>`, or null; the scheme in any case (RFC 9110). */
export function bearerToken(authorization: string | null): string | null {
  const match = authorization === null ? null : AUTHORIZATION.exec(authorization.trim());
  if (match?.[1]?.toLowerCase() !== "bearer" || match[2] === undefined) return null;
  return match[2];
}

/** A repository id as GitHub sends it, a string of digits, or a whole number; null otherwise. */
function repositoryIdOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === "string" && /^[0-9]+$/.test(value) && value.length <= MAX_ID_DIGITS) {
    return value;
  }
  return null;
}

/**
 * A GitHub id, a string of at most 20 digits or a whole number, in decimal without leading zeros,
 * so that one id has one form wherever it is compared; null for anything else.
 */
export function decimalId(value: unknown): string | null {
  const id = repositoryIdOf(value);
  return id === null ? null : id.replace(/^0+(?=[0-9])/, "");
}

/** Checks a creation token; never throws. */
export async function verifyCreationToken(
  authorization: string | null,
  opts: CreationTokenOptions,
): Promise<CreationTokenResult> {
  const token = bearerToken(authorization);
  if (token === null) return { ok: false, reason: "missing_token" };
  try {
    const { payload } = await jwtVerify(token, opts.keys, {
      algorithms: ["RS256"],
      issuer: opts.issuer,
      audience: opts.audience,
      // `jose` checks that `exp` is after now with no tolerance; `iat` is checked below, because
      // its tolerance ahead (60 seconds) is not the one `exp` gets (none).
      requiredClaims: ["exp", "iat"],
      currentDate: new Date(opts.nowMs),
    });
    const now = Math.floor(opts.nowMs / 1000);
    const iat = payload.iat;
    if (
      typeof iat !== "number" ||
      now - iat > MAX_TOKEN_AGE_SECONDS ||
      iat - now > MAX_TOKEN_AHEAD_SECONDS
    ) {
      return { ok: false, reason: "invalid_token" };
    }
    const repositoryId = repositoryIdOf(payload.repository_id);
    // Fail closed: a token that names no owner cannot show an allowed one (ADR 0024).
    const ownerId = decimalId(payload.repository_owner_id);
    if (repositoryId === null || ownerId === null) return { ok: false, reason: "invalid_token" };
    const workflowRef = typeof payload.workflow_ref === "string" ? payload.workflow_ref : null;
    return { ok: true, repositoryId, ownerId, workflowRef };
  } catch (error) {
    if (TOKEN_ERRORS.some((kind) => error instanceof kind)) {
      return { ok: false, reason: "invalid_token" };
    }
    return { ok: false, reason: "issuer_unavailable", error };
  }
}
