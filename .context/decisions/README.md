# Architecture Decision Records

Architecture Decision Records (ADRs) capture significant decisions that shape the project: choice of stack, structural patterns, trade-offs accepted, alternatives rejected.
The project is orcid-mock, an ephemeral mock of the Open Researcher and Contributor ID (ORCID) service.
Tuck them all in here so they are easy to find later.

## Convention

- One file per decision: `NNNN-short-kebab-title.md`, zero-padded to four digits.
- `0000-template.md` is the template; copy it to start a new ADR, and expand the title to `# Architecture Decision Record (ADR) NNNN: Short decision title` so the abbreviation is spelled out where it is first used.
  Do not edit `0000-template.md` itself.
- Number sequentially: a new ADR takes the number after the highest one in the index below.
- Status flows `proposed` -> `accepted` -> (later) `superseded by ADR NNNN`.
  Never delete an ADR; supersede it.
- A later ADR that changes part of an accepted one is named in the earlier one's status line (`accepted; amended by ADR NNNN`), with one sentence on what changed.
- Keep each ADR short.
  If it grows past two screens, you are probably writing a design doc, not a decision.

## When to write an ADR

Write one when a decision:
- Will be hard or expensive to reverse.
- Cuts off other reasonable paths a future contributor might wonder about.
- Has been argued about more than once.
- Embeds a constraint (legal, performance, schedule) that is not obvious from the code.

Do not write one for routine choices that are obvious from reading the code.

## Index

Add new entries here as you create ADRs:

