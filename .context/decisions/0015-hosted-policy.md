# Architecture Decision Record (ADR) 0015: The hosted service's policy, limits, and operations on a shared account

**Status:** accepted; amends [ADR 0013](0013-tenancy-and-issuer-urls.md) and [ADR 0016](0016-fixture-size-limits.md); amended by [ADR 0024](0024-creation-allowlist.md), under which only listed GitHub owners create, each within caps of its own, with a reserved pool for the probe, in place of "Any repository may create", and the allowlist and the operator's bulk deletion replace the remedy of deleting one actor's tenants; amended by step C12, under which a tenant's own admin token deletes it at once (Lifetime); amended by [ADR 0026](0026-hosted-secrets-infisical.md), under which the deploy tokens and the account id live in Infisical rather than in GitHub environments, Infisical is the source of record of `TENANT_ID_KEY` and `ADMIN_TOKEN`, the deploy tokens expire one year after their creation rather than within 90 days, and the trust base and the emergency stop are as it says (Isolation on a shared account); amended by [ADR 0027](0027-hosted-deploys-without-approval.md), under which neither hosted environment needs a required reviewer, production deploys from a release tag once its Release run has passed, and staging from `main` by hand dispatch; amended by [ADR 0028](0028-hosted-landing-page.md), under which the hosted service also serves a static landing page at `/`, with no form, beside its other pages for people (Decision's "There is no page for people")
**Date:** 2026-12-01
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode (path 4) of this mock of the Open Researcher and Contributor ID (ORCID) service puts the object class of path 3 behind the tenant router of [ADR 0013](0013-tenancy-and-issuer-urls.md);
ADRs 0011 to 0014 and 0016 left its policy to this ADR: the limits, the creation route, operations, logging, the Cloudflare account and plan, the deploy environments, and the hostname.
The owner answered the production plan's questions on 2026-12-01:
Q7, continuous integration (CI) jobs, each creating its tenant with a GitHub Actions OpenID Connect (OIDC) token, a quota per repository, renewal with the tenant's admin token up to a maximum lifetime, and no page for people;
Q8, a dedicated registrable domain outside `nemar.org` (the plan's decision D12);
Q9, the existing Cloudflare account of the owner's lab organization, which already hosts the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR), its `nemar-api` Worker, and other projects, so the hosted Workers share its caps, its bill, and the reach of its application programming interface (API) tokens (risk R17);
Q10, the owner approves the policy text, from the security review's draft (step C4);
and Q15, **yes, that account is on Workers Paid**.
On the Free plan every Worker of an account shares 100,000 requests a day, past which requests fail until 00:00 Coordinated Universal Time (UTC) ([ADR 0011](0011-cloudflare-durable-objects-hosting.md)), so a busy or abused tenant would stop `nemar-api` with it.
ADR 0011's revisit trigger was read at checkpoint CP2 (ruling lead-cp2-4): the scratch deploy of step B5 measured a median of 1.1 milliseconds (ms) of central processing unit (CPU) time per Worker request (90th percentile 1.59 ms, 99th 2.27 ms, 48 requests, none failed), far under the 10 ms trigger, so the hosted mode stays on Cloudflare.

## Decision

**Plan and account.**
The hosted Workers run on the lab organization's shared account only while it is on Workers Paid, as Q15 says it is; on the Free plan the hosted mode is not deployed there.
The account gets a billing notification at 20 US dollars of usage a month (step C6), and either kill switch below stops the service at once.
No file in the repository names the account or its id.

**Hostname.**
The dedicated domain of Q8 is a zone on that account; production answers on one hostname of it and staging on another, which C6 names, and each Worker's `PUBLIC_BASE_URL` is `https://` and its hostname.
Both hosted Workers set `workers_dev = false` and `preview_urls = false`, so the account's `workers.dev` subdomain is never exposed, neither for the Worker nor for a version's preview URL there, which a Worker created in the dashboard could otherwise keep, and each answers only on its hostname.
The owner attaches each hostname once to its Worker as a Custom Domain, which creates the hostname's Domain Name System (DNS) record and certificate and which Cloudflare recommends when the Worker is the application's origin (Receipts); a deploy places no route and leaves the Custom Domain in place (the lead's ruling lead-c5-2, after advisor consult 2).

**Isolation on a shared account.**
Two Workers, `orcid-mock-hosted` (production) and `orcid-mock-hosted-staging`, each with its own Durable Object namespaces, secrets (`ADMIN_TOKEN`, `TENANT_ID_KEY`), and hostname; the deploy workflow refuses any other Worker name (step C5).
The legacy permission "Workers Scripts Edit" is account-wide, and a token that holds it can overwrite every Worker on the account, `nemar-api` included; Cloudflare's Workers roles replace it with roles that can be scoped to "Only selected Workers" (Receipts).
So each hosted Worker gets its own account-owned token (the lead's ruling lead-c1-3, after the owner's answer QA): the `Editor` role on that one Worker and no zone permission, because a deploy places no route (the lead's ruling lead-c5-2), expiring within 90 days, and kept only in its GitHub environment (`hosted-staging` or `hosted-production`).
`Editor` can deploy a Worker and set its secrets but "Cannot create or delete Workers", so the owner creates each hosted Worker once by hand (C6).
The staging token therefore cannot deploy production, and neither token can change another Worker or read its secrets.
Both environments require a reviewer and keep administrators' bypass of their protection rules off (C5, C6; the owner's answer QC1), unlike the `release` environment (decision D19, [ADR 0022](0022-release-without-approval.md)), because a hosted deploy writes to an account that other projects share.
The deploy workflow's gate, a job with no environment and no secret, reads each environment through GitHub's interface before a deploy and refuses one that does not exist, has no required reviewer or no deployment branch or tag policy, or lets administrators bypass them (the lead's ruling lead-c5-2).
Production deploys only the highest stable release: a tag `vX.Y.Z` whose commit is a first-parent commit of `main` and which equals `package.json`'s version, and no prerelease; a rollback is a new patch release (the owner's answer QC3).
The same gate refuses a `wrangler.hosted.toml` with any binding kind but Durable Objects of the Worker's own classes, migrations, variables, observability, and rate limits, so a deploy through the workflow cannot add another binding kind without a reviewed change to the workflow itself; a stolen token used elsewhere is not stopped by it, which leaves the risk below.
The residual risk is in bindings: "You do not need separate permissions on the bound resources to deploy the Worker", so a compromised hosted deploy could still bind any key-value, object-storage, or database resource of the account (Workers KV, R2, or D1) and read or write another project's data.
Cloudflare's documentation says nothing either way of a Durable Object binding to another Worker's class (`script_name`) or of a service binding to another Worker, so the security review (step C4) assumes both possible: such a deploy could call `nemar-api`, and its Durable Objects under any name, through their own interfaces.
The deploy workflow's gate refuses both in `wrangler.hosted.toml`, as it refuses every binding kind above, and a stolen token used elsewhere is not stopped by it.
That is the cost of Q9's answer, accepted with it.

**Creation.**
`POST /tenants` with `Authorization: Bearer` and a GitHub Actions OIDC token, which the hosted entry verifies with `jose` against the issuer `https://token.actions.githubusercontent.com` and the keys it publishes:
the algorithm `RS256` only;
`exp` present and in the future;
an issue time (`iat`) at most 10 minutes before now and at most 60 seconds ahead;
and the audience `orcid-mock-hosted` on production and `orcid-mock-hosted-staging` on staging, so a token minted for one environment does not create on the other.
Anything else is `401`.
The creator is the token's `repository_id` claim, kept only as its creator pseudonym, a keyed hash under a key derived from `TENANT_ID_KEY` (below; the lead's ruling lead-c1-1).
Repository ids are sequential integers, so an unkeyed digest of one could be reversed by enumeration; without the key, the pseudonym cannot.
Any repository may create.
The hosted entry provisions the new tenant's object only through a Durable Object remote procedure call (RPC) method that it never forwards (the lead's ruling lead-c1-3), so an id with a valid tag that was never provisioned answers `404` on every forwarded method and path and never gets a `meta` table.
The answer is `201` with the tenant's base Uniform Resource Locator (URL), its expiry, and its admin token, which is returned once and stored only as a digest ([ADR 0014](0014-admin-token-baseline-and-body-cap.md)).
There is no page for people: the only pages the hosted mode serves are the sign-in page and C4's policy page, and its only other HyperText Markup Language (HTML) is two fixed error bodies copied from ORCID's.

