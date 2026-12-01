# Security policy

## Reporting a vulnerability

Report a vulnerability privately through GitHub's private vulnerability reporting:
open [the repository's Security tab](https://github.com/nemarOrg/orcid-mock/security) and choose "Report a vulnerability",
or go straight to [the report form](https://github.com/nemarOrg/orcid-mock/security/advisories/new).
Please do not open a public issue or pull request for a vulnerability.

Say which version or image tag you ran, what you did, what you expected, and what happened.
Security fixes go to the latest minor release of the latest major version.

## Threat model

orcid-mock is a test tool: by default its admin API has no authentication, so anyone who can reach it can read every fixture user and client secret and reset or rewrite all state.
It is meant for loopback or an isolated continuous integration (CI) network, never for an address that untrusted callers can reach.
A web page in a browser on the same machine cannot use it: the admin API refuses a foreign `Origin` and any `Host` that is neither a loopback name nor the host of `PUBLIC_BASE_URL`, which stops cross-origin pages and Domain Name System (DNS) rebinding pages alike ([Architecture Decision Record (ADR) 0009](.context/decisions/0009-admin-changes-and-live-state.md)); only `GET /__admin/health` answers any `Host`.
An optional bearer token, `ADMIN_TOKEN` or `--admin-token-file`, closes the server's admin API to anyone without it ([ADR 0014](.context/decisions/0014-admin-token-baseline-and-body-cap.md)):
it is optional for loopback and CI, where it is off unless set.
`orcid-mock serve` (the command line, the binary, and the image) and the self-hosted Worker entry enforce it before the router, on the path as the router decodes it, so neither a percent-encoded path nor a routing bug can skip it, and the admin router's own middleware checks it again;
the Worker entry requires the token, and answers every request `500` until it has a valid one.
The server keeps only the token's Secure Hash Algorithm 256 (SHA-256) digest and compares digests in constant time; the token never appears on a command line, and beyond loopback it belongs on an `https` address.

## Self-hosted Worker

A self-hosted Worker on Cloudflare (README, "Self-hosted on Cloudflare") is reachable from the internet, so it requires `ADMIN_TOKEN`:
without a token of at least 32 visible American Standard Code for Information Interchange (ASCII) characters it serves nothing, and with one it refuses every admin call but the health check that lacks it.

- Rotate the token with a new secret and then a deploy that restarts the object, and update `ORCID_MOCK_ADMIN_TOKEN` wherever it is set:
  ```bash
  NEW="$(openssl rand -hex 32)"
  printf %s "$NEW" | bun x wrangler@4 secret put ADMIN_TOKEN
  bun x wrangler@4 deploy --durable-objects-code-update-mode immediate
  ```
  A new secret is a new version of the Worker, and an active Durable Object can keep its old version, and so accept the old admin token, for up to 300 seconds after a deploy, which is Cloudflare's default; the second command makes the object restart on the new version at once ([Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/), read 2026-11-30).
  Without it, the old token keeps working until the object hibernates or those 300 seconds pass.
- Keep fixture data fictional.
  The token guards only the admin API: anyone who learns the Worker's address can use its OAuth flow and record API, sign in as any fixture user with `login_as`, and read whatever the fixture makes public, as with any mock reachable on the network.
- Every value a public request makes the store keep is bounded, and request bodies are capped at 2 MiB, so one request cannot fill the storage.
  Nor can request traffic grow it without bound: expired authorization codes and sessions are deleted as new ones are written, and each client keeps at most its newest 10,000 tokens, so a client that gets another loses its oldest.
  Anyone who holds a client's secret, which for the starter clients is public, can therefore push that client's older tokens out.
  What remains is those tokens, the codes issued in the last ten minutes, and the sessions started in the last 24 hours, so the live codes scale with the request rate times ten minutes, and the sessions with the rate times 24 hours.
- Keep `workers_dev = false` unless you mean to use the `workers.dev` address, and route the Worker deliberately.
- Cloudflare Access may sit in front of the Worker to keep it private; a test client then needs an Access service token.

## Hosted service (draft)

This is a first draft of the threat model for the hosted service of this mock of the Open Researcher and Contributor ID (ORCID) service, which is not deployed yet; the security review before its first deploy completes it, and [ADR 0015](.context/decisions/0015-hosted-policy.md) holds its policy and every limit named here.
The hosted service gives each CI job a tenant of its own: a mock with its own users, clients, codes, tokens, sessions, signing key, and issuer, under its own base Uniform Resource Locator (URL), `/t/{id}` on a dedicated domain outside `nemar.org`, deleted 24 hours after it is created unless renewed, and never kept past 7 days.

### Who can do what

- Any GitHub Actions job, in any repository, can create a tenant with `POST /tenants` and a GitHub Actions OpenID Connect (OIDC) token whose audience is `orcid-mock-hosted`, within the quotas: 10 creations an hour per repository, 300 a day, and 100 live tenants in all.
  It gets the tenant's base URL and admin token once; the service keeps only the token's SHA-256 digest and a keyed pseudonym of the repository id, a hash-based message authentication code (HMAC) under the secret `TENANT_ID_KEY`, which nobody without that key can link to the repository.
- Anyone who has a tenant's URL can use its OAuth flow and record API, sign in as any of its fixture users, and read whatever its fixture makes public, as with the self-hosted Worker above.
  The tenant id is the only thing that keeps others out, so a tenant URL printed in a public CI log is public; keep fixture data fictional.
- Only a tenant's admin token opens its admin API, and it opens no other tenant and no operator endpoint.
- The operator token, the hosted Worker's own `ADMIN_TOKEN`, opens no tenant; it lists the registry (digests, pseudonyms, and times, never a tenant id), deletes a tenant by the digest that the registry and the logs show, and reads the metrics.
  The two kill switches and the deploys go through the repository's deploy workflow, behind a required reviewer.
- A made-up, altered, or expired tenant id answers `404` and reaches no Durable Object ([ADR 0013](.context/decisions/0013-tenancy-and-issuer-urls.md)).

### The shared Cloudflare account

The hosted Workers run on a Cloudflare account that other projects share, among them the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) and its `nemar-api` Worker.

- A Cloudflare token that can edit Workers scripts reaches every Worker on its account, and Cloudflare cannot narrow it to named Workers.
  Each hosted environment's deploy token therefore holds only Workers Scripts Edit on that account and Workers Routes Edit on the dedicated zone, expires within 90 days, and lives only in its own GitHub environment, which requires a reviewer; the deploy workflow refuses any Worker name but the two hosted ones.
  The residual risk, a compromised deploy job overwriting another project's Worker, is accepted.
- The account's members who can read its Workers can read the hosted Workers' logs, which hold digests and reasons, never a token, a request body, fixture data, or an address.
- The bill is shared too.
  The per-tenant limits bound the traffic tenants serve at about 1 million requests a day, and a billing notification fires at 20 US dollars a month;
  refused requests are kept cheap instead: once a tenant's object has refused a request for its daily budget, each Worker isolate that saw it refuses that tenant itself until 00:00 Coordinated Universal Time, a made-up id costs one Worker request and no object, and a rate-limiting rule on the dedicated zone blocks any client address above 200 requests in 10 seconds, for 10 seconds, before the Worker runs.
  The notification and the kill switches are the backstop for a flood spread over many addresses.

### Open redirects

A tenant registers any `redirect_uri` for its clients, and the sign-in route sends a visitor there, with a code or an error, so a tenant's sign-in URL on the dedicated domain can bounce a visitor to any site.
A phishing campaign could use that, and a Safe Browsing flag would land on the dedicated domain; it is outside `nemar.org` for this reason.
The review decides a mitigation, for example an interstitial before a redirect to a host the tenant registered.

### Impersonation and phishing

The sign-in page follows ORCID's flow but carries no ORCID logo or branding, says that it is a test double for ORCID and not the real service, and is served with a strict Content Security Policy.
There is no page for people: the only pages the hosted service serves are the sign-in page and its policy page, and its only other HyperText Markup Language (HTML) is two fixed error bodies copied from ORCID's.
The review checks both for anything that could pass as ORCID.

### Abuse

- Report abuse of a tenant, with its URL, through private vulnerability reporting (above).
- The operator can delete the tenant at once (`DELETE /tenants/{digest}`, by the digest that the registry and the logs show, without seeing its id), stop all creation (`CREATION_ENABLED=false`), or stop every tenant (`SERVING_ENABLED=false`); both switches take effect at once, and rotating `TENANT_ID_KEY` ends every live tenant and resets every creator's quota.
- The quotas bound cost, not fairness: one actor with many repositories can hold all 100 live tenants, renewing them for up to 7 days, until the operator finds them in the registry and deletes them.
- Every tenant, and everything in it, is deleted when its lifetime ends; nothing is backed up.
