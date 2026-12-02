// The hosted mode's redirect interstitial (Architecture Decision Record (ADR) 0025): with
// `createMockApp`'s `redirectInterstitial`, every redirect that authorize issues to a host that is
// not the caller's own machine is a page with no script and one link, whose address is the redirect
// that ORCID's 302 would carry; loopback, `.localhost`, and `.test` hosts still get the 302. Off,
// the default, every redirect is the 302. Two apps are built from one users file, one with the
// option and one without, each served with `Bun.serve` on a free port as an entry serves it, and
// every redirect site is driven over HTTP against both.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createMockApp } from "../src/bootstrap";
import type { CoreConfig } from "../src/config";
import { STARTER_USERS_FILE } from "../src/fixtures/starter";
import { escapeHtml } from "../src/html";
import { silentLogger } from "../src/log";
import { redirectsDirectly } from "../src/oauth/interstitial";
import {
  PAGE_CSP,
  REDIRECT_SITES,
  readInterstitial,
  readInterstitialPage,
  type Send,
  type SiteContext,
  sessionCookieOf,
  withoutCode,
} from "./helpers/interstitial";
import { authorizeUrl, parseForms } from "./helpers/oauth";

/** A host that is not the caller's own machine. */
const OUTSIDE = "https://example.com/cb";
/** The caller's own machine, and the `.test` names no public resolver answers. */
const DIRECT = [
  "http://localhost:8080/callback",
  "http://app.localhost/cb",
  "http://127.0.0.1:3000/cb",
  "http://[::1]/cb",
  "https://ci.test/cb",
];
/**
 * A browser goes to `evil.example` here, as the URL Standard reads `\` as `/`, though the text
 * after the `@` says localhost: the host is the one a browser reads, never a pattern's.
 */
const DISGUISED = "http://evil.example\\@localhost/cb";
/** Schemes that run script or open a local file rather than a site: shown, never linked. */
const UNLINKED = [
  "javascript://x/%0aalert(document.domain)",
  "JavaScript://x/cb",
  "data://x/cb",
  "vbscript://x/cb",
  "file://x/cb",
];
/** A native application's callback, which keeps its link. */
const NATIVE = "myapp://localhost/cb";

const CLIENT = {
  client_id: "APP-INTERSTITIAL0001",
  client_secret: "interstitial-secret",
  name: "Interstitial test client",
  redirect_uris: [OUTSIDE, ...DIRECT, DISGUISED, ...UNLINKED, NATIVE],
};

interface Served {
  baseUrl: string;
  send: Send;
  context: SiteContext;
  stop(): void;
}

async function serve(redirectInterstitial?: boolean): Promise<Served> {
  const config: CoreConfig = { publicBaseUrl: "", logLevel: "error" };
  const mock = await createMockApp({
    users: { ...STARTER_USERS_FILE, clients: [...STARTER_USERS_FILE.clients, CLIENT] },
    config,
    nowMs: Date.now(),
    log: silentLogger,
    ...(redirectInterstitial === undefined ? {} : { redirectInterstitial }),
  });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: mock.fetch });
  const baseUrl = `http://127.0.0.1:${server.port}`;
  config.publicBaseUrl = baseUrl;
  const send: Send = (path, init) => fetch(`${baseUrl}${path}`, init);
  return {
    baseUrl,
    send,
    // The context is read after each reset, in beforeEach.
    context: { clientId: CLIENT.client_id, orcid: "" },
    stop: () => server.stop(true),
  };
}

let on: Served;
let off: Served;

beforeAll(async () => {
  on = await serve(true);
  off = await serve();
});
afterAll(() => {
  on?.stop();
  off?.stop();
});
beforeEach(async () => {
  for (const served of [on, off]) {
    expect((await fetch(`${served.baseUrl}/__admin/reset`, { method: "POST" })).status).toBe(200);
    const users = (await (await fetch(`${served.baseUrl}/__admin/users`)).json()) as Array<{
      orcid: string;
      name: { given_names: string };
    }>;
    served.context.orcid = users.find((user) => user.name.given_names === "Alder")?.orcid ?? "";
  }
});

