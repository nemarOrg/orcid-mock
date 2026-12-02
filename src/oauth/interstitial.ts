// The one place every redirect of /oauth/authorize goes through, and the hosted mode's page in
// front of it (Architecture Decision Record (ADR) 0025).
// Real ORCID redirects the browser straight to the client's redirect URI. The hosted mode lets
// anyone's tenant register any redirect URI, which would make its sign-in route an open redirect,
// so there, with `createMockApp`'s `redirectInterstitial`, a redirect to a host that is not the
// caller's own machine is a page that names the target and links to it instead.
// orcid-mock choice, a deliberate deviation from ORCID, only where tenants are untrusted; with the
// option off, the default for every other way of running the mock, nothing here changes a redirect.
import type { Context } from "hono";
import type { AppEnv } from "../app";
import { escapeHtml, STRICT_PAGE_CSP } from "../html";

/** An IPv4 address in 127.0.0.0/8, as the URL Standard writes a host it parsed as one. */
const LOOPBACK_IPV4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

/**
 * Whether a browser may go straight to `target`: an http or https URL whose host is the caller's
 * own machine (`localhost`, a name under `.localhost`, 127.0.0.0/8, or `[::1]`) or a name under
 * `.test`, which no public resolver answers (RFC 6761, sections 6.2 and 6.3).
 * The host is the one the URL Standard gives, which is what a browser goes to: a pattern could read
 * `http://evil.example\@localhost/` as localhost, where a browser goes to evil.example. A target
 * that does not parse, or has another scheme, is never direct.
 */
export function redirectsDirectly(target: string): boolean {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname;
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    LOOPBACK_IPV4.test(host) ||
    host === "[::1]" ||
    host.endsWith(".test")
  );
}

/**
 * Sends the browser to `target`, a redirect URI that passed the up-front checks, with what it
 * carries: ORCID's 302, or, with `redirectInterstitial` and a target that `redirectsDirectly`
 * refuses, a 200 page whose one link is exactly what the 302's `Location` would have been.
 * Anything the response already holds, such as the session cookie a sign-in set, goes with either.
 */
export function redirectToClient(c: Context<AppEnv>, target: string): Response {
  if (c.get("deps").redirectInterstitial !== true || redirectsDirectly(target)) {
    return c.redirect(target, 302);
  }
  return c.body(renderInterstitial(target), 200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    // The tenant's URL is a bearer secret (ADR 0015); the link must not hand it to the target.
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": STRICT_PAGE_CSP,
    // As the policy page sends it: the body is HTML and nothing else.
    "X-Content-Type-Options": "nosniff",
  });
}

/**
 * Schemes whose address runs script or opens a local file rather than a site. A browser follows
 * none of them from a 302, and the page shows such an address as text with no link, so that a click
 * cannot run it either; the Content Security Policy would also stop a script, but no link is safer.
 */
const UNLINKED_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:"]);

/**
 * The page: the banner, the target's scheme and host alone, the whole address in small type, and
 * one link to it, or none for a scheme of `UNLINKED_SCHEMES` or a target the URL Standard cannot
 * parse (no browser could follow its 302 either). Nothing but the target comes from the request,
 * and it is escaped everywhere. The host shown is the one a browser will go to, so a userinfo or a
 * backslash cannot disguise it.
 */
export function renderInterstitial(target: string): string {
  let destination = target;
  let host = target;
  let linked = false;
  try {
    const url = new URL(target);
    linked = !UNLINKED_SCHEMES.has(url.protocol);
    if (url.host !== "") {
      destination = `${url.protocol}//${url.host}`;
      host = url.host;
    }
  } catch {
    // Shown whole, with no link.
  }
  const action = linked
    ? `<p><a href="${escapeHtml(target)}">Continue to ${escapeHtml(host)}</a></p>`
    : "<p>orcid-mock does not link to this address, because opening it would run script or a local file instead of a site.</p>";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>orcid-mock: leaving for another site</title>
<style>
body { font: 1rem/1.5 system-ui, sans-serif; margin: 0; padding: 1rem; }
main { max-width: 40rem; margin: 0 auto; }
.banner { border: 1px solid; padding: 0.5rem 0.75rem; }
.destination { font-size: 1.5rem; font-weight: bold; overflow-wrap: anywhere; }
.address { font-size: 0.8rem; overflow-wrap: anywhere; }
</style>
</head>
<body>
<main>
  <p class="banner">orcid-mock is a test double for the Open Researcher and Contributor ID (ORCID) service, not ORCID.</p>
  <h1>You are leaving orcid-mock</h1>
  <p>The application you signed in to sends you to:</p>
  <p class="destination">${escapeHtml(destination)}</p>
  <p class="address">Full address: ${escapeHtml(target)}</p>
  <p>This hosted mock asks before it sends a browser to a site that is not on your own machine.
  Continue only if you expected to go there.</p>
  ${action}
</main>
</body>
</html>
`;
}
