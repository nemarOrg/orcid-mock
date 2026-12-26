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
- Set `BASELINE_JSON`, the optional users file of a deploy, as a secret and never under `[vars]`, because it holds every client secret.
  A value the Worker refuses is never shown: the answer and the log line say what is wrong and at which field, and quote none of it ([ADR 0030](.context/decisions/0030-deploy-time-baseline.md)).
- Every value a public request makes the store keep is bounded, and request bodies are capped at 2 mebibytes (MiB), so one request cannot fill the storage.
  Nor can request traffic grow it without bound: expired authorization codes and sessions are deleted as new ones are written, and each client keeps at most its newest 10,000 tokens, so a client that gets another loses its oldest.
  Anyone who holds a client's secret, which for the starter clients is public, can therefore push that client's older tokens out.
  What remains is those tokens, the codes issued in the last ten minutes, and the sessions started in the last 24 hours, so the live codes scale with the request rate times ten minutes, and the sessions with the rate times 24 hours.
- Keep `workers_dev = false` unless you mean to use the `workers.dev` address, and route the Worker deliberately.
- Cloudflare Access may sit in front of the Worker to keep it private; a test client then needs an Access service token.

## Hosted service

This is the threat model of the hosted service of this mock of the Open Researcher and Contributor ID (ORCID) service;
[ADR 0015](.context/decisions/0015-hosted-policy.md) holds its policy and every limit named here.
The hosted service gives each CI job a tenant of its own: a mock with its own users, clients, codes, tokens, sessions, signing key, and issuer, under its own base Uniform Resource Locator (URL), `/t/{id}` on a dedicated domain outside `nemar.org`, deleted 24 hours after it is created unless renewed, and never kept past 7 days.

### Who can do what

- Only a GitHub Actions job in a repository of a listed GitHub owner, an organization or a user, can create a tenant, with `POST /tenants` and a GitHub Actions OpenID Connect (OIDC) token whose audience names the environment (`orcid-mock-hosted` for production, `orcid-mock-hosted-staging` for staging) ([ADR 0024](.context/decisions/0024-creation-allowlist.md)).
  `nemarOrg` is listed at launch; to ask for another owner, open an issue in this repository.
  Who is listed, and every cap below, may change without notice.
  A token without a decimal `repository_owner_id` answers `401`, and one whose owner is not listed answers `403 {"error":"owner_not_allowed"}` with how to ask, before anything is spent or counted against a quota.
  A listed owner creates within the quotas: 10 creations an hour per repository; 20 live tenants and 60 creations a day per owner; and 98 live tenants and 292 creations a day for everyone, beside a reserved pool of 2 live tenants and 8 creations a day, each living 1 hour, that only the project's own uptime probe, its scheduled workflow on `main`, can use, with a burst guard of its own and without the hourly quota per repository, so that nothing else, its own owner and repository included, can lock the probe out.
  Past any of them the creation answers `429` with `Retry-After` and the quota's scope (`creator`, `owner_live`, `owner_daily`, `live`, `daily`, `pool_live`, or `pool_daily`), and creates nothing; the quotas are counted by the repository and owner ids of the verified token, so no header, address, or location changes whose quota a creation uses, and an expired or deleted tenant frees its live place at once, though never a place in a day's creations.
  A request without a Bearer value shaped like a token answers `401` at once and is not counted; a burst guard of 60 creations a minute per owner, approximate and counted per Cloudflare location, answers `429` once the token is verified and its owner is listed, so only a listed owner can spend it, and only its own.
  It gets the tenant's base URL and admin token once; the service keeps only the token's SHA-256 digest and two pseudonyms, hash-based message authentication codes (HMAC) of the repository id and of the owner id under keys derived from the secret `TENANT_ID_KEY`, which nobody without that secret can link to the repository or the owner.
