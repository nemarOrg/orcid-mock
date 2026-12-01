# Security policy

## Reporting a vulnerability

Report a vulnerability privately through GitHub's private vulnerability reporting:
open [the repository's Security tab](https://github.com/nemarOrg/orcid-mock/security) and choose "Report a vulnerability",
or go straight to [the report form](https://github.com/nemarOrg/orcid-mock/security/advisories/new).
Please do not open a public issue or pull request for a vulnerability.

Say which version or image tag you ran, what you did, what you expected, and what happened.
Security fixes go to the latest minor release of the latest major version.

## Threat model

orcid-mock is a test tool: by default its admin application programming interface (API) has no authentication, so anyone who can reach it can read every fixture user and client secret and reset or rewrite all state.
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
- Every value a public request makes the store keep is bounded, and request bodies are capped at 2 mebibytes (MiB), so one request cannot fill the storage.
  Nor can request traffic grow it without bound: expired authorization codes and sessions are deleted as new ones are written, and each client keeps at most its newest 10,000 tokens, so a client that gets another loses its oldest.
  Anyone who holds a client's secret, which for the starter clients is public, can therefore push that client's older tokens out.
  What remains is those tokens, the codes issued in the last ten minutes, and the sessions started in the last 24 hours, so the live codes scale with the request rate times ten minutes, and the sessions with the rate times 24 hours.
- Keep `workers_dev = false` unless you mean to use the `workers.dev` address, and route the Worker deliberately.
- Cloudflare Access may sit in front of the Worker to keep it private; a test client then needs an Access service token.

## Hosted service

This is the threat model of the hosted service of this mock of the Open Researcher and Contributor ID (ORCID) service, which is not deployed yet;
[ADR 0015](.context/decisions/0015-hosted-policy.md) holds its policy and every limit named here.
The security review before its first deploy, on 2026-12-01, checked each claim below against the code and the deploy workflow, and left the open findings listed at the end of this section.
The hosted service gives each CI job a tenant of its own: a mock with its own users, clients, codes, tokens, sessions, signing key, and issuer, under its own base Uniform Resource Locator (URL), `/t/{id}` on a dedicated domain outside `nemar.org`, deleted 24 hours after it is created unless renewed, and never kept past 7 days.

### Who can do what

- Any GitHub Actions job, in any repository, can create a tenant with `POST /tenants` and a GitHub Actions OpenID Connect (OIDC) token whose audience names the environment (`orcid-mock-hosted` for production, `orcid-mock-hosted-staging` for staging), within the quotas: 10 creations an hour per repository, 300 a day, and 100 live tenants in all.
  That is the code as it stands, and finding H1 below: before the first production deploy, only GitHub owners on a list will create, each within caps of its own (fix card C10, ADR 0024).
  Past any of them the creation answers `429` with `Retry-After` and the quota's scope (`creator`, `daily`, or `live`), and creates nothing; the hourly quota is counted per repository id from the verified token, so no header, address, or location changes whose quota a creation uses, and an expired or deleted tenant frees its live place at once.
  A request without a Bearer value shaped like a token answers `401` at once and is not counted; a burst guard of 60 creations a minute, approximate and counted per Cloudflare location, answers `429` once the token is verified, so only a verified creator can spend it,
  though one verified token, sent again for as long as it is accepted, can spend all of a location's (finding M1 below).
  It gets the tenant's base URL and admin token once; the service keeps only the token's SHA-256 digest and a creator pseudonym, a hash-based message authentication code (HMAC) of the repository id under a key derived from the secret `TENANT_ID_KEY`, which nobody without that secret can link to the repository.
- Anyone who has a tenant's URL can use its OAuth flow and record API, sign in as any of its fixture users, and read whatever its fixture makes public, as with the self-hosted Worker above.
  The tenant id is the only thing that keeps others out, so a tenant URL printed in a public CI log is public; keep fixture data fictional.
- Only a tenant's admin token opens its admin API, and it opens no other tenant and no operator endpoint.
- The operator token, the hosted Worker's own `ADMIN_TOKEN`, opens no tenant; it lists the registry (digests, pseudonyms, and times, never a tenant id), deletes a tenant by the digest that the registry and the logs show, and reads the metrics.
  The two kill switches and the deploys go through the repository's deploy workflow, behind a required reviewer on each hosted environment, whose administrators' bypass stays off; the workflow's gate, a job with no environment and no secret, reads both settings before any deploy and refuses one that lacks them.
  Production deploys only the highest stable release tag, `vX.Y.Z` on `main`'s first-parent history and equal to the package version; a rollback is a new patch release.
  That gate runs inside the workflow it guards, so it is defense in depth: the real barriers are the release-tags ruleset, under which only the repository's admin role can create, update, or delete a `v*.*.*` tag, and each hosted environment's required reviewers.
- A made-up or altered tenant id answers `404` and reaches no Durable Object; an expired id reaches its own object, which answers `404` and writes nothing ([ADR 0013](.context/decisions/0013-tenancy-and-issuer-urls.md)), and so does a valid id that was never provisioned.

### The shared Cloudflare account

The hosted Workers run on a Cloudflare account that other projects share, among them the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) and its `nemar-api` Worker.

- Each hosted Worker has its own account-owned deploy token: Cloudflare's `Editor` role on that one Worker and no zone permission, expiring within 90 days and kept only in its own GitHub environment, which requires a reviewer; the deploy workflow refuses any Worker name but the two hosted ones.
  A deploy places no route: the owner creates each hosted Worker once by hand and attaches its hostname once as a Custom Domain, which a deploy leaves in place.
  Such a token cannot create, change, or delete another Worker or read its secrets, and the staging token cannot deploy production.
  The residual risk is in bindings, which need no permission on the bound resource: a compromised hosted deploy could bind any key-value, object-storage, or database resource of the account and read or write another project's data, a risk accepted with the shared account.
  Cloudflare's documentation says nothing either way of a Durable Object binding to another Worker's class (`script_name`) or of a service binding to another Worker, so this model assumes that such a deploy could also call `nemar-api`, and its Durable Objects under any name, through their own interfaces.
  The deploy workflow's gate refuses a `wrangler.hosted.toml` with any binding kind but Durable Objects of the Worker's own classes, migrations, variables, observability, and rate limits, and a Durable Object binding with any key but its name and class, `script_name` included, so a deploy through the workflow cannot add one without a reviewed change to the workflow;
  the deploy's command line adds no binding, only the Worker's name, its configuration, and three variables.
  A stolen token used elsewhere is not stopped by the gate.
- The hosted Workers' own log lines hold digests, pseudonyms, and reasons, never a token, a request body, fixture data, or an address.
  But a tenant id is a bearer secret, and members of the shared account can still learn tenant ids: `invocation_logs = false` does not stop `wrangler tail`, which anyone with `Metadata Read-Only` on a hosted Worker can run and which shows each request's URL, and the zone's rate-limiting Security Events record request paths and client addresses ([Security Events](https://developers.cloudflare.com/waf/analytics/security-events/), read 2026-12-01).
- The bill is shared too.
  The per-tenant limits, 10,000 requests in each 24-hour window from a tenant's creation, bound the traffic tenants serve at about 1 million requests a day, and a billing notification fires at 20 US dollars a month.
  Past its budget a tenant answers `429` with `Retry-After` until its window ends, except to a renewal with its admin token, so that it can keep its state; the count is kept in memory and written every 100 requests, so an evicted object can serve up to 99 more, and a burst guard of 1,200 requests per 60 seconds per tenant, approximate and per location, answers `429` before the tenant's object is reached.
  Each refusal is one log line and one count in `GET /tenants/metrics`, by its reason and scope.
  Refused requests are kept cheap: once a tenant's object has refused a request for its budget, each Worker isolate that saw it refuses that tenant itself until the window ends, a made-up id costs one Worker request and no object, and a rate-limiting rule on the dedicated zone blocks any client address above 200 requests in 10 seconds, for 10 seconds, before the Worker runs.
  One source that stays below that rule, with made-up ids, costs Worker requests only: at most about 1.7 million a day and about 15 US dollars a month.
  The notification and the kill switches cover that source and a flood spread over many addresses; the rule's threshold is not lower, because parallel CI suites from one runner must pass it.

### Open redirects

A tenant registers any `redirect_uri` for its clients, and the sign-in route sends a visitor there with no page in between:
an error in the request (an unsupported `response_type` or scope), a `login_as` sign-in, and a denial each answer `302` to the registered address, so a tenant's sign-in URL on the dedicated domain can bounce a visitor to any site.
A phishing campaign could use that to dress up a link, and a Safe Browsing flag would land on the dedicated domain; it is outside `nemar.org` for this reason.
The security review confirmed it and left it open (finding M2 below), to be fixed before the first production deploy:
in the hosted mode only, a redirect to a host that is not loopback, `.localhost`, or `.test` is to show a page with no script that names the target and asks to continue, while loopback and those test names keep their direct redirect (fix card C11, ADR 0025).

### Impersonation and phishing

The sign-in page follows ORCID's flow but carries no ORCID logo or branding, says under its title that it is a test double for ORCID and not the real service, and is served with a strict Content Security Policy, which allows no script and no external asset.
A tenant chooses the names of its clients and users, which the page shows escaped, as plain text: a tenant can write anything there, but no link, form field, or script, and the page asks for nothing but a choice among its buttons.
There is no page for people: the only pages the hosted service serves are the sign-in page and its policy page, `/policy`, which opens with a banner that says it is a test service and not ORCID and has the sign-in page's Content Security Policy;
its only other HyperText Markup Language (HTML) is two fixed error bodies copied from ORCID's, neither of which names ORCID.
The security review found none of them able to pass as ORCID.

### Abuse

- Report abuse of a tenant, with its URL, through private vulnerability reporting (above).
- The operator can delete the tenant at once (`DELETE /tenants/{digest}`, by the digest that the registry and the logs show, without seeing its id), stop all creation (`CREATION_ENABLED=false`), or stop every tenant (`SERVING_ENABLED=false`); both switches take effect at once.
  Rotating `TENANT_ID_KEY` makes every tenant id fail verification, so every tenant becomes unreachable at once, but its registry row still counts as live until it expires or the operator deletes it; rotation also resets every creator's hourly quota.
- The quotas bound cost, not fairness, and in the code as it stands they do not keep the service available (finding H1 below).
  One actor with a few repositories can use up a day's 300 creations, two repositories by mid-afternoon Coordinated Universal Time (UTC) and thirty within the day's first hour, or hold all 100 live tenants and renew them for up to 7 days;
  deleting its tenants frees places that the same repositories take again within their hourly quota, so only a code change, or `CREATION_ENABLED=false` for everyone, stops it.
- Every tenant, and everything in it, is deleted when its lifetime ends, by an alarm that retries the deletion when it fails; the registry row goes with it, or, if the alarm could not report it, the registry's hourly sweep deletes whatever storage is left and then the row, within two hours of the expiry; a tenant past its expiry answers `404` whatever its storage still holds, and nothing is backed up.

### Policy

The hosted service serves its policy at `/policy`, and `POST /tenants` answers that page's address as `policy_url`.
The policy describes the service as it is to launch: creation by listed owners only comes with fix card C10 (Open findings, below).
The page opens with a banner that says it is a test service and not ORCID, and then lists these items, which this list copies word for word:

- This service is for automated tests only, such as continuous integration jobs: never for real sign-ins, real people, or a production system.
- Use fictional data only.
  Never put personal data in a tenant, such as a real person's name, email address, or ORCID iD, and never a password, token, or key that is used anywhere else.
- Anyone who has a tenant's web address can use the tenant, sign in as its users, and read what it makes public, so a tenant's web address printed in a public log is public.
- The service is best effort, with no service-level objective and no support hours: it may be slow, change, or stop at any time, and nothing in it is backed up.
- A tenant, and everything in it, is deleted when its lifetime ends: 24 hours after its creation, or later if it is renewed, and never more than 7 days after it.
  A tenant used for abuse is deleted at once.
- Only GitHub owners, accounts or organizations, on the service's list can create tenants: nemarOrg at launch.
  To ask for another owner to be listed, open an issue in the repository.
- The operator may change the caps and who may create tenants, delete any tenant, or stop creating or serving tenants at any time, without notice.
- Each tenant holds at most 200 users and 5 clients, takes request bodies of at most 256 kibibytes, and answers at most 10,000 requests in each 24 hours from its creation.
  Creation has caps for each owner and for the service as a whole.
  A fixture that orcid-mock loads elsewhere can be refused here.
- Do not use a tenant to send people to other sites, to pass as ORCID or anyone else, or to collect information about anyone.
- The service's own logs hold no request body, token, or network address.
  Cloudflare, which hosts the service, and the administrators of its Cloudflare account can see each request's network address and the web address it asked for, a tenant's web address included.
- Ask questions and report problems in the repository's issues: https://github.com/nemarOrg/orcid-mock/issues.
- Report a security problem, or abuse of a tenant with its web address, privately through GitHub's private vulnerability reporting, never in a public issue: https://github.com/nemarOrg/orcid-mock/security/advisories/new.
- Creating or using a tenant means accepting this policy.
  It may change, and the current text is the one the service serves at /policy.

### Open findings

The security review of 2026-12-01 left these open; none is fixed yet, and the first production deploy waits for their fix cards and a security review of those cards' changes:

- **H1, High: any GitHub Actions job can create, so one actor can take tenant creation from everyone.**
  Above the hourly quota per repository there are only the caps for everyone, 300 creations a UTC day and 100 live tenants, so a few repositories use up the one or hold the other (Abuse, above).
  Fix card C10 (ADR 0024): only GitHub owners on a list create, each within caps of its own.
- **M1, Medium: one verified creator can spend a location's creation burst guard.**
  The guard counts every creation in a Cloudflare location under one key, before the creator's own quota, so one creator sending tokens again and again uses up the location's 60 a minute.
  Fix card C10: the guard is counted per owner.
- **L2, Low: a renewal never checks the creator again.**
  A tenant's admin token renews it up to its 7 days whatever has happened to its creator since.
  Fix card C10: a renewal checks the owner again.
- **M2, Medium: the addresses that tenants register make the sign-in route an open redirect** on the dedicated domain (Open redirects, above).
  Fix card C11 (ADR 0025).
- **L3, Low: a tenant holds its live place for 24 hours,** although a job that is done with it in minutes has no way to give the place back.
  Fix card C12: a tenant deletes itself with its own admin token.
