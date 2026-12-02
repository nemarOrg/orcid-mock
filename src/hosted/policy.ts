// The hosted service's policy page, `GET /policy` (Architecture Decision Records (ADRs) 0015 and
// 0024, risk R13): static text for the people whose tests use the service, with a banner that says
// it is a test service and not the Open Researcher and Contributor ID (ORCID) service, no ORCID
// logo or branding, no script, and the sign-in page's strict Content Security Policy.
// SECURITY.md, "Hosted service", holds the same items word for word (tests/hosted-policy.test.ts),
// and `POST /tenants` answers this page's address as `policy_url`.
import { escapeHtml, STRICT_PAGE_CSP } from "../html";

/** The page's path, under the hosted service's `PUBLIC_BASE_URL`. */
export const POLICY_PATH = "/policy";

/** The banner at the top of the page; the first use of ORCID on it, so it spells the name out. */
export const POLICY_BANNER =
  "This is a test service: orcid-mock, a mock of the Open Researcher and Contributor ID (ORCID) " +
  "service. It is not ORCID, and it is not affiliated with, endorsed by, or run by ORCID.";

/** The banner's style rule, which the sign-in page shares (risk R13). */
export const BANNER_STYLE =
  ".banner { border: 2px solid currentColor; padding: 0.75rem 1rem; font-weight: bold; }";

/**
 * The banner's markup, which the sign-in page opens with too, in every mode (risk R13): the same
 * wording on both pages, so neither can be taken for ORCID's.
 */
export const BANNER_HTML = `<p class="banner" role="note">${escapeHtml(POLICY_BANNER)}</p>`;

/** The policy, one item each; SECURITY.md lists the same items. The owner approves the text (Q10). */
export const POLICY_ITEMS: readonly string[] = [
  "This service is for automated tests only, such as continuous integration jobs: never for real " +
    "sign-ins, real people, or a production system.",
  "Use fictional data only. Never put personal data in a tenant, such as a real person's name, " +
    "email address, or ORCID iD, and never a password, token, or key that is used anywhere else.",
  "Anyone who has a tenant's web address can use the tenant, sign in as its users, and read what " +
    "it makes public, so a tenant's web address printed in a public log is public.",
  "The service is best effort, with no service-level objective and no support hours: it may be " +
    "slow, change, or stop at any time, and nothing in it is backed up.",
  "A tenant, and everything in it, is deleted when its lifetime ends: 24 hours after its " +
    "creation, or later if it is renewed, and never more than 7 days after it. A tenant used for " +
    "abuse is deleted at once.",
  "Only GitHub owners, accounts or organizations, on the service's list can create tenants: " +
    "nemarOrg at launch. To ask for another owner to be listed, open an issue in the repository.",
  "The operator may change the caps and who may create tenants, delete any tenant, or stop " +
    "creating or serving tenants at any time, without notice.",
  "Each tenant holds at most 200 users and 5 clients, takes request bodies of at most 256 " +
    "kibibytes, and answers at most 10,000 requests in each 24 hours from its creation. Creation " +
    "has caps for each owner and for the service as a whole, and a few places are kept for the " +
    "service's own uptime probe. A fixture that orcid-mock loads elsewhere can be refused here.",
  "Do not use a tenant to send people to other sites, to pass as ORCID or anyone else, or to " +
    "collect information about anyone.",
  "The service's own logs hold no request body, token, or network address. Cloudflare, which " +
    "hosts the service, and the administrators of its Cloudflare account can see each request's " +
    "network address and the web address it asked for, a tenant's web address included.",
  "Ask questions and report problems in the repository's issues: " +
    "https://github.com/nemarOrg/orcid-mock/issues.",
  "Report a security problem, or abuse of a tenant with its web address, privately through " +
    "GitHub's private vulnerability reporting, never in a public issue: " +
    "https://github.com/nemarOrg/orcid-mock/security/advisories/new.",
  "Creating or using a tenant means accepting this policy. It may change, and the current text " +
    "is the one the service serves at /policy.",
];

/** An `https` address in escaped text, without a sentence's closing punctuation. */
const WEB_ADDRESS = /https:\/\/[^\s<"]*[^\s<".,;:]/g;

/** An item's escaped text, each web address in it made a link. */
function itemHtml(item: string): string {
  return escapeHtml(item).replace(WEB_ADDRESS, (address) => `<a href="${address}">${address}</a>`);
}

/** The page, built from the constants above only: nothing in it comes from a request. */
export function renderPolicyPage(): string {
  const items = POLICY_ITEMS.map((item) => `    <li>${itemHtml(item)}</li>`).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>orcid-mock hosted service policy</title>
<style>
body { font: 1rem/1.5 system-ui, sans-serif; margin: 0; padding: 1rem; }
main { max-width: 40rem; margin: 0 auto; }
${BANNER_STYLE}
li { margin: 0.5rem 0; }
</style>
</head>
<body>
<main>
  ${BANNER_HTML}
  <h1>orcid-mock hosted service policy</h1>
  <ul>
${items}
  </ul>
</main>
</body>
</html>
`;
}

/** The page's headers: the sign-in page's strict Content Security Policy, and no framing. */
const POLICY_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": STRICT_PAGE_CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "max-age=3600",
} as const;

/** The answer to `GET` or `HEAD /policy`; a `HEAD` gets the headers alone. */
export function policyResponse(method: "GET" | "HEAD"): Response {
  return new Response(method === "HEAD" ? null : renderPolicyPage(), {
    status: 200,
    headers: POLICY_HEADERS,
  });
}
