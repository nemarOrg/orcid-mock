// The session cookie's `Path` is the pathname of PUBLIC_BASE_URL without its trailing slash, or `/`
// when that pathname is `/` (ADR 0013). The server still routes at the root (a proxy strips the
// prefix), so these servers are reached at the root while their public URL names a prefix.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sessionCookiePath } from "../src/oauth/session";
import { startTestServer, type TestServer } from "./harness";
import { authorizeAs } from "./helpers/oauth";

/** The `Set-Cookie` line of a sign-in on a server whose public URL is `publicBaseUrl`. */
async function signInCookie(publicBaseUrl?: string): Promise<string> {
  const server = await startTestServer(publicBaseUrl === undefined ? {} : { publicBaseUrl });
  try {
    const users = await server.admin<Array<{ orcid: string }>>("GET", "/users");
    const orcid = users.body[0]?.orcid ?? "";
    const { response } = await authorizeAs(server, { orcid, scope: "/authenticate" });
    const lines = response.headers.getSetCookie();
    expect(lines).toHaveLength(1);
    return lines[0] ?? "";
  } finally {
    await server.stop();
  }
}

let prefixed: TestServer;
beforeAll(async () => {
  prefixed = await startTestServer({ publicBaseUrl: "https://orcid.example.test/prefix/" });
}, 10_000);
afterAll(() => prefixed.stop());

describe("the session cookie's Path", () => {
  test("is the prefix of PUBLIC_BASE_URL, without its trailing slash", async () => {
    expect(await signInCookie("https://orcid.example.test/prefix/")).toMatch(
      /^orcid_mock_session=[0-9a-f-]{36}; Path=\/prefix; HttpOnly; Secure; SameSite=Lax$/,
    );
    expect(await signInCookie("http://orcid.example.test/a/b")).toMatch(
      /^orcid_mock_session=[0-9a-f-]{36}; Path=\/a\/b; HttpOnly; SameSite=Lax$/,
    );
  });

  test("is / without a prefix", async () => {
    expect(await signInCookie()).toMatch(
      /^orcid_mock_session=[0-9a-f-]{36}; Path=\/; HttpOnly; SameSite=Lax$/,
    );
    expect(await signInCookie("https://orcid.example.test/")).toMatch(
      /^orcid_mock_session=[0-9a-f-]{36}; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  test("a base path holding ; cannot add an attribute: the Path is / and there is no Domain", async () => {
    for (const base of [
      "https://orcid.example.test/a;Domain=evil.test",
      "https://orcid.example.test/a;Domain=evil.test/",
      "http://orcid.example.test/x/;Path=/other",
    ]) {
      const line = await signInCookie(base);
      expect([base, line]).toEqual([
        base,
        expect.stringMatching(
          /^orcid_mock_session=[0-9a-f-]{36}; Path=\/; HttpOnly; (Secure; )?SameSite=Lax$/,
        ),
      ]);
      expect(line.toLowerCase()).not.toContain("domain");
    }
  });

  test("a session under a prefix still signs in silently with prompt=none and openid", async () => {
    const users = await prefixed.admin<Array<{ orcid: string }>>("GET", "/users");
    const orcid = users.body[0]?.orcid ?? "";
    const first = await authorizeAs(prefixed, { orcid, scope: "/authenticate" });
    expect(first.cookie).not.toBeNull();
    const response = await fetch(
      `${prefixed.baseUrl}/oauth/authorize?${new URLSearchParams({
        client_id: "APP-ORCIDMOCK000001",
        response_type: "code",
        scope: "openid",
        redirect_uri: "http://localhost:3000/callback",
        prompt: "none",
      })}`,
      { redirect: "manual", headers: { cookie: first.cookie ?? "" } },
    );
    expect(response.status).toBe(302);
    expect(new URL(response.headers.get("location") ?? "").searchParams.get("code")).not.toBeNull();
  });

  test("sessionCookiePath on real base URLs", () => {
    expect(sessionCookiePath("http://127.0.0.1:9700")).toBe("/");
    expect(sessionCookiePath("https://example.test/")).toBe("/");
    expect(sessionCookiePath("https://example.test/orcid")).toBe("/orcid");
    expect(sessionCookiePath("https://example.test/orcid/")).toBe("/orcid");
    expect(sessionCookiePath("https://example.test/base/t/abc")).toBe("/base/t/abc");
    expect(sessionCookiePath("https://example.test/a;b")).toBe("/");
    // An encoded semicolon is not a separator, so it may stay.
    expect(sessionCookiePath("https://example.test/a%3Bb")).toBe("/a%3Bb");
  });
});
