// HTML escaping for the few pages the mock renders. Every interpolated value goes through here.
const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes the five characters that matter in element content and in quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/**
 * The Content Security Policy of the pages the mock renders for people, the sign-in page, the
 * hosted mode's redirect interstitial (src/oauth/interstitial.ts), and the hosted service's policy
 * page: no script and no external asset, only the page's own inline style.
 * The fixed HTML error bodies of src/errors.ts are not such pages and do not send it.
 */
export const STRICT_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";
