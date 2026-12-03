# Architecture Decision Record (ADR) 0029: No required approval on main and no machine account

**Status:** accepted; amends [ADR 0027](0027-hosted-deploys-without-approval.md)
**Date:** 2026-12-03
**Owner:** Seyed Yahya Shirazi

## Context

[ADR 0027](0027-hosted-deploys-without-approval.md), written in step C18 of the production plan, planned that staging would lose its reviewer only after `main` required one approval on every pull request.
The manager would have worked from a machine account with the write role, because GitHub forbids approving one's own pull request.
That condition was the owner's answer to open question 2 (OQ2) of 2026-12-02.

On 2026-12-03 the owner decided, recorded as QM1 in the production plan, that `main` requires no approval and the manager has no machine account.
Continuous integration (CI) and the review panels stay the gate for every change.

The same day the owner completed steps 3 to 5 of step C19 of the production plan.
`hosted-staging` now admits `main` alone, with no required reviewer and administrators' bypass off, and the identity's `ref` claim is `refs/heads/main, refs/tags/v*`.
Both deploy tokens were rolled with the same policy and expiry, and staging deploy run 47064729875 and probe run 47064851802 passed with no approval.

## Decision

The `main` ruleset keeps zero required approvals, and its required checks stay.
The manager, the agent that runs the production plan under `.context/plans/production/runbook.md`, has no machine account and works through the owner's admin credential, under that runbook.
Release tags are pushed by the owner, or by the manager at the owner's request.

## Consequences

- A pull request into `main` merges once its required checks pass, with no one's approval.
- Staging stays a hand dispatch from `main` with no reviewer, and nothing deploys it on a push to `main`, as ADR 0027 decided.
- The owner's decision to tag is production's only human gate, because the tag ruleset admits the repository admin role alone; the manager pushes a tag only at the owner's request.

The accepted residuals are stated once here.

- Staging runs whatever merges into `main` once the required checks pass, and its deploy job can read production's token, because one identity reads both environments' deploy tokens (ADR 0027 and open question 1 (OQ1)); that token is therefore reachable from any code that so merges.
- The manager's credential can change environments and rulesets; only the manager's runbook stops that.
- The required checks are not pinned to a source app (advisor consult 5, finding F9, an optional note in ADR 0027).

## Alternatives considered

- **One approval with a machine account (OQ2):** every pull request into `main` would need an approving review from someone other than its author, so the manager would work from a machine account with the write role.
  The owner set it aside, because every pull request would wait for the owner.

## Receipts

- Live state, read on 2026-12-03: the `main` ruleset is active, with a pull-request rule that requires 0 approvals and a required-status-checks rule that names five checks; the `release tags` ruleset is active.
- Staging deploy run 47064729875 and probe run 47064851802, both on `main`, concluded `success`.
- The owner's decision QM1 and the lead's ruling lead-qm1-1, both of 2026-12-03, are recorded in `.context/plans/production/plan.md` and in card C23.
