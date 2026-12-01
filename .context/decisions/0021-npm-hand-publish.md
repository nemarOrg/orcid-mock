# Architecture Decision Record (ADR) 0021: The one-time hand publish through the npm command line

**Status:** accepted; amends [ADR 0010](0010-npm-trusted-publishing.md)
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service publishes two npm packages, `orcid-mock` and `orcid-mock-testing` ([ADR 0018](0018-unscoped-npm-names.md)), through npm trusted publishing in the Release workflow's `npm` job ([ADR 0010](0010-npm-trusted-publishing.md)).
npm offers no trusted publisher for a package that does not exist yet (the owner's check of 2026-11-29, step A2.1 of the production plan), so each package's first version has to be published by hand.
ADR 0010 planned that hand publish with `bun publish` and interactive two-factor authentication (2FA), and said that everything other than the `npm` job stays Bun.
On 2026-11-30 the first version, `1.0.0-rc.1`, was instead published with the npm command line: `npm login --auth-type=web`, then `npm publish` of the tarballs from the release dry run of the release-cut commit, under `script` with `--auth-type=web`, then `npm logout`, with no access token (decision D18 of the production plan; `RELEASING.md`, owner checklist item 4).
`bun publish` needs an access token, and npm's web login needs none.

## Decision

The npm command line runs in two places: the Release workflow's `npm` job, as ADR 0010 says, and once by hand for a package's first version, by the owner, through npm's web login with no token.
Nothing else in ADR 0010 changes.

## Consequences

- A new npm package of this project is created the same way, by the owner, following `RELEASING.md` (owner checklist item 4).
- No npm token exists anywhere: the hand publish uses only the login session, which `npm logout` revokes, and the `npm` job uses its OpenID Connect (OIDC) identity.
- The hand-published `1.0.0-rc.1` has no provenance attestation; `scripts/npm-tags.ts` already treats a version without one as created by hand and leaves `next` alone for it.
- Any other use of the npm command line still needs its own ADR, as ADR 0010 says.

## Alternatives considered

- **`bun publish` with a short-lived granular token:** it needs a token that can create packages, which decision D18 withdrew.
- **A token-based `npm publish` with `--otp`:** it needs a session from `npm login` and a current one-time code for each package; it stays in `RELEASING.md` as the fallback when the web route fails.

## Receipts

- `RELEASING.md`, owner checklist for `1.0.0`, item 4: the hand publish's commands, which worked on 2026-11-30.
- The production plan's decision D18 (`.context/plans/production/plan.md`): no npm token is created for the hand publish.
- npm's trusted publishing documentation: https://docs.npmjs.com/trusted-publishers
- [ADR 0010](0010-npm-trusted-publishing.md), section "Decision", the paragraph on a package created by hand.
