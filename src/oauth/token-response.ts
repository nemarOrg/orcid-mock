// The JSON body of a successful token response. One function builds it for every grant, so an
// `id_token` is added in exactly one place.
import type { AppDeps } from "../app";
import { signIdToken } from "../oidc/id-token";
import type { StoredUser, TokenRecord } from "../store/types";
import { publicDisplayName } from "./display-name";
import { formatScopes } from "./scopes";

/**
 * Access tokens last about twenty years ("Access tokens are long lived by default and expire 20
 * years after issue",
 * https://info.orcid.org/documentation/api-tutorials/api-tutorial-get-and-authenticated-orcid-id/).
 * The legacy implementation (removed upstream) configured 631138519 seconds, and ORCID's
 * examples report one second less, 631138518:
 * https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/service/OrcidRandomValueTokenServicesImpl.java#L67
 * https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-api-web/tutorial/get_id.md#L64
 */
export const TOKEN_TTL_SECONDS = 631138519;
export const EXPIRES_IN_SECONDS = 631138518;

export type Grant = "authorization_code" | "refresh_token" | "client_credentials";

export interface TokenResponseInput {
  deps: AppDeps;
  grant: Grant;
  token: TokenRecord;
  /** The signed-in user, or null for a client-credentials token. */
  user: StoredUser | null;
  /**
   * What an ID token needs and the token record does not carry: `amr` is stored on the
   * authorization code, so only the authorization-code grant has one; `nonce` and `auth_time_ms`
   * come from the consumed code there, and from the parent token on a refresh.
   */
  amr: string | null;
  nonce: string | null;
  auth_time_ms: number | null;
}

/**
 * The reply to a signed-in grant (authorization code or refresh), keys in the order written.
 * `name` is the public display name, "" when the name is not public, and `orcid` the bare iD.
 */
export interface SignedInTokenBody {
  access_token: string;
  refresh_token: string;
  scope: string;
  name: string;
  /** Only from the authorization-code grant, when the token's scopes include `openid`. */
  id_token?: string;
  orcid: string;
  token_type: "bearer";
  expires_in: number;
}

/**
 * The reply to a client-credentials grant, keys in the order written: there is no user, so no
 * `name`, an `orcid` that is the empty string, and no `refresh_token` (ADR 0019 and 0020).
 */
export interface ClientCredentialsTokenBody {
  access_token: string;
  scope: string;
  /**
   * Always `""`: sandbox.orcid.org wrote the empty string in conformance run 46457195670 on
   * 2026-11-30, and ORCID's registry treats a blank `orcid` as a token without a user (ADR 0020).
   */
  orcid: "";
  token_type: "bearer";
  expires_in: number;
}

/**
 * The response body. Both replies carry `orcid` as a string, so `name` and `refresh_token`, which
 * only a signed-in reply has, tell the two apart.
 */
export type TokenResponseBody = SignedInTokenBody | ClientCredentialsTokenBody;

