// Every value a public request makes the store keep is bounded (ADR 0012). An authorization code
// stores the request's `redirect_uri` and `nonce`, and every token issued from it copies the
// `nonce`, so `/oauth/authorize` (GET and the consent POST alike) refuses either one longer than
// 2,000 characters, the width of ORCID's own `nonce` column, before anything is issued or stored:
// a `redirect_uri` as unregistered (400, never a redirect), a `nonce` with
// `redirect_uri#error=invalid_request`. A character is a code point, as in ORCID's database.
// Driven over HTTP against the real server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { decodeJwt } from "jose";
import { startTestServer, type TestServer } from "./harness";
import {
  authorizeAs,
  authorizeUrl,
  CLIENTS,
  exchangeCode,
  obtainToken,
  REDIRECT_URI,
  type StarterIds,
  userIds,
} from "./helpers/oauth";

let server: TestServer;
let ids: StarterIds;
beforeAll(async () => {
  server = await startTestServer();
}, 10_000);
beforeEach(async () => {
  await server.reset();
  ids = await userIds(server);
});
afterAll(() => server.stop());

const LIMIT = 2000;
const CLIENT = CLIENTS.public;
/** One code point outside the Basic Multilingual Plane, two UTF-16 code units. */
const EMOJI = "\u{1F600}";

/** The parameters of a valid sign-in request for Alder, with `over` applied. */
function params(over: Record<string, string>): Record<string, string> {
  return {
    client_id: CLIENT.client_id,
    response_type: "code",
    scope: "openid",
    redirect_uri: REDIRECT_URI,
    login_as: ids.alder,
    ...over,
  };
}

/** GET /oauth/authorize, with the redirect left for the test to read. */
function authorizeGet(fields: Record<string, string>): Promise<Response> {
  return fetch(authorizeUrl(server.baseUrl, fields), { redirect: "manual" });
}

/** The consent page's POST /oauth/authorize, signing in as `orcid`. */
function authorizePost(fields: Record<string, string>): Promise<Response> {
  const { login_as: orcid = "", ...rest } = fields;
  return fetch(`${server.baseUrl}/oauth/authorize`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...rest, orcid }),
  });
}

/** A refusal that went back to the client: no code, no session. */
async function expectNonceRefused(response: Response, redirectUri = REDIRECT_URI): Promise<void> {
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(`${redirectUri}#error=invalid_request`);
  expect(response.headers.get("set-cookie")).toBeNull();
  await response.arrayBuffer();
}

describe("the nonce", () => {
  test("of 2,000 characters completes the flow and is echoed in the ID token", async () => {
    const nonce = "n".repeat(LIMIT);
    const token = await obtainToken(server, { orcid: ids.alder, scope: "openid", nonce });
    expect(decodeJwt(token.id_token as string).nonce).toBe(nonce);
  });

  test("of 2,000 code points, 4,000 UTF-16 code units, completes the flow too", async () => {
    // By POST: percent-encoded, it is longer than the server accepts in a request line.
    const nonce = EMOJI.repeat(LIMIT);
    const signIn = await authorizePost(params({ nonce }));
    expect(signIn.status).toBe(302);
    const code = new URL(signIn.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const exchanged = await exchangeCode(server, { code });
    expect(exchanged.status).toBe(200);
    expect(decodeJwt(exchanged.json?.id_token as string).nonce).toBe(nonce);
  });

  test("of 2,001 characters is refused to the redirect URI with invalid_request, by GET and POST", async () => {
    const nonce = "n".repeat(LIMIT + 1);
    await expectNonceRefused(await authorizeGet(params({ nonce })));
    await expectNonceRefused(await authorizePost(params({ nonce })));
    // The consent page is not shown either: the request is refused before it.
    const { login_as: _, ...withoutLogin } = params({ nonce });
    await expectNonceRefused(await authorizeGet(withoutLogin));
    // Code points are counted: 2,001 of them are 4,002 UTF-16 code units.
    await expectNonceRefused(await authorizePost(params({ nonce: EMOJI.repeat(LIMIT + 1) })));
  });

  test("of 1,000,000 characters in a POST is refused the same way, never a 500", async () => {
    await expectNonceRefused(await authorizePost(params({ nonce: "n".repeat(1_000_000) })));
    // And the server still signs people in.
    const { code } = await authorizeAs(server, { orcid: ids.alder, scope: "openid" });
    expect(code).toBeTruthy();
  });

  test("is checked after the client, the redirect URI, and the scope", async () => {
    const nonce = "n".repeat(LIMIT + 1);
    const badScope = await authorizeGet(params({ nonce, scope: "/read-public" }));
    expect(badScope.status).toBe(302);
    expect(badScope.headers.get("location")).toBe(`${REDIRECT_URI}#error=invalid_scope`);
    const unregistered = await authorizeGet(params({ nonce, redirect_uri: "https://elsewhere/" }));
    expect(unregistered.status).toBe(400);
    expect(unregistered.headers.get("location")).toBeNull();
  });

  test("the state has no limit: it is returned, never stored", async () => {
    const state = "s".repeat(5 * LIMIT);
    const result = await authorizeAs(server, { orcid: ids.alder, scope: "openid", state });
    expect(result.state).toBe(state);
  });
});

describe("the redirect URI", () => {
  /** The registered redirect URI, lengthened by a query to exactly `length` characters. */
  function lengthened(length: number): string {
    const prefix = `${REDIRECT_URI}?pad=`;
    return prefix + "p".repeat(length - prefix.length);
  }

  test("of 2,001 characters is unregistered: 400, with no Location, by GET and POST", async () => {
    const redirectUri = lengthened(LIMIT + 1);
    expect(redirectUri).toHaveLength(LIMIT + 1);
    for (const send of [authorizeGet, authorizePost]) {
      const response = await send(params({ redirect_uri: redirectUri }));
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.json()).toEqual({
        error: "invalid_grant",
        error_description: "Redirect URI doesn't match your registered redirect URIs.",
      });
    }
  });

  test("of 2,000 characters signs in, and the code is exchanged with it", async () => {
    const redirectUri = lengthened(LIMIT);
    expect(redirectUri).toHaveLength(LIMIT);
    const { code, location } = await authorizeAs(server, {
      orcid: ids.alder,
      scope: "/authenticate",
      redirectUri,
    });
    expect(location.startsWith(`${redirectUri}&code=`)).toBe(true);
    const exchanged = await exchangeCode(server, { code, redirectUri });
    expect(exchanged.status).toBe(200);
  });
});