- Anyone who has a tenant's URL can use its OAuth flow and record API, sign in as any of its fixture users, and read whatever its fixture makes public, as with the self-hosted Worker above.
  The tenant id is the only thing that keeps others out, so a tenant URL printed in a public CI log is public; keep fixture data fictional.
- Only a tenant's admin token opens its admin API, and it opens no other tenant and no operator endpoint.
  A renewal also needs the tenant's owner to be listed still: once it is not, a renewal with the admin token answers `403 owner_not_allowed`, and the tenant ends at its expiry; a renewal without it answers `401` and learns nothing of the owner.
  `DELETE {base URL}/__admin/tenant` with the tenant's admin token deletes the tenant and its registry row at once and answers `204`, freeing the live place it held under its own owner's caps, or the probe's pool's, and everyone's; another tenant's token and the operator token answer `401` there.
  The project's own uptime probe deletes its tenant this way after every run, whether or not the run passed.
- The operator token, the hosted Worker's own `ADMIN_TOKEN`, opens no tenant; it lists the registry (digests, pseudonyms, and times, never a tenant id), deletes a tenant by the digest that the registry and the logs show, or every tenant of one owner or one creator by its pseudonym, and reads the metrics.
  The two kill switches are the variables `CREATION_ENABLED` and `SERVING_ENABLED` of each hosted environment, which only the owner writes.
  Every deploy goes through the repository's deploy workflow and a hosted environment whose deployment policies admit only `main` (staging) or release tags (production) and whose administrators' bypass stays off; neither environment needs a reviewer's approval ([ADR 0027](.context/decisions/0027-hosted-deploys-without-approval.md)); each deploy job, a pushed tag's included, reads both switches from its environment and refuses any value other than `true`, `false`, or unset.
  The workflow's gate, a job with no environment and no secret, refuses a repository- or organization-level variable named `CREATION_ENABLED`, `SERVING_ENABLED`, `HOSTED_ALLOWED_OWNER_IDS`, `INFISICAL_IDENTITY_ID`, or `INFISICAL_PROJECT_SLUG`, which a deploy job would otherwise read where its environment has none, and checks that admin bypass is off, the exact deployment branch and tag policy names, and, for production, the release-tags ruleset.
  It also refuses a tracked file whose name is `.env` or starts with `.env.`, and every Wrangler command names an empty file in place of the default `.env` files, so no file of the checkout can send a deploy's token to another address.
  Production deploys only the highest stable release tag, `vX.Y.Z` on `main`'s first-parent history and equal to the package version; a rollback is a new patch release.
  That gate runs inside the workflow it guards, so it is defense in depth: the real barriers are the release-tags ruleset, under which only the repository's admin role can create, update, or delete a `v*.*.*` tag; the tag's Release run, which a production deploy waits for and which must pass; and `main`'s pull-request rule with 0 required approvals and its required status checks, which guard what staging runs ([ADR 0029](.context/decisions/0029-no-required-approval-on-main.md)).
  The ruleset alone does not guard production's deploy token: a staging run, from `main`, can read it and deploy production ("Where the hosted secrets live", below).
- A made-up or altered tenant id answers `404` and reaches no Durable Object; an expired id reaches its own object, which answers `404` and writes nothing ([ADR 0013](.context/decisions/0013-tenancy-and-issuer-urls.md)), and so does a valid id that was never provisioned.

### The shared Cloudflare account

The hosted Workers run on a Cloudflare account that other projects share, among them the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) and its `nemar-api` Worker.

- Each hosted Worker has its own account-owned deploy token: Cloudflare's `Editor` role on that one Worker and no zone permission, expiring one year after its creation; the deploy workflow refuses any Worker name but the two hosted ones.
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

### Where the hosted secrets live

The deploy tokens, the account id, and the hosted Workers' `TENANT_ID_KEY` and `ADMIN_TOKEN` live in a self-hosted Infisical instance, not in GitHub, which holds no hosted secret ([ADR 0026](.context/decisions/0026-hosted-secrets-infisical.md)).