/**
 * Keys in the order of ORCID's authorization server, which ORCID's registry has proxied the token
 * endpoint to since April 2026 and whose reply the registry passes through unchanged, as a string:
 * https://github.com/ORCID/ORCID-Source/blob/0a3c899794a694441c89ac47e29cbcc40de0721b/orcid-core/src/main/java/org/orcid/core/oauth/authorizationServer/AuthorizationServerUtil.java#L341-L344
 * That server's source is not public (ADR 0004), so each order is the one observed, written out
 * as a literal (ADR 0019):
 * - Client credentials: `access_token`, `scope`, `orcid`, `token_type`, `expires_in`, with no
 *   `name` and no `refresh_token`, as sandbox.orcid.org answered in conformance run 46390274230
 *   on 2026-11-30 (https://github.com/nemarOrg/orcid-mock/actions/runs/46390274230). Its `orcid`
 *   is the empty string, as conformance run 46457195670 observed on 2026-11-30
 *   (https://github.com/nemarOrg/orcid-mock/actions/runs/46457195670, ADR 0020). ORCID's current
 *   tutorial shows the same five keys, in another order, with `"token_type":"bearer"`,
 *   `"expires_in":631138518`, `"scope":"/read-public"`, and an out-of-date `"orcid":null`
 *   (https://info.orcid.org/documentation/api-tutorials/api-tutorial-read-data-on-a-record/,
 *   read 2026-11-30), and RFC 6749 section 4.4.3 says "A refresh token SHOULD NOT be included".
 * - Authorization code: `access_token`, `refresh_token`, `scope`, `name`, `orcid`, `token_type`,
 *   `expires_in`, as a production `/authenticate` reply posted on 2026-04-27, after the upgrade,
 *   to the ORCID API Users group shows it (https://groups.google.com/g/orcid-api-users/c/0a3rR6_zVjs).
 * - orcid-mock choice: a refresh reply was not observed, so it is assumed to have the
 *   authorization-code reply's keys and order.
 * - orcid-mock choice: the place of `id_token` was not observed. It shares a hash bucket with
 *   `name` and goes right after it, before `orcid`, because ORCID's one recorded insertion order
 *   adds it after `name`: the legacy `OrcidTokenEnhancer` (removed upstream) put `orcid` and
 *   `name` into a `java.util.HashMap`
 *   (https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/OrcidTokenEnhancer.java#L32-L49),
 *   and `OpenIDConnectTokenEnhancer` ran after it
 *   (https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/resources/orcid-core-context.xml#L85-L89)
 *   and put `id_token` into that reply
 *   (https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L79).
 *   Last, after `orcid`, as the old server wrote it, is impossible in the observed order.
 * Both observed orders are how Java's `java.util.HashMap` iterates over those keys, one mechanism;
 * the mock writes the orders out instead of emulating it, so a key ORCID adds needs a new decision.
 *
 * This is the one place an `id_token` is added, when the grant is "authorization_code" and the
 * token's scopes include `openid`. The refresh path and client credentials carry none (ORCID's
 * legacy implementation, removed upstream, added it only when the scope held `openid` and did not
 * add it on refresh, ADR 0006:
 * https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L66-L71).
 * `input.deps` is here for the store and the public base URL.
 */
export async function buildTokenResponse(input: TokenResponseInput): Promise<TokenResponseBody> {
  const { token, user } = input;
  const scope = formatScopes(token.scopes);
  if (user === null) {
    // The token record holds a refresh token, which the `Store` contract requires of every token,
    // and the reply leaves it out (ADR 0019). The record's `orcid` stays null, which tells the
    // record API and the store that the token has no user; the reply writes the empty string,
    // as ORCID's sandbox does (ADR 0020).
    return {
      access_token: token.access_token,
      scope,
      orcid: "",
      token_type: "bearer",
      expires_in: EXPIRES_IN_SECONDS,
    };
  }
  const name = publicDisplayName(user);
  if (input.grant !== "authorization_code" || !token.scopes.includes("openid")) {
    return {
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      scope,
      name,
      orcid: user.orcid,
      token_type: "bearer",
      expires_in: EXPIRES_IN_SECONDS,
    };
  }
  // The authorization-code grant takes `auth_time_ms` from the consumed code, which always has
  // one; the input type allows null because the refresh and client-credentials grants share it.
  if (input.auth_time_ms === null) throw new Error("an authorization code carries a sign-in time");
  const id_token = await signIdToken({
    store: input.deps.store,
    issuer: input.deps.config.publicBaseUrl,
    clientId: token.client_id,
    user,
    accessToken: token.access_token,
    authTimeMs: input.auth_time_ms,
    amr: input.amr,
    nonce: input.nonce,
  });
  return {
    access_token: token.access_token,
    refresh_token: token.refresh_token,
    scope,
    name,
    id_token,
    orcid: user.orcid,
    token_type: "bearer",
    expires_in: EXPIRES_IN_SECONDS,
  };
}