describe("with the option on, a host that is not the caller's own machine", () => {
  for (const site of REDIRECT_SITES) {
    test(`${site.name}: a page whose one link is the option-off 302's Location`, async () => {
      const page = await readInterstitial(await site.drive(on.send, OUTSIDE, on.context));
      const redirect = await site.drive(off.send, OUTSIDE, off.context);
      expect(redirect.status).toBe(302);
      const location = redirect.headers.get("location") ?? "";
      expect(withoutCode(location)).toBe(site.expected(OUTSIDE));
      expect(withoutCode(page.link.href)).toBe(withoutCode(location));
      expect(page.link.text).toBe("Continue to example.com");
      // The scheme and host alone, then the whole address in small type.
      expect(page.html).toContain('<p class="destination">https://example.com</p>');
      expect(page.html).toContain("not ORCID");
    });
  }

  test("the code in the link is a live code, exchanged once", async () => {
    const sites = REDIRECT_SITES.filter((site) => site.expected(OUTSIDE).includes("code=CODE"));
    expect(sites).toHaveLength(3);
    for (const site of sites) {
      const { link } = await readInterstitial(await site.drive(on.send, OUTSIDE, on.context));
      const code = new URL(link.href).searchParams.get("code") ?? "";
      const exchange = () =>
        fetch(`${on.baseUrl}/oauth/token`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: CLIENT.client_id,
            client_secret: CLIENT.client_secret,
            grant_type: "authorization_code",
            code,
            redirect_uri: OUTSIDE,
          }),
        });
      expect((await exchange()).status).toBe(200);
      expect((await exchange()).status).toBe(400);
    }
  });

  test("a sign-in on the page still starts the session that prompt=none reads", async () => {
    const site = REDIRECT_SITES.find((candidate) => candidate.name === "a code for login_as");
    if (!site) throw new Error("no login_as site");
    const response = await site.drive(on.send, OUTSIDE, on.context);
    const cookie = sessionCookieOf(response);
    expect(cookie).toMatch(/^orcid_mock_session=[0-9a-f-]{36}$/);
    await readInterstitial(response);
  });

  test("the page takes nothing from the request but the target", async () => {
    const site = REDIRECT_SITES.find((candidate) => candidate.name === "a code for login_as");
    if (!site) throw new Error("no login_as site");
    const { html } = await readInterstitial(await site.drive(on.send, OUTSIDE, on.context));
    for (const absent of [
      CLIENT.name,
      CLIENT.client_id,
      on.context.orcid,
      "Alder",
      "/authenticate",
    ]) {
      expect(html).not.toContain(absent);
    }
  });

  test("a target holding <, \", or ' is escaped on the page", async () => {
    const hostile = `${OUTSIDE}?q="><script>alert(1)</script>'&x=<b>`;
    const query = (base: string) =>
      authorizeUrl(base, {
        client_id: CLIENT.client_id,
        response_type: "token",
        scope: "/authenticate",
        redirect_uri: hostile,
      });
    const response = await fetch(query(on.baseUrl), { redirect: "manual" });
    const { html, link } = await readInterstitial(response);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&quot;&gt;");
    expect(html).toContain("&#39;");
    const location = (await fetch(query(off.baseUrl), { redirect: "manual" })).headers.get(
      "location",
    );
    expect(location).toBe(`${hostile}#error=unsupported_response_type`);
    expect(link.href).toBe(location ?? "");
  });

  test("the host shown is the one a browser goes to, not the text after an @", async () => {
    const site = REDIRECT_SITES[0];
    if (!site) throw new Error("no site");
    const page = await readInterstitial(await site.drive(on.send, DISGUISED, on.context));
    expect(page.link.href).toBe(`${DISGUISED}#error=unsupported_response_type`);
    expect(page.link.text).toBe("Continue to evil.example");
    expect(page.html).toContain('<p class="destination">http://evil.example</p>');
  });

  test("a javascript:, data:, vbscript:, or file: target is shown as text, with no link", async () => {
    for (const site of REDIRECT_SITES) {
      for (const uri of UNLINKED) {
        const response = await site.drive(on.send, uri, on.context);
        const { html, links } = await readInterstitialPage(response);
        expect([uri, links]).toEqual([uri, []]);
        expect(html).not.toMatch(/<a\b|\bhref=/i);
        // The address the 302 would carry is on the page, escaped, as text.
        const redirect = await site.drive(off.send, uri, off.context);
        const location = redirect.headers.get("location") ?? "";
        expect(withoutCode(location)).toBe(site.expected(uri));
        if (!location.includes("code=")) expect(html).toContain(escapeHtml(location));
      }
    }
  });

  test("another scheme, such as a native application's callback, keeps its link", async () => {
    const site = REDIRECT_SITES[0];
    if (!site) throw new Error("no site");
    const page = await readInterstitial(await site.drive(on.send, NATIVE, on.context));
    expect(page.link.href).toBe(`${NATIVE}#error=unsupported_response_type`);
    expect(page.link.text).toBe("Continue to localhost");
  });
});

