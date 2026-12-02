// Every redirect that GET and POST /oauth/authorize issue, driven over HTTP, for the tests of the
// hosted mode's redirect interstitial (Architecture Decision Record (ADR) 0025): in Bun
// (tests/oauth-interstitial.test.ts) and in a hosted tenant in workerd
// (tests/hosted-worker.test.ts). Each site says what ORCID's 302 carries, so a test can compare a
// `Location` header, or the interstitial's one link, with it.
import { parseForms, unescapeHtml } from "./oauth";

/** Only what these helpers read of a response, which a fetch and a Miniflare response share. */
export interface SentResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export interface SendInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  redirect: "manual";
}

/** Sends a request to the mock under test; `path` starts after its base URL (`/oauth/authorize`). */
export type Send = (path: string, init: SendInit) => Promise<SentResponse>;

/** What a site needs: a registered client with the redirect URIs, and a user who can sign in. */
export interface SiteContext {
  clientId: string;
  orcid: string;
}

/** The state every site sends; `'` is one of the characters `encodeURIComponent` leaves alone. */
export const SITE_STATE = "it's a state & more";

export interface RedirectSite {
  name: string;
  /** The redirect ORCID's 302 carries for `redirectUri`, with any code written as `CODE`. */
  expected(redirectUri: string): string;
  drive(send: Send, redirectUri: string, context: SiteContext): Promise<SentResponse>;
}

function authorize(
  send: Send,
  context: SiteContext,
  params: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<SentResponse> {
  const query = new URLSearchParams({
    client_id: context.clientId,
    response_type: "code",
    scope: "/authenticate",
    state: SITE_STATE,
    ...params,
  });
  return send(`/oauth/authorize?${query}`, { headers, redirect: "manual" });
}

/** The `name=value` of the session cookie a response set, or null. */
export function sessionCookieOf(response: SentResponse): string | null {
  return (
    /(?:^|[\s,])(orcid_mock_session=[^;,\s]+)/.exec(
      response.headers.get("set-cookie") ?? "",
    )?.[1] ?? null
  );
}

/** The consent page's form at `index` (negative from the end), submitted as a browser would. */
async function submitConsent(
  send: Send,
  redirectUri: string,
  context: SiteContext,
  index: number,
): Promise<SentResponse> {
  const page = await authorize(send, context, { redirect_uri: redirectUri });
  if (page.status !== 200) throw new Error(`the consent page answered ${page.status}`);
  const form = parseForms(await page.text()).at(index);
  if (!form?.action.endsWith("/oauth/authorize")) throw new Error("no consent form");
  const fields = [...form.fields, ...(form.buttonField ? [form.buttonField] : [])];
  return send("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    redirect: "manual",
  });
}

const withState = `state=${encodeURIComponent(SITE_STATE)}`;

/** Every redirect authorize issues: the error fragments, the codes, the denial, and `prompt=none`. */
export const REDIRECT_SITES: readonly RedirectSite[] = [
  {
    name: "unsupported_response_type",
    expected: (uri) => `${uri}#error=unsupported_response_type`,
    drive: (send, uri, context) =>
      authorize(send, context, { redirect_uri: uri, response_type: "token" }),
  },
  {
    name: "invalid_scope",
    expected: (uri) => `${uri}#error=invalid_scope`,
    drive: (send, uri, context) =>
      authorize(send, context, { redirect_uri: uri, scope: "/read-public" }),
  },
  {
    name: "invalid_request for a nonce too long to store",
    expected: (uri) => `${uri}#error=invalid_request`,
    drive: (send, uri, context) =>
      authorize(send, context, { redirect_uri: uri, nonce: "n".repeat(2001) }),
  },
  {
    name: "a code for login_as",
    expected: (uri) => `${uri}?code=CODE&${withState}`,
    drive: (send, uri, context) =>
      authorize(send, context, { redirect_uri: uri, login_as: context.orcid }),
  },
  {
    name: "login_required for prompt=none without a session",
    expected: (uri) => `${uri}#login_required`,
    drive: (send, uri, context) =>
      authorize(send, context, { redirect_uri: uri, scope: "openid", prompt: "none" }),
  },
  {
    name: "a code for prompt=none with a session",
    expected: (uri) => `${uri}?code=CODE&${withState}`,
    drive: async (send, uri, context) => {
      const signIn = await authorize(send, context, {
        redirect_uri: uri,
        scope: "openid",
        login_as: context.orcid,
      });
      const cookie = sessionCookieOf(signIn);
      if (cookie === null) throw new Error(`login_as set no session (${signIn.status})`);
      return authorize(
        send,
        context,
        { redirect_uri: uri, scope: "openid", prompt: "none" },
        { cookie },
      );
    },
  },
  {
    name: "a code for the consent page's first user",
    expected: (uri) => `${uri}?code=CODE&${withState}`,
    drive: (send, uri, context) => submitConsent(send, uri, context, 0),
  },
  {
    name: "access_denied for the consent page's Deny",
    expected: (uri) =>
      `${uri}?error=access_denied&error_description=User%20denied%20access&${withState}`,
    drive: (send, uri, context) => submitConsent(send, uri, context, -1),
  },
];

/** `address` with the six-character code of a code redirect written as `CODE`. */
export function withoutCode(address: string): string {
  return address.replace(/([?&])code=[0-9A-Za-z]{6}(?=[&#]|$)/, "$1code=CODE");
}

/** The interstitial's links, each as its address and its text, both unescaped. */
export function linksOf(html: string): Array<{ href: string; text: string }> {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((match) => ({
    href: unescapeHtml(/\bhref="([^"]*)"/.exec(match[1] ?? "")?.[1] ?? ""),
    text: unescapeHtml(match[2] ?? ""),
  }));
}

/** The Content Security Policy of the sign-in page, which the interstitial shares. */
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";

/**
 * What every interstitial answers: a 200 page with no `Location`, the sign-in page's Content
 * Security Policy, no caching, no referrer, no framing, no sniffing, no script, no form, and one
 * link. Returns the page
 * and its link, for the caller's own checks.
 */
export async function readInterstitial(
  response: SentResponse,
): Promise<{ html: string; link: { href: string; text: string } }> {
  const { html, links } = await readInterstitialPage(response);
  if (links.length !== 1) throw new Error(`not the interstitial: ${links.length} links`);
  return { html, link: links[0] as { href: string; text: string } };
}

/**
 * The checks of `readInterstitial` but the link, for a target the page shows without one (a
 * `javascript:`, `data:`, `vbscript:`, or `file:` address); returns the page and all its links.
 */
export async function readInterstitialPage(
  response: SentResponse,
): Promise<{ html: string; links: Array<{ href: string; text: string }> }> {
  const problems: string[] = [];
  const expectHeader = (name: string, value: string | null) => {
    const actual = response.headers.get(name);
    if (actual !== value) problems.push(`${name}: ${actual}`);
  };
  if (response.status !== 200) problems.push(`status ${response.status}`);
  expectHeader("location", null);
  expectHeader("content-type", "text/html; charset=utf-8");
  expectHeader("content-security-policy", PAGE_CSP);
  expectHeader("cache-control", "no-store");
  expectHeader("referrer-policy", "no-referrer");
  expectHeader("x-frame-options", "DENY");
  expectHeader("x-content-type-options", "nosniff");
  const html = await response.text();
  if (/<script|<form|<link|<img|<iframe|<meta http-equiv|\bsrc=|@import|url\(/i.test(html)) {
    problems.push("a script, a form, or an external asset");
  }
  if (problems.length > 0) throw new Error(`not the interstitial: ${problems.join("; ")}`);
  return { html, links: linksOf(html) };
}