- One machine identity, `orcid-mock`, serves both hosted environments; it logs in only with a GitHub Actions OpenID Connect token for the audience `orcid-mock-hosted-deploy` whose subject names this repository's job in `hosted-staging` or `hosted-production`, from this deploy workflow, on the union of the two environments' refs and events (`main` or a `v*` tag only, by dispatch or push), on a GitHub-hosted runner.
  GitHub names an environment in a token's subject only for a job that declares it, and runs that job only from a ref the environment's deployment policies admit, so no other job, workflow, repository, or ref can log in.
  The identity's access token lives at most 10 minutes and 2 uses, the two reads (the instance's revoke route needs no authorization, so it uses none), and the deploy revokes it when its step ends; it is a member, with the built-in Viewer role, of the Infisical project `orcid-mock-hosted` only, the one deploy project, which holds both hosted environments' deploy tokens and the account id and nothing else, and of no other project: the Worker secrets stay in NEMAR's project, of which no identity of this repository's CI is a member.
  Viewer reads every environment and folder of its project, so the separation from the Worker secrets holds only while the deploy project holds nothing but the two environments' deploy values and the identity joins no other project.
- The one identity reads both environments' deploy values, so it can read production's deploy token in a staging job: a staging deploy job, which needs no approval, running from `main` rather than a release tag, or any step of it, its pinned actions and the Worker's dependencies included, could read that token and deploy production, or bind its Worker to any storage on the shared Cloudflare account.
  Production's token is therefore guarded by `main`'s pull-request rule with 0 required approvals and its required status checks, and by GitHub's deployment policies, not by the release-tags ruleset alone; the owner accepted this residual on 2026-12-02, in place of a deploy project per environment (ADR 0026, ADR 0027), and again in its no-approval form on 2026-12-03, decision QM1 of the production plan (ADR 0029).
- Because the identity's claims are the union of both environments', Infisical no longer pairs a ref with an environment: GitHub's deployment policies alone decide which ref reaches which environment, and the workflow's gate checks them only as defense in depth.
  Loosening either environment's deployment policies would let its jobs log in with no change in Infisical; the owner accepted this widening on 2026-12-02, in place of an identity per environment.
- The deploy step's own shell holds the two values, masked in the log, and passes them to Wrangler in its environment; they never reach `GITHUB_ENV`, `GITHUB_OUTPUT`, a file, or a later step.
  The instance's address is written in the workflow, so no setting can send the job's token to another server.
  Any step of a deploy job, its pinned actions and their post steps included, could request a token while the job runs; the install steps run without the request variables only as defense in depth, because earlier steps receive them, a process an install leaves running can outlive its step, and Wrangler and its children can read the deploy step's starting environment.
  The real limit is the identity's bound claims, its membership, as a Viewer, of the deploy project alone, and the environment's deployment policies, so such a token minted during a production deploy also reaches staging's deploy token, and one minted during a staging deploy production's.
- The trust base is wider than GitHub's: every administrator of the Infisical instance and of its organization, who can join any project, can read both deploy tokens and both Worker secrets; the deploy project's human members (the owner alone) can read both deploy tokens; and the NEMAR project's members (the owner among them) can read the Worker secrets.
  So can an organization-Admin machine identity, which the owner keeps by decision as the operator credential of NEMAR's Infisical scripts, in a file of mode 0600 on an operations host, used by no running service: it can read the deploy project and NEMAR's project, the Free plan cannot pin it to an address, and its use leaves no record; the owner kept the one-year token lifetime with it unnarrowed.
  The instance runs Infisical's Free plan, on which its Audit Logs page is not available, so identity logins, secret reads, and changes to an identity cannot be reviewed today; reviewing them needs a paid plan.
  The review that remains is the Cloudflare account's audit log, read at each rotation for deployments of the two hosted Workers and changes to their tokens that no deploy run explains.
  A deploy token is rotated at once on any suspected exposure, and a suspected compromise of either hosted deploy job rotates both tokens; both deploy tokens are rotated whenever the identity's binding changes, removing a ref from its `ref` claim included (both were rotated for that change on 2026-12-03), whenever the administrators of the instance, of its organization, or of the deploy project change, and whenever the Admin identity's credential may have leaked or changes hands.
