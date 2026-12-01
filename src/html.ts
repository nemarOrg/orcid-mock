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
 * The Content Security Policy of every page the mock renders: no script and no external asset,
 * only the page's own inline style. The sign-in page and the hosted service's policy page send it.
 */
export const STRICT_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";
