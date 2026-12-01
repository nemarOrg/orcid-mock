# Architecture Decision Record (ADR) 0022: A release publishes when its tag is pushed

**Status:** accepted; amends [ADR 0005](0005-distribution-and-release.md) and [ADR 0010](0010-npm-trusted-publishing.md)
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service releases through its Release workflow, whose `npm` and `pypi` jobs run in the `release` and `pypi` environments.
On 2026-11-30 the owner told the manager, "we need to make it automatic."
That evening the required reviewer of the `release` environment was removed, so a pushed tag now runs the release through to the end without a pause.
Read back that day, the `release` environment has one protection rule, `branch_policy`, which limits its deployments to tags `v*.*.*`, and it holds no secret.
The `pypi` environment never had a reviewer, its only protection rule is `branch_policy` as well, and it holds no secret either.
The release's gates are therefore the tag ruleset `release tags`, which restricts the creation, update, and deletion of tags `v*.*.*` and lets only the repository admin role bypass it, and the tag-only deployment policies of the `release` and `pypi` environments, which keep the publishing jobs to runs from those tags.
[ADR 0005](0005-distribution-and-release.md) records a required reviewer on the `release` environment, and [ADR 0010](0010-npm-trusted-publishing.md) asks that reviewer once before the npm publish; both were true when they were accepted.

## Decision

The `release` environment has no required reviewer; its tag-only deployment policy is kept as a gate, and it holds no secret.
A pushed `v*.*.*` tag publishes the image, both npm packages, the Python package, the binaries, and the floating tags without waiting for anyone.
Who may push a release tag is governed by the tag ruleset.

## Consequences

- A release needs no one at the keyboard after its tag is pushed.
- A mistaken tag publishes at once, so the review and dry run of the release-cut pull request are the last checks, and a bad version is fixed forward with a later version, never unpublished.
- Trusted publishing still binds npm and the Python Package Index (PyPI) to `release.yml` in this repository and to the `release` and `pypi` environments, which deploy only from `v*.*.*` tags, so no other workflow or ref can publish either package.

## Alternatives considered

- **Keep the required reviewer:** the owner chose automatic releases, so a reviewer would only add a wait to every release.
- **A wait timer instead:** it delays every release and protects no more than the tag ruleset already does.

## Receipts

- `RELEASING.md`, "Cutting a release", step 4, and the owner checklist, items 4, 5, 8, and 11.
- The protection rules of the `release` and `pypi` environments, read back on 2026-11-30: `branch_policy` only, with the tag `v*.*.*` as the `release` environment's only deployment policy.
- The `release tags` ruleset: active, for tags `v*.*.*`, restricting creation, update, and deletion, with a bypass for the repository admin role only.
- Release run 46572611182, which released `v1.0.0` from `28fc04f`.
