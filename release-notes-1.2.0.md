Upgrading: https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/README.md#upgrading-to-120

orcid-mock 1.2.0 adds the hosted service (path 4), users at deploy time for the self-hosted Worker (path 3), and that Worker as a package export. The binaries and the image are smaller. orcid-mock is a mock of the Open Researcher and Contributor ID (ORCID) service, for tests.

## Fidelity corrections

None. The OAuth, OpenID Connect, and record answers to a well-formed request are those of 1.1.0, apart from the sign-in page and the `HEAD` and `Connection` headers below; the admin API and the users file also refuse very large put-codes.

## Defect fix

- A put-code above 2^52 (4503599627370496) is refused, in a users file and in the admin API (#223). 1.1.0 accepted one up to 2^53 - 1, but near the end of that range it assigned the same put-code twice, and adding a user could hang the server. A value just above 2^52 did work and is refused too; ORCID's own are far smaller. Refusing a value that an earlier version accepted but could not serve safely is a defect fix, which may come in a minor version ([ADR 0031](https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/.context/decisions/0031-put-code-maximum.md)).

## New

- **Hosted service.** A GitHub Actions job creates a tenant of its own with one `POST /tenants` at `https://hosted.orcid-mock.dev`, with nothing to install and no secret to keep. It opens with the production deploy that follows this release. Only GitHub owners on its allowlist create tenants; to ask for one to be listed, open an issue. Its limits and terms are in [Architecture Decision Record (ADR) 0015](https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/.context/decisions/0015-hosted-policy.md), and on its policy page, https://hosted.orcid-mock.dev/policy; they may change without notice ([`SECURITY.md`, "Hosted service"](https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/SECURITY.md#hosted-service)) and are not part of the versioned public surface (#177, #183, #185).
- **`BASELINE_JSON`**, an optional secret of the self-hosted Worker: a users file, clients included, loaded at deploy time and again only when it changes ([ADR 0030](https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/.context/decisions/0030-deploy-time-baseline.md), #223). An earlier Worker ignores it, so deploy from `v1.2.0` or later.
- **`orcid-mock/worker`**, the self-hosted Worker as a package export, for a Wrangler project of your own (ADR 0030, #223). A TypeScript project needs `"moduleResolution": "bundler"`, without `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, and `erasableSyntaxOnly`.
- `createMockApp` takes `fixtureLimits` (#151) and `redirectInterstitial` (ADR 0025, #160), both off by default, and `orcid-mock/bootstrap` also exports `FixtureLimitError`, which the store throws when a write would pass a limit (#151).

## orcid-mock choices

- The sign-in page opens with a banner that says it is a test service and not ORCID, and is sent with `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff` (#163).
- In the hosted service alone, a sign-in that redirects to another machine shows a page with one link instead of redirecting at once ([ADR 0025](https://github.com/nemarOrg/orcid-mock/blob/v1.2.0/.context/decisions/0025-hosted-redirect-interstitial.md), #160).

## Runtime and downloads

The binaries and the image now run on Bun 1.5.0 (#228). These also apply to the npm package under Bun 1.5.0; under Bun 1.4, which it still supports, it answers as 1.1.0 did. What the runtime answers to a malformed request, before orcid-mock sees it, is not part of the versioned public surface.

- A request with two `Host` headers is a bare `400` on every route; the admin API answered `403 forbidden_host`, and other routes served it.
- An unknown request method is a `501`; the connection closed with no answer before.
- A `HEAD` answer no longer carries a wrong `Content-Length: 0`, on any route that sent one, and carries a `Date`; `Connection: close` is sent back when asked for.

Downloads: a binary is 72 to 94 MB (89 to 116 MB in 1.1.0), and the image about 52 MB compressed (62 MB). They no longer contain Bun's own command line, so `BUN_BE_BUN=1` does not turn a binary into `bun`.

Dependencies: hono 4.13.27 and jose 6.3.1 (#161, #221).

## What's changed
* docs: production plan at CP2 and CP4 by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/147
* chore: bump manual pins and drop two release warnings by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/148
* docs: state the 1.1.0 Worker surface, bounds, and refusals by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/149
* docs: hosted policy (ADR 0015) and threat model draft by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/150
* feat: hosted tenant router, creation, renewal, and operations by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/151
* feat: hosted creation quotas and request budgets by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/152
* Deploy workflows, staging, and the hosted conformance probe by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/153
* docs: hosted security review, threat model, and policy page by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/154
* chore: clear High dev advisories and bump hono and Biome by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/161
* feat: hosted-only redirect interstitial (ADR 0025) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/160
* Create hosted tenants by owner allowlist (C10, ADR 0024) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/162
* Hosted hardening from the security review's lows (C13) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/163
* Let a hosted tenant delete itself; probe cleans up (C12) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/164
* Write the self-delete tombstone first (C14) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/166
* Read hosted deploy credentials from Infisical (C15) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/168
* docs: hosted deploy values in per-environment Infisical projects by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/170
* docs: one Infisical deploy project and identity (C17) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/172
* Hosted deploys without approval, the .env fix, ADR 0027 (C18) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/176
* docs: seam fixes for path 4, the identity, and C19 (C20) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/179
* Epic C: hosted multi-tenant mode (path 4) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/177
* Static landing page at the hosted root, ADR 0028 (C21) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/183
* fix: hosted Worker refuses an http base URL by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/185
* docs: no required approval on main (QM1, ADR 0029) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/187
* fix: staging deploys from main alone (C24) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/189
* chore: dependency updates before 1.2.0 (A5.10) by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/221
* feat: configure the self-hosted Worker at deploy time by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/223
* chore: move the pinned Bun to 1.5.0 by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/228
* chore: release 1.2.0 by @neuromechanist in https://github.com/nemarOrg/orcid-mock/pull/229


**Full Changelog**: https://github.com/nemarOrg/orcid-mock/compare/v1.1.0...v1.2.0
