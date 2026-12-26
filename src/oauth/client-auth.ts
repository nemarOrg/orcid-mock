// Client authentication, shared by the token and revoke endpoints.
import type { Context } from "hono";
import { sameSecret } from "../admin-gate";
import type { AppEnv } from "../app";
import { tokenEndpointError } from "../errors";
import type { StoredClient } from "../store/types";
import { type Checked, fail } from "./checked";

export type ClientAuth = Checked<{ client: StoredClient }>;

/** The id and secret of a well-formed `Authorization: Basic` header, or null. */
function parseBasic(header: string): { id: string; secret: string } | null {
  const match = /^Basic\s+(\S+)\s*$/i.exec(header.trim());
  if (!match?.[1]) return null;
  let decoded: string;
  try {
    const bytes = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
    // `ignoreBOM: false` is the default; the Workers types require it to be said.
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  if (colon <= 0) return null;
  // orcid-mock choice: the id and secret are taken as written. RFC 6749 section 2.3.1 says to
  // form-urlencode them before the base64, but curl and most client libraries do not.
  return { id: decoded.slice(0, colon), secret: decoded.slice(colon + 1) };
}

/**
 * Authenticates the client of a token or revoke request.
 * ORCID's registry proxy forwards any non-blank `Authorization` header to its authorization
 * server verbatim, so the header wins over the form fields when present:
 * https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-web/src/main/java/org/orcid/frontend/web/controllers/OauthGenericCallsController.java#L55-L59
 * One that is not valid Basic credentials fails as a bad client, as a bogus Basic header was
 * observed to on sandbox.orcid.org on 2026-10-01. Otherwise `client_id` and `client_secret` come
 * from the form, and a missing one is a 401 `invalid_request` naming it: the registry's
 * `addToMapOrThrow` raises "<name> is required", which its controller answers as a 401 (observed
 * for `client_id` on 2026-10-01):
 * https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-core/src/main/java/org/orcid/core/oauth/authorizationServer/AuthorizationServerUtil.java#L307-L313
 */
export async function authenticateClient(
  c: Context<AppEnv>,
  params: URLSearchParams,
): Promise<ClientAuth> {
  const invalidClient = (): ClientAuth =>
    // Observed on sandbox.orcid.org on 2026-10-01: 401, `error_description` before `error`.
    fail(
      tokenEndpointError(c, 401, "invalid_client", "Client authentication failed", {
        descriptionFirst: true,
      }),
    );

  let clientId: string | null;
  let secret: string | null;
  const header = c.req.header("authorization");
  if (header !== undefined && header.trim() !== "") {
    const basic = parseBasic(header);
    if (!basic) return invalidClient();
    clientId = basic.id;
    secret = basic.secret;
  } else {
    clientId = params.get("client_id");
    secret = params.get("client_secret");
    if (!clientId) {
      return fail(tokenEndpointError(c, 401, "invalid_request", "client_id is required"));
    }
    if (!secret) {
      return fail(tokenEndpointError(c, 401, "invalid_request", "client_secret is required"));
    }
  }

  const client = await c.get("deps").store.getClient(clientId);
  // In constant time, as the admin token is compared: a `!==` could stop at the first character
  // that differs, and so tell a caller how much of a guess was right.
  if (!client || !(await sameSecret(secret, client.client_secret))) return invalidClient();
  return { ok: true, client };
}