- The owner accepted the rest of what removing the reviewers leaves, on 2026-12-02, every admin account and app being the owner's own (ADR 0027): two GitHub Apps with administration write on every repository can edit environments and rulesets; and a tag deploys production with no check for each deploy after the release cut's review.
- While Infisical is down, nothing deploys; serving is then stopped without a deploy, by a firewall rule on the dedicated zone that blocks the hosted hostname, after the environment's `SERVING_ENABLED` is set to `false` (`RELEASING.md`, "How to stop serving without a deploy").

### Open redirects

A tenant registers any `redirect_uri` for its clients, and the sign-in route sends a visitor there, with a code or an error, so on its own a tenant's sign-in URL on the dedicated domain would bounce a visitor to any site, and a phishing campaign could use it.
The hosted service closes that open redirect, risk R18 of the production plan, with an interstitial ([ADR 0025](.context/decisions/0025-hosted-redirect-interstitial.md)):
the sign-in route redirects at once only to an http or https address whose host is the caller's own machine (`localhost`, a name under `.localhost`, an address in 127.0.0.0/8, or `[::1]`) or a name under `.test`.
Every other redirect, `myapp://localhost/cb` included, is a page instead, with no script and no form, which says that it is a test mock, shows the target's scheme and host, and links to the exact redirect; nothing reaches the other site without that click.
The host is the one a browser goes to, as the URL Standard parses it, so a userinfo or a backslash cannot disguise another host as loopback, and the page sends no referrer, so the tenant's URL does not reach the target.
A `javascript:`, `data:`, `vbscript:`, or `file:` target gets the page with its address as plain text and no link.
The direct redirects that remain go only to the visitor's own machine or to a `.test` name that no public resolver answers.
A Safe Browsing flag would still land on the dedicated domain, which is outside `nemar.org` for this reason.
The binary, the container, and the self-hosted Worker keep ORCID's direct redirect: their deployer registers the redirect addresses.

### Impersonation and phishing

The sign-in page follows ORCID's flow but carries no ORCID logo or branding, says under its title that it is a test double for ORCID and not the real service, and is served with a strict Content Security Policy, which allows no script and no external asset.
A tenant chooses the names of its clients and users, which the page shows escaped, as plain text: a tenant can write anything there, but no link, form field, or script, and the page asks for nothing but a choice among its buttons.
The hosted service serves four pages for people and no other:
the sign-in page; the redirect interstitial (above), which opens with a banner that says it is a test double for ORCID and not ORCID, shows nothing a tenant chose but the redirect address, escaped, and has the sign-in page's Content Security Policy; its policy page, `/policy`, which opens with a banner that says it is a test service and not ORCID and has the same Content Security Policy; and its landing page, `/`, which opens with the policy page's banner, has the policy page's headers, and holds nothing but fixed text and the service's own address.
Its only other HyperText Markup Language (HTML) is two fixed error bodies copied from ORCID's, neither of which names ORCID.
The security review found none of the sign-in page, the policy page, and the error bodies able to pass as ORCID; the interstitial and the landing page, which came after it, carry no ORCID logo or branding either.

### Abuse

- Report abuse of a tenant, with its URL, through private vulnerability reporting (above).
- The operator can delete the tenant at once (`DELETE /tenants/{digest}`, by the digest that the registry and the logs show, without seeing its id), delete every tenant of one owner or one creator at once (`DELETE /tenants?owner=` or `?creator=` and its pseudonym), stop all creation (`CREATION_ENABLED=false`), or stop every tenant (`SERVING_ENABLED=false`); both switches take effect at once.
  Rotating `TENANT_ID_KEY` makes every tenant id fail verification, so every tenant becomes unreachable at once, but its registry row still counts as live until it expires or the operator deletes it; rotation also resets every creator's hourly quota and every owner's caps, because the pseudonyms change with it.
