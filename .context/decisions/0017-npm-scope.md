# Architecture Decision Record (ADR) 0017: npm scope `@nemar-org`

**Status:** superseded by [ADR 0018](0018-unscoped-npm-names.md); amends [ADR 0005](0005-distribution-and-release.md), [ADR 0008](0008-client-helpers.md), and [ADR 0010](0010-npm-trusted-publishing.md)
**Date:** 2026-11-29
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service ships two npm packages: the server and the Node helper.
ADRs 0005, 0008, and 0010 named them `@nemarorg/orcid-mock` and `@nemarorg/orcid-mock-testing`, after the GitHub organization `nemarOrg` as the image path `ghcr.io/nemarorg/orcid-mock` lowercases it.
No npm account or organization `nemarorg` exists, and nothing was ever published under that scope.
The npm account `nemar-org` already publishes nemar-cli through trusted publishing.
Neither package is published yet, so a rename before the first release candidate breaks no user.

## Decision

The packages are `@nemar-org/orcid-mock` and `@nemar-org/orcid-mock-testing`, under the scope of the npm account `nemar-org`, so `bun pm pack` names their tarballs `nemar-org-orcid-mock-VERSION.tgz` and `nemar-org-orcid-mock-testing-VERSION.tgz`.
The GitHub organization `nemarOrg`, the repository, the image `ghcr.io/nemarorg/orcid-mock`, the Action `nemarOrg/orcid-mock`, and the Python Package Index (PyPI) project `orcid-mock-testing` keep their names.
The package names are part of the public surface that `1.0.0` freezes.
ADRs 0005, 0008, and 0010 keep their text, and their status lines point here.

## Consequences

The npm scope is spelled differently from the GitHub organization and the image path, so documentation names each in full and never derives one from another.
The packages share an npm account with nemar-cli, so any granular token for the one-time hand publish (`RELEASING.md`, owner checklist item 4) is limited to the `@nemar-org` scope and never covers all of that account's packages; on the route through `npm login`, whose session token covers the whole account, the session is ended with `npm logout` right after the publish, which revokes that token.
Each package gets its own trusted publisher and its own "Require two-factor authentication and disallow tokens", set on its own settings page.

## Alternatives considered

- **An npm organization `nemarorg`, created to match the image path:** rejected by the owner on 2026-11-29, because it is a second npm identity to secure with two-factor authentication and trusted publishers, while `nemar-org` already holds nemar-cli's; until then, anyone could have registered it.
- **Unscoped names:** `orcid-mock` is free on npm (read 2026-11-29), but nothing ties an unscoped name to the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR), and anyone can publish a look-alike beside it, while only `nemar-org` can publish under its scope.

## Receipts

- On 2026-11-29, `curl -s https://registry.npmjs.org/-/user/nemar-org/package` printed `{"nemar-cli":"write"}`, and `curl -s https://registry.npmjs.org/-/org/nemarorg/package` printed `{"error":"Scope not found"}`; `@nemar-org/orcid-mock`, `@nemar-org/orcid-mock-testing`, unscoped `orcid-mock`, and PyPI's `orcid-mock-testing` all answered 404.
- The owner's answer on issue #75 of 2026-11-29, as recorded in the production board's decision log, chose the scope `@nemar-org`.
- Pull request #109 settles this ADR; its release dry run [46333984187](https://github.com/nemarOrg/orcid-mock/actions/runs/46333984187) uploaded the artifacts `server-dist` and `node-dist`, carrying `nemar-org-orcid-mock-1.0.0-rc.1.tgz` and `nemar-org-orcid-mock-testing-1.0.0-rc.1.tgz`.