**Lifetime.**
A tenant lives 24 hours.
`POST {tenant base URL}/__admin/renew` with its admin token moves its expiry to 24 hours from then, never past 7 days from its creation.
At expiry its alarm deletes its storage, and a request that arrives first finds the stored expiry passed and answers `404` (ADR 0013).
`DELETE {tenant base URL}/__admin/tenant` with its admin token deletes it before that, at once: it writes a tombstone first, then removes the registry row, which frees its live place and no daily one, then deletes its storage, and it answers `204`.
If the tombstone cannot be written, nothing changes and the request answers `500`; a failure after it answers `500` too, and the tenant answers `404` from then on, while its alarm removes the row and the storage that are left (steps C12 and C14).

**Creation quotas.**
At most 10 creations an hour per creator, counted in a limiter Durable Object keyed by the creator pseudonym (decision D11), because Cloudflare's rate-limit binding takes only periods of 10 or 60 seconds and counts approximately, per location.
At most 300 creations a UTC day and 100 live tenants in all, kept by the directory object.
Past any of them the answer is `429` with `Retry-After`.
The rate-limit binding is only a 60-second burst guard, 60 creations a minute per location.

**Per-tenant limits**, below ADR 0016's, as it allows:
- a request body of at most 256 kibibytes (KiB), the app's body cap (ADR 0014), which bounds every upload to the admin API, under path 3's 2 mebibytes (MiB);
- at most 200 users and 5 clients, a write past either refused with `400`;
- the store bounds of step B6.1 ([ADR 0012](0012-durable-object-store.md): each client keeps its newest 10,000 tokens, and expired codes and sessions are deleted as new ones are written);
- 20 requests a second as a burst guard, the rate-limit binding at 1,200 per 60 seconds per tenant, approximate and per location;
- and 10,000 requests in each 24-hour window counted from the tenant's creation, not per UTC day (the lead's ruling lead-c1-3), counted by the tenant object (approximate: kept in memory and written every 100 requests, so an eviction loses at most 99), past which it answers `429` with `Retry-After` until that window ends.
  A renewal (`POST {tenant base URL}/__admin/renew`) is exempt from that budget, and from the isolates' memory of its refusals, but not from the burst guard or the admin token, so a tenant that spent its window can still be kept (the lead's ruling lead-c3-1); so is an authorized deletion (`DELETE {tenant base URL}/__admin/tenant`), so such a tenant can still free its place (step C12).

