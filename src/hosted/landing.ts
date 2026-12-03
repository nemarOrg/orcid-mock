// The hosted service's landing page, `GET /` (Architecture Decision Record (ADR) 0028, risk R13):
// static text that says what the service is, shows how a GitHub Actions job creates a tenant, says
// how to ask for an owner to be listed, and links to the policy, the README, and the repository.
// It opens with the shared banner, has no ORCID logo or branding, no script, form, image, or
// external resource, and the policy page's headers. It is built from the constants below and the
// validated `PUBLIC_BASE_URL` alone: nothing in it comes from a request or its `Host` header.
import { BANNER_HTML, BANNER_STYLE } from "../banner";
import { escapeHtml } from "../html";
import { POLICY_PATH, STATIC_PAGE_HEADERS } from "./policy";

/** The page's path, under the hosted service's `PUBLIC_BASE_URL`. */
export const LANDING_PATH = "/";

/** The repository. */
export const REPOSITORY_URL = "https://github.com/nemarOrg/orcid-mock";
/** Where an owner asks to be listed (ADR 0024). */
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;
/** The README's "Hosted service" section. */
export const README_HOSTED_URL = `${REPOSITORY_URL}#hosted-service`;

/**
 * The snippet's lines after its first, which the README's first `bash` block under "Hosted
 * service" holds word for word (tests/hosted-landing.test.ts).
 */
const SNIPPET_BODY = [
  'oidc="$(curl -sS -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \\',
  '  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=orcid-mock-hosted" | jq -er .value)"',
  'tenant="$(curl -sS --fail -X POST -H "Authorization: Bearer $oidc" "$HOSTED/tenants")"',
  '# {"base_url":"https://.../t/<id>","admin_token":"...","expires_at":"...","policy_url":"https://.../policy"}',
  'URL="$(jq -er .base_url <<< "$tenant")" ADMIN_TOKEN="$(jq -er .admin_token <<< "$tenant")"',
  'echo "::add-mask::$ADMIN_TOKEN"',
];

/** The shell lines that create a tenant from a GitHub Actions job, against the service at `baseUrl`. */
export function tenantSnippet(baseUrl: string): string {
  return [`HOSTED=${baseUrl}`, ...SNIPPET_BODY].join("\n");
}

/** A link whose text is its address. */
function link(address: string): string {
  const escaped = escapeHtml(address);
  return `<a href="${escaped}">${escaped}</a>`;
}

/** The page, built from the constants above and `baseUrl`, the validated `PUBLIC_BASE_URL`. */
export function renderLandingPage(baseUrl: string): string {
  const policyUrl = `${baseUrl}${POLICY_PATH}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>orcid-mock hosted service</title>
<style>
body { font: 1rem/1.5 system-ui, sans-serif; margin: 0; padding: 1rem; }
main { max-width: 40rem; margin: 0 auto; }
${BANNER_STYLE}
pre { overflow-x: auto; padding: 0.75rem; border: 1px solid currentColor; }
li { margin: 0.5rem 0; }
</style>
</head>
<body>
<main>
  ${BANNER_HTML}
  <h1>orcid-mock hosted service</h1>
  <p>This is a hosted orcid-mock for automated tests, such as continuous integration jobs.
  A GitHub Actions job creates a tenant of its own, a mock with its own users, clients, tokens, and issuer, which lives 24 hours.
  Nothing here is for real sign-ins or real people.</p>
  <h2>Create a tenant</h2>
  <p>A job with <code>permissions: id-token: write</code> creates a tenant with its GitHub Actions OpenID Connect (OIDC) token for the audience <code>orcid-mock-hosted</code>:</p>
  <pre><code>${escapeHtml(tenantSnippet(baseUrl))}</code></pre>
  <h2>Who may create tenants</h2>
  <p>Only the GitHub owners, accounts or organizations, on the service's list create tenants.
  To ask for an owner to be listed, open an issue at ${link(ISSUES_URL)}.</p>
  <h2>More</h2>
  <ul>
    <li>The policy: ${link(policyUrl)}. Creating or using a tenant means accepting it.</li>
    <li>How to use a tenant: ${link(README_HOSTED_URL)}.</li>
    <li>The repository, for questions and problems: ${link(REPOSITORY_URL)}.</li>
  </ul>
</main>
</body>
</html>
`;
}

/** The answer to `GET` or `HEAD /`; a `HEAD` gets the headers alone, the policy page's. */
export function landingResponse(method: "GET" | "HEAD", baseUrl: string): Response {
  return new Response(method === "HEAD" ? null : renderLandingPage(baseUrl), {
    status: 200,
    headers: STATIC_PAGE_HEADERS,
  });
}