describe("with the option on, the caller's own machine and .test hosts", () => {
  for (const site of REDIRECT_SITES) {
    test(`${site.name}: the option-off 302, unchanged`, async () => {
      for (const uri of DIRECT) {
        const direct = await site.drive(on.send, uri, on.context);
        const redirect = await site.drive(off.send, uri, off.context);
        expect([direct.status, redirect.status]).toEqual([302, 302]);
        expect(withoutCode(direct.headers.get("location") ?? "")).toBe(site.expected(uri));
        expect(withoutCode(redirect.headers.get("location") ?? "")).toBe(site.expected(uri));
        expect(direct.headers.get("content-security-policy")).toBeNull();
      }
    });
  }
});

describe("with the option off", () => {
  test("a host that is not the caller's own machine gets ORCID's 302, the default", async () => {
    for (const site of REDIRECT_SITES) {
      for (const uri of [OUTSIDE, DISGUISED]) {
        const response = await site.drive(off.send, uri, off.context);
        expect(response.status).toBe(302);
        expect(withoutCode(response.headers.get("location") ?? "")).toBe(site.expected(uri));
      }
    }
  });

  test("the consent page sends the interstitial's referrer policy and nosniff, in either mode", async () => {
    for (const served of [off, on]) {
      const page = await fetch(
        authorizeUrl(served.baseUrl, {
          client_id: CLIENT.client_id,
          response_type: "code",
          scope: "/authenticate",
          redirect_uri: OUTSIDE,
        }),
        { redirect: "manual" },
      );
      expect(page.status).toBe(200);
      expect({
        "content-security-policy": page.headers.get("content-security-policy"),
        "referrer-policy": page.headers.get("referrer-policy"),
        "x-content-type-options": page.headers.get("x-content-type-options"),
      }).toEqual({
        "content-security-policy": PAGE_CSP,
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
      });
      expect(parseForms(await page.text()).length).toBeGreaterThan(1);
    }
  });
});

describe("redirectInterstitial", () => {
  test("createMockApp refuses a value that is not a boolean", async () => {
    // A string from an environment variable is the likely mistake: "false" would turn it on.
    for (const bad of ["true", "false", 1]) {
      await expect(
        createMockApp({
          users: STARTER_USERS_FILE,
          config: { publicBaseUrl: "http://127.0.0.1:1", logLevel: "error" },
          nowMs: Date.now(),
          log: silentLogger,
          redirectInterstitial: bad as unknown as boolean,
        }),
      ).rejects.toThrow(new TypeError("redirectInterstitial must be true or false"));
    }
  });
});

describe("redirectsDirectly", () => {
  test("loopback, .localhost, and .test hosts over http or https", () => {
    for (const target of [
      ...DIRECT,
      "http://localhost/",
      "https://LOCALHOST:8443/cb",
      "http://a.b.localhost/cb",
      "http://127.255.0.9/cb",
      // The URL Standard reads these as 127.0.0.1 and [::1], as a browser does.
      "http://2130706433/cb",
      "http://0x7f.1/cb",
      "http://[0:0:0:0:0:0:0:1]/cb",
      "http://local%68ost/cb",
      "http://user@localhost/cb",
      "https://a.b.ci.test/cb#error=invalid_scope",
    ]) {
      expect([target, redirectsDirectly(target)]).toEqual([target, true]);
    }
  });

  test("everything else, and anything that does not parse", () => {
    for (const target of [
      OUTSIDE,
      DISGUISED,
      "http://localhost.example.com/cb",
      "http://localhost./cb",
      "http://evil-localhost/cb",
      "http://127.0.0.1.example.com/cb",
      "http://128.0.0.1/cb",
      "http://[::2]/cb",
      "http://[::ffff:127.0.0.1]/cb",
      "https://test/cb",
      "https://ci.test.example.com/cb",
      "https://citest/cb",
      // Another scheme is not a host on the caller's machine, whatever its text says.
      "myapp://localhost/cb",
      "javascript://localhost/%0aalert(1)",
      "http://[::g]/cb",
      "not a url",
    ]) {
      expect([target, redirectsDirectly(target)]).toEqual([target, false]);
    }
  });
});