ADR 0016's two limits, 5,000 JavaScript Object Notation (JSON) values per record and 100 issues per validation, still hold.

**The bound and its cost.**
100 live tenants at 10,000 requests a window bound the served traffic at about 1 million requests a day, about 55 US dollars a month, assuming three rows written per request and excluding duration.
At the prices of Cloudflare's pages read on 2026-12-01, 30 million requests a month cost on Workers Paid:
5 for the plan;
6 for 20 million Worker requests past the 10 million included, at 0.30 a million;
under 0.10 for CPU time, 33 million milliseconds at the measured median, 3 million past the 30 million included, at 0.02 a million;
4.35 for 29 million Durable Object requests past the 1 million included, at 0.15 a million;
and 40 for rows written, at the assumed average of three per request (a sign-in writes several, a record read none), 90 million, 40 million past the 50 million included, at 1 dollar a million.
Durable Object duration is unmeasured, because B5's Durable Object metrics never reported, and an object that is idle and eligible for hibernation is not billed for it (ADR 0011).
The billing notification fires well before that.

**Refused traffic** is outside that bound, and is kept cheap instead (the lead's ruling lead-c1-1).
Once a tenant's object has refused a request for its budget, the Worker isolate that saw the refusal remembers it until that window ends, from the refusal's `Retry-After`, and refuses later requests to that tenant itself, without reaching the object (step C3); another isolate learns it from its own first refusal.
A made-up id costs one Worker request and no object.
One rate-limiting rule on the dedicated zone blocks any client address above 200 requests in 10 seconds, for 10 seconds, before the Worker runs (C6); the Free zone plan allows one such rule, with those periods.
One source that stays below that rule is not blocked: with made-up ids it costs Worker requests only, at most about 1.7 million a day (20 a second) and about 15 US dollars a month, which the 20-dollar billing notification and the switches cover (the lead's ruling lead-c1-3).
The threshold stays, because a lower one would refuse parallel CI suites run from one runner.
So the billing notification and the kill switches are the backstop for a distributed flood, and for that one source.

**Operations.**
The hosted Worker's own `ADMIN_TOKEN` is the operator token, which opens no tenant (ADR 0014), and a tenant's admin token opens no operator endpoint.
A tenant id's digest is Secure Hash Algorithm 256 (SHA-256) over the id's 32 decoded bytes, in lowercase hexadecimal: the registry's key, the `DELETE` parameter, the key of the `TENANT_BURST` burst guard, and the key of the isolates' refusal cache (the lead's ruling lead-c1-3).
`GET /tenants` lists the registry: each tenant id's digest, its creator pseudonym, and its creation and expiry times.
The registry also keeps each tenant's Durable Object id beside the id's digest, and never the tenant id itself (the lead's ruling lead-c1-1).
`DELETE /tenants/{digest}` refuses anything but 64 lowercase hexadecimal characters before it addresses the directory; otherwise it deletes the tenant with that digest at once, its storage and its registry row, so the operator deletes a tenant without ever seeing its id (C2).
`GET /tenants/metrics` counts live tenants, today's creations, and refusals by reason.
Two Worker variables are the kill switches, `true` when unset: with `CREATION_ENABLED=false` every creation answers `503`, and with `SERVING_ENABLED=false` every tenant request does.
C5's deploy workflow changes either with `--durable-objects-code-update-mode immediate`, so it takes effect at once (the lead's ruling lead-b4-3).

**The tenant id key**, whose keeping and rotation ADR 0013 left to this ADR.
`TENANT_ID_KEY` is 32 random bytes written as 64 hexadecimal characters, a Worker secret of each hosted Worker, never in the repository.
Decoded, it is the 32-byte key `K`, which is never used directly as a key (the lead's ruling lead-c1-3, after the advisor's finding 4); two keys are derived from it, so that its two uses can never yield each other's values:
the tag key, the hash-based message authentication code (HMAC) with SHA-256 under the key `K` over the label `orcid-mock/v1/tenant-id-tag`, HMAC-SHA-256(`K`, `orcid-mock/v1/tenant-id-tag`);
and the creator key, HMAC-SHA-256(`K`, `orcid-mock/v1/creator`).
A tenant id's tag is the first 16 bytes of HMAC-SHA-256 under the tag key over the id's 16 random bytes, which amends ADR 0013, whose tag was computed under `TENANT_ID_KEY` itself.
A creator pseudonym is HMAC-SHA-256 under the creator key over the decimal `repository_id`, in lowercase hexadecimal.
Rotating `TENANT_ID_KEY` makes every tenant id fail verification at once (ADR 0013), which is also the way to cut off every tenant, though each tenant's registry row still counts as live until it expires or the operator deletes it; because the creator key derives from it, rotation resets every creator's hourly quota as well.
The owner rotates it with C6's secret step.
Until both `TENANT_ID_KEY` and the operator `ADMIN_TOKEN` are set and valid, the hosted Worker answers every request `500 {"error":"misconfigured"}`, naming the missing secret, and addresses no object, as ADR 0014 requires of every Worker entry.

**Logging.**
One structured line per creation, renewal, deletion, expiry, and refusal, with the event, the tenant id's digest, the creator pseudonym, and the reason; never a request body, a token, fixture data, or an address, network or email.
A tenant's deletion of itself logs `tenant_deleted` with `by: "tenant"`.
Workers Logs keep them for their default period, 7 days on Workers Paid.
Its invocation logs are turned off (`invocation_logs = false`, a key the pinned Wrangler 4.116.0 accepts), because each records a request's URL, which holds the tenant id and fixture iDs.
There are no analytics.

**Unknown, made-up, or expired tenant ids** answer `404` and write nothing (ADR 0013).

## Consequences

- A CI job gets a tenant with no secret and no sign-up; a job that needs it past 24 hours renews it, and none keeps it past 7 days.
- The hosted limits are this service's policy, not the fixture contract: a fixture that loads in paths 1 to 3 is refused here past 200 users, 5 clients, or 256 KiB, and C4's policy text says so.
- The bound covers the traffic tenants serve; a request that the Worker refuses still costs a Worker request, at 0.30 US dollars a million, and each isolate's first refusal of a tenant past its budget also costs a Durable Object request, though it writes no row.
  The zone rule stops one source early, but a flood spread over many addresses meets only the burst guards, the billing notification, and the kill switches.
- The global caps bound cost, not fairness: one actor with many repositories can hold all 100 live tenants, renewing them for up to 7 days, and lock everyone else out until the operator finds them by their creator pseudonym and deletes them.
- The creator pseudonym keeps the repository id out of storage and logs, and only a holder of `TENANT_ID_KEY` can link it to a repository; it changes when the key is rotated, so quotas and registry rows from before a rotation no longer match their creators.
- Members of the shared account who hold `Metadata Read-Only` or more on a hosted Worker can read its logs and run `wrangler tail` on it, which `invocation_logs = false` does not stop and which shows request URLs, tenant ids included; a tenant id is a bearer secret, so they can learn tenant ids, and SECURITY.md says so.
- A hosted deploy token reaches only its own Worker, but any key-value, object-storage, or database resource of the account through a binding, and, as C4's review assumes, other Workers' Durable Object classes and services; the deploy workflow's gate refuses those binding kinds in `wrangler.hosted.toml`, which a stolen token does not stop.
- The scheduled probe (C5) creates a tenant every 6 hours, 4 of the 300 daily creations.
- C2 to C6 build and deploy what this records; the policy text that the owner approves is C4's.

## Alternatives considered

- **A dedicated Cloudflare account on Workers Paid** (Q9's recommended option): no shared caps, bill, or token reach; the owner chose the lab organization's account.
- **The Free plan:** every Worker of the account would share 100,000 requests a day and fail together until 00:00 UTC (decision D7, risk R17).
- **The `workers.dev` address** (Q8's other option): it would expose the shared account's subdomain; and a subdomain of `nemar.org`, which the plan never offered, would put tenant-registered redirects under NEMAR's name and its Cross-Origin Resource Sharing (CORS) policy (decision D12).
- **A page for people behind Cloudflare Turnstile** (Q7's other options): a CI job cannot pass it, and the probe would need a credential of its own.
- **The rate-limit binding for the hourly quota:** its periods are 10 or 60 seconds, and its counts are approximate and per location.
- **An unkeyed SHA-256 digest of the repository id:** repository ids are sequential integers, so anyone holding a digest could recover the id by enumeration.
- **Deletion by the tenant id only:** the registry holds no tenant id, so the operator could not delete a tenant found in the registry or the logs, such as one of many held by a single actor.
- **Refused traffic left to the billing notification:** each request past a tenant's budget would cost a Durable Object request, up to 20 a second per location for every such tenant.
- **One token and one environment for staging and production, or no reviewer on them:** a staging dispatch could deploy production, and a deploy to a shared account would get no second look.
- **User tokens with the legacy, account-wide Workers Scripts Edit:** each could overwrite every Worker on the account; per-Worker `Editor` on account-owned tokens narrows that to one Worker (the owner's answer QA).
- **A route placed by every deploy:** each token would also need Zone, Workers Routes, Write on the dedicated zone, and Wrangler looks the zone up as well; a Custom Domain attached once by the owner needs neither (the lead's ruling lead-c5-2).
- **Production from any `v*.*.*` tag, or from any commit that `main` contains:** a prerelease, an older release, or a commit that reached `main` only through a merge could replace production; the gate admits only the highest stable tag on `main`'s first-parent history (the owner's answer QC3).
- **A zone rule threshold below 200 requests in 10 seconds:** it would refuse parallel CI suites run from one runner.
- **A container on NEMAR infrastructure:** ADR 0011's fallback, which CP2's reading did not trigger.

## Receipts

Cloudflare's documentation, read 2026-12-01:
- API token permissions (modified 2026-11-26): under "Account permissions", "The applicable scope of account permissions is `com.cloudflare.api.account`", and "Workers Scripts Edit | Grants write access to Cloudflare Workers scripts"; under "Zone permissions", "Workers Routes Edit": https://developers.cloudflare.com/fundamentals/api/reference/permissions/
- Workers roles and permissions, the "Workers authorization" page (modified 2026-11-25): the scope "Individual Workers" applies to "Only selected Workers"; `Editor` "Can read, update, deploy, and rename existing Workers ... Cannot create or delete Workers"; "Creating new Workers requires product-level `Admin` access"; routes need "*Zone* > *Workers Routes* > *Write*, scoped to each affected zone"; `wrangler tail` needs "`Metadata Read-Only` for that Worker"; "Workers Scripts Edit" is replaced by "`Editor` at the Workers product scope"; and for bindings to Workers KV, R2, or D1, "You do not need separate permissions on the bound resources to deploy the Worker": https://developers.cloudflare.com/workers/authorization/workers/
- Routes (modified 2026-10-18): "If your Worker is your application's origin, use Custom Domains", and "All domains and subdomains must have a DNS record to be proxied on Cloudflare and used to invoke a Worker": https://developers.cloudflare.com/workers/configuration/routing/routes/
- Custom Domains (modified 2026-11-12): "The created DNS records will point directly to your Worker", and "Creating a Custom Domain will also generate an Advanced Certificate on your target zone for your target hostname": https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Create an API token (modified 2026-11-06): "select resource rules within the policy to specify which resources the permissions apply to, such as specific accounts or zones", and an optional "Token expiration": https://developers.cloudflare.com/fundamentals/api/get-started/create-token/
- Workers pricing (last updated 2026-11-18): Workers Paid at a minimum of 5 US dollars a month, "10 million included per month +$0.30 per additional million" requests, "30 million CPU milliseconds included per month +$0.02 per additional million CPU milliseconds", and Workers Logs with 20 million log events a month included and 7 days of retention: https://developers.cloudflare.com/workers/platform/pricing/
- Durable Objects pricing (modified 2026-11-13): requests "1 million / month, + $0.15/million", including alarm invocations; rows written "First 50 million / month included + $1.00 / million rows"; "Durable Objects that are idle and eligible for hibernation are not billed for duration": https://developers.cloudflare.com/durable-objects/platform/pricing/
- Rate limiting rules (modified 2026-08-25): on the Free plan, "Number of rules" 1, "Counting periods" 10 s, "Mitigation timeout periods" 10 s, and the counting characteristic "IP", the client's Internet Protocol (IP) address: https://developers.cloudflare.com/waf/rate-limiting-rules/
- Rate limiting binding (modified 2026-11-12): the period "Must be either `10` or `60`"; "Rate limits are approximate and apply separately in each Cloudflare location"; for one strict limit, "implement a rate limiter with Durable Objects": https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- Workers Logs (modified 2026-11-30): an invocation log "contains details such as the Request, Response, and related metadata", a fetch's message is its method and URL, "Invocation logs can be disabled in wrangler by adding the `invocation_logs = false` configuration", and the maximum retention is 7 days: https://developers.cloudflare.com/workers/observability/logs/workers-logs/

GitHub's OpenID Connect discovery document, fetched 2026-12-01, lists `"id_token_signing_alg_values_supported":["RS256"]` and the `jwks_uri` `https://token.actions.githubusercontent.com/.well-known/jwks`: https://token.actions.githubusercontent.com/.well-known/openid-configuration

GitHub's OpenID Connect reference, read 2026-12-01: the issuer is `https://token.actions.githubusercontent.com`, a custom audience is set with `core.getIDToken(audience)`, `exp` "Identifies the expiry time of the JWT [JSON Web Token]", `iat` is "The time when the JWT was issued", and `repository_id` is "The ID of the repository from where the workflow is running": https://docs.github.com/en/actions/reference/security/oidc

The owner's answers to Q7 to Q10 and Q15, CP2's ruling lead-cp2-4, CP4's ruling lead-cp4-1, and decisions D7, D11, D12, and D19 are in `.context/plans/production/plan.md`, sections 3 and 6, and in the production board's log.
`node_modules/wrangler/config-schema.json` in Wrangler 4.116.0 lists `invocation_logs`.
