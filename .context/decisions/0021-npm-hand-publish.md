# Architecture Decision Record (ADR) 0021: The owner's npm commands through the web login

**Status:** accepted; amends [ADR 0010](0010-npm-trusted-publishing.md)
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service publishes two npm packages, `orcid-mock` and `orcid-mock-testing` ([ADR 0018](0018-unscoped-npm-names.md)), through npm trusted publishing in the Release workflow's `npm` job ([ADR 0010](0010-npm-trusted-publishing.md)).
npm offers no trusted publisher for a package that does not exist yet (the owner's check of 2026-11-29, step A2.1 of the production plan), so each package's first version has to be published by hand.
ADR 0010 planned that hand publish with `bun publish` and interactive two-factor authentication (2FA), and said that everything other than the `npm` job stays Bun.
On 2026-11-30 the first version, `1.0.0-rc.1`, was instead published with the npm command line: `npm login --auth-type=web`, then `npm publish` of the tarballs from the release dry run of the release-cut commit, under `script` with `--auth-type=web`, then `npm logout`, with no access token (decision D18 of the production plan; `RELEASING.md`, owner checklist item 4).
`bun publish` needs an access token, and npm's web login needs none.
The same records also leave two other npm commands to the owner, for which Bun has no command:
deprecating npm's holding version `0.0.0-stage`, which stays in each packument as an installable placeholder after a new package's staged release clears,
and the `npm dist-tag add` that the `npm` job prints in a notice when it cannot move `next` itself (`RELEASING.md`, "npm dist-tags"; risk R22 of the production plan).

## Decision

The npm command line runs in two places: the Release workflow's `npm` job, as ADR 0010 says, and the owner's terminal, through npm's web login (`npm login --auth-type=web`, then `npm logout`) with no access token, for exactly three kinds of upkeep:

- a new package's first publish (`npm publish`);
- a deprecation, such as `npm deprecate NAME@0.0.0-stage "MESSAGE"`;
- the `npm dist-tag add` that the `npm` job's notice prints when it cannot move a tag itself.

Nothing else in ADR 0010 changes.

## Consequences

- A new npm package of this project is created the same way, by the owner, following `RELEASING.md` (owner checklist item 4), and the owner's by-hand upkeep needs no token.
- No npm token exists anywhere: the owner uses only the login session, which `npm logout` revokes, and the `npm` job uses its OpenID Connect (OIDC) identity.
- The hand-published `1.0.0-rc.1` has no provenance attestation; `scripts/npm-tags.ts` already treats a version without one as created by hand, leaves `next` alone for it, and prints the `npm dist-tag add` command instead.
- Any other use of the npm command line still needs its own ADR, as ADR 0010 says.

## Alternatives considered

- **`bun publish` with a short-lived granular token:** it needs a token that can create packages, which decision D18 withdrew, and it covers neither the deprecation nor the dist-tag move.
- **A token-based `npm publish` with `--otp`:** it needs a session from `npm login` and a current one-time code for each package; it stays in `RELEASING.md` as the fallback when the web route fails.

## Receipts

- `RELEASING.md`, owner checklist for `1.0.0`, item 4: the hand publish's commands, which worked on 2026-11-30, and the deprecation of `0.0.0-stage`.
- `RELEASING.md`, "npm dist-tags": the notice with the `npm dist-tag add` command for a version created by hand.
- The production plan's decision D18 (`.context/plans/production/plan.md`): no npm token is created for the hand publish.
- npm's trusted publishing documentation: https://docs.npmjs.com/trusted-publishers
- [ADR 0010](0010-npm-trusted-publishing.md), section "Decision", the paragraph on a package created by hand.