- Only listed owners create, and one owner holds at most 20 live tenants and makes at most 60 creations a day, so no one outside the list can take a place, and no one listed owner can take them all; the probe's reserved pool keeps the uptime check running whatever others do.
  An owner that abuses the service is taken off the list, which stops its new creations and its renewals at once but not its live tenants, which keep serving until their current expiry, at most 24 hours later;
  the operator's `DELETE /tenants?owner=` with its pseudonym deletes them at once.
- Every tenant, and everything in it, is deleted when its lifetime ends, by an alarm that retries the deletion when it fails; the registry row goes with it, or, if the alarm could not report it, the registry's hourly sweep deletes whatever storage is left and then the row, within two hours of the expiry; a tenant past its expiry answers `404` whatever its storage still holds, and nothing is backed up.
  The sweep's bound runs from the expiry that the registry holds, so the row of a tenant that deleted itself, if its alarm could never tell the directory, can count as live until two hours past the expiry it had before the deletion.

### Policy

The hosted service serves its policy at `/policy`, and `POST /tenants` answers that page's address as `policy_url`.
The landing page at `/` links to it ([ADR 0028](.context/decisions/0028-hosted-landing-page.md)).
The policy describes the service as it launches, with creation by listed owners only ([ADR 0024](.context/decisions/0024-creation-allowlist.md)).
The page opens with this banner:

> This is a test service: orcid-mock, a mock of the Open Researcher and Contributor ID (ORCID) service.
> It is not ORCID, and it is not affiliated with, endorsed by, or run by ORCID.

It then lists these items, which this list copies word for word:

- This service is for automated tests only, such as continuous integration jobs: never for real sign-ins, real people, or a production system.
- Use fictional data only.
  Never put personal data in a tenant, such as a real person's name, email address, or ORCID iD, and never a password, token, or key that is used anywhere else.
- Anyone who has a tenant's web address can use the tenant, sign in as its users, and read what it makes public, so a tenant's web address printed in a public log is public.
- The service is best effort, with no service-level objective and no support hours: it may be slow, change, or stop at any time, and nothing in it is backed up.
- A tenant, and everything in it, is deleted when its lifetime ends: 24 hours after its creation, or later if it is renewed, and never more than 7 days after it.
  Its own admin token can delete it at any time before that, and a tenant used for abuse is deleted at once.
- Only GitHub owners, accounts or organizations, on the service's list can create tenants: nemarOrg at launch.
  To ask for another owner to be listed, open an issue in the repository.
- The operator may change the caps and who may create tenants, delete any tenant, or stop creating or serving tenants at any time, without notice.
- Each tenant holds at most 200 users and 5 clients, takes request bodies of at most 256 kibibytes, and answers at most 10,000 requests in each 24 hours from its creation.
  Creation has caps for each owner (20 live tenants and 60 creations a Coordinated Universal Time (UTC) day) and for the service as a whole, and a few places are kept for the service's own uptime probe.
  A fixture that orcid-mock loads elsewhere can be refused here.
- Do not use a tenant to send people to other sites, to pass as ORCID or anyone else, or to collect information about anyone.
- The service's own logs hold no request body, token, or network address.
  Cloudflare, which hosts the service, and the administrators of its Cloudflare account can see each request's network address and the web address it asked for, a tenant's web address included.
- Ask questions and report problems in the repository's issues: https://github.com/nemarOrg/orcid-mock/issues.
- Report a security problem, or abuse of a tenant with its web address, privately through GitHub's private vulnerability reporting, never in a public issue: https://github.com/nemarOrg/orcid-mock/security/advisories/new.
- Creating or using a tenant means accepting this policy.
  It may change, and the current text is the one the service serves at /policy.