- [ADR 0001](0001-build-in-bun-on-a-portable-fetch-layer.md): build the mock in Bun on a portable fetch layer, in memory
- [ADR 0002](0002-portable-layer.md): the portable layer's Web-APIs-only rule, its enforcement gates, and all state in the Store (amended by ADR 0023)
- [ADR 0003](0003-fixture-schema-and-id-minting.md): Zod as the fixture schema source, the generated JSON Schema, and the `0009-9` mint block (amended by ADR 0016)
- [ADR 0004](0004-oauth-surface-and-orcid-mock-choices.md): the OAuth surface, fragment error redirects, passwordless sign-in, redirect matching, lifetimes, and revoke edge cases (amended by ADR 0012 and ADR 0025)
- [ADR 0005](0005-distribution-and-release.md): four channels at one version, distroless image, cross-compiled binaries, release order, forward-only floating tags, and `bun publish` without provenance (amended by ADR 0008, ADR 0010, ADR 0011, ADR 0017, ADR 0018, and ADR 0022)
- [ADR 0006](0006-openid-connect-choices.md): the OpenID Connect choices: the 24-hour ID token, ORCID's cross-domain filter, the userinfo scope and token sources, the advertised implicit flow, and the signing key
- [ADR 0007](0007-record-api-fidelity-and-deviations.md): the record API's JSON-only 406 for Extensible Markup Language (XML), URIs from `PUBLIC_BASE_URL`, the limited view, ordering from source, and minimal normalization (amended by ADR 0009)
- [ADR 0008](0008-client-helpers.md): the Node and Python client helpers, released in lockstep with the server, the start rules, `ORCID_MOCK_URL`, compiled JavaScript for the Node helper, and proxy variables ignored (amended by ADR 0009, ADR 0014, ADR 0017, and ADR 0018)
- [ADR 0009](0009-admin-changes-and-live-state.md): the admin API's `Origin` and `Host` guard, and what admin changes do to live state: delete revokes, replace keeps tokens, lock and deactivate stop exchanges and refresh, and a client that loses membership loses limited reads (amended by ADR 0014)
- [ADR 0010](0010-npm-trusted-publishing.md): npm trusted publishing through the npm command line, in the Release workflow's `npm` job only, of tarballs Bun packed, with npm installed at an exact version and integrity, dist-tags (`latest`, `next`, `maint-`, `pre-`) chosen so `latest` and `next` only move forward, and a one-time hand publish only if npm cannot take a trusted publisher first (amends ADR 0005) (amended by ADR 0017, ADR 0018, ADR 0021, and ADR 0022)
- [ADR 0011](0011-cloudflare-durable-objects-hosting.md): the Worker modes on Cloudflare with SQLite-backed Durable Objects, one object per tenant, the self-hosted mode as tenancy off with one object named `default`, the current Wrangler 4 for deploys and the pinned one for tests, and the revisit trigger at checkpoint CP2
- [ADR 0012](0012-durable-object-store.md): `DurableObjectStore` on the object's SQLite storage: the tables, JSON records read tolerantly, forward-only migrations keyed by `schema_version`, one transaction per check-then-write, and the frozen class name `OrcidMockTenant`
- [ADR 0013](0013-tenancy-and-issuer-urls.md): both Worker entries strip the path of `PUBLIC_BASE_URL`, tenancy by a `/t/{id}` prefix after it, tenant ids whose keyed-hash tag is checked before any object is addressed, 404 without a write for an expired tenant, and the cookie path as hygiene (amended by ADR 0015)
- [ADR 0014](0014-admin-token-baseline-and-body-cap.md): the optional admin bearer token (`ADMIN_TOKEN`, `--admin-token-file`) enforced in a `fetch` wrapper before Hono's router and required by the Worker entries, `PUT /__admin/baseline`, and the request-body cap in the portable layer (amended by ADR 0030)
- [ADR 0015](0015-hosted-policy.md): the hosted service's policy: tenants created by GitHub Actions OpenID Connect tokens, 24 hours renewable to 7 days, creation quotas (10 an hour per repository, 300 a day, 100 live), per-tenant limits below ADR 0016's, operator endpoints and two kill switches, logging without tokens or bodies, and the lab organization's shared Cloudflare account on Workers Paid with narrow, expiring deploy tokens and required reviewers (amends ADR 0013 and ADR 0016) (amended by ADR 0024, ADR 0026, ADR 0027, and ADR 0028)
- [ADR 0016](0016-fixture-size-limits.md): fixture size limits, at most 5,000 JSON values per user or client, counted before Zod parses it, and at most 100 issues per validation (amends ADR 0003) (amended by ADR 0015 and ADR 0031)
- [ADR 0017](0017-npm-scope.md): the npm scope `@nemar-org` for both npm packages, the scope of the npm account that publishes nemar-cli, with the GitHub organization, the image, the Action, and the Python package unchanged (amends ADR 0005, ADR 0008, and ADR 0010) (superseded by ADR 0018)
- [ADR 0018](0018-unscoped-npm-names.md): the unscoped npm names `orcid-mock` and `orcid-mock-testing`, as nemar-cli is published, in place of the scope of ADR 0017, with the GitHub organization, the image, the Action, and the Python package unchanged (supersedes ADR 0017) (amends ADR 0005, ADR 0008, and ADR 0010)
- [ADR 0019](0019-token-reply-key-order.md): token replies in the key order of ORCID's authorization server, observed since April 2026, with no `refresh_token` for client credentials and the unobserved places inferred from the same order (amended by ADR 0020)
- [ADR 0020](0020-client-credentials-orcid.md): the client-credentials reply's `orcid` is the empty string, as ORCID's sandbox answered on 2026-11-30, while the token record's stays null (amends ADR 0019)
- [ADR 0021](0021-npm-hand-publish.md): the owner's npm commands through the web login, with no token: a new package's first publish (in place of `bun publish`), a deprecation such as `0.0.0-stage`, and a dist-tag move the `npm` job prints (amends ADR 0010)
- [ADR 0022](0022-release-without-approval.md): a pushed `v*.*.*` tag publishes a release with no approval, gated by the tag ruleset and the `release` environment's tag-only policy (amends ADR 0005 and ADR 0010)
- [ADR 0023](0023-hosted-entry-runtime-import.md): `src/hosted.ts` alone imports `cloudflare:workers`, so its two Durable Object classes can take remote procedure calls; it only delegates, and everything under `src/hosted/` stays Web APIs only and under the tripwire (amends ADR 0002)
- [ADR 0024](0024-creation-allowlist.md): hosted creation by owner allowlist: a token's `repository_owner_id` must be in `ALLOWED_OWNER_IDS` (`nemarOrg` at launch, others on request by issue), each owner within 20 live tenants and 60 creations a day, the burst guard keyed by owner, a reserved pool of 2 live and 8 a day for the probe's workflow on `main`, renewal that rechecks the owner, and bulk deletion by owner or creator (amends ADR 0015)
- [ADR 0025](0025-hosted-redirect-interstitial.md): in the hosted mode alone, behind `createMockApp`'s `redirectInterstitial`, a page with no script and one link in place of any redirect of `/oauth/authorize` to a host that is not loopback, `.localhost`, or `.test`, where ORCID redirects at once (amends ADR 0004)
- [ADR 0026](0026-hosted-secrets-infisical.md): hosted secrets in Infisical: each hosted deploy job logs in, with its GitHub Actions OpenID Connect token, as the one machine identity `orcid-mock`, a Viewer of the Infisical project `orcid-mock-hosted`, which serves both environments, and reads its Cloudflare token and account id in one step, with no third-party action and no secret in GitHub; Infisical is the source of record of the Worker secrets, and the deploy tokens last one year (amends ADR 0015) (amended by ADR 0027)
- [ADR 0027](0027-hosted-deploys-without-approval.md): hosted deploys without approval: a pushed release tag deploys production once its Release run has passed, a hand dispatch from `main` deploys staging, the gate accepts an environment without a reviewer only with its exact policies (production after C9, staging after C19), checks the tag ruleset and waits for the Release run, and no Wrangler run reads a `.env` file; the residuals are stated once (amends ADR 0015 and ADR 0026) (amended by ADR 0029)
- [ADR 0028](0028-hosted-landing-page.md): a static landing page at `/` of the hosted service, from 1.2.0: what the service is, the tenant snippet with the service's own address, how an owner asks to be listed, and links to the policy, the README, and the repository; no script or form, the policy page's headers, answered before the kill switches with no limiter, and still no page where people create anything (amends ADR 0015)
- [ADR 0029](0029-no-required-approval-on-main.md): no required approval on `main` and no machine account, with the manager working through the owner's admin credential, release tags pushed by the owner or at the owner's request, and the required checks as the gate (amends ADR 0027)
- [ADR 0030](0030-deploy-time-baseline.md): `BASELINE_JSON`, the self-hosted Worker's users file at deploy time, loaded when its digest changes and only then, kept behind an admin upload until the binding changes, left in place when the binding is removed, and never shown when refused; and the entry exported as `orcid-mock/worker` (amends ADR 0014)
- [ADR 0031](0031-put-code-maximum.md): a given put-code is at most 2^52, because near 2^53 the mock assigned one twice or hung, and refusing a value that an earlier version accepted but could not serve safely is a defect fix, allowed in a minor version and called out in the release notes (amends ADR 0016)

- ADR 0000 - template (do not edit)
