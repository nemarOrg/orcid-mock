# Architecture Decision Record (ADR) 0027: Hosted deploys without approval

**Status:** accepted; amends [ADR 0015](0015-hosted-policy.md) and [ADR 0026](0026-hosted-secrets-infisical.md); amended by [ADR 0029](0029-no-required-approval-on-main.md): the owner's decision of 2026-12-03, recorded as QM1 in the production plan, dropped the required approval and the machine account, and staging lost its reviewer that day without them.
**Date:** 2026-12-02
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode (path 4) of this mock of the Open Researcher and Contributor ID (ORCID) service deploys two Cloudflare Workers from `.github/workflows/deploy-hosted.yml`, through the GitHub environments `hosted-staging` and `hosted-production`.
[ADR 0015](0015-hosted-policy.md) put a required reviewer on each, and [ADR 0026](0026-hosted-secrets-infisical.md) made that approval part of what guards the deploy values in Infisical: one machine identity reads both environments' Cloudflare tokens, so an approved staging job can read production's.
The workflow's gate, a job with no environment and no secret, refused any environment without a required reviewer.
Releases already publish without an approval ([ADR 0022](0022-release-without-approval.md)).

On 2026-12-02 the owner answered question Q16 of the production plan "Both": both hosted environments should deploy without anyone's approval.
Advisor consult 5 found production's change sound now, and staging's sound only once staging deploys from `main` alone and `main` requires an approval.
In the open questions OQ1 to OQ3 that followed, the owner kept one Infisical project and one identity (OQ1), chose one required approval on every pull request into `main` (OQ2), and kept the two GitHub Apps that hold administration write on every repository (OQ3).
The owner also said that every admin account and app is the owner's own, so the residuals below are stated, not countered with more controls.

The same consult found (its finding F5, High) that Wrangler 4 loads `.env`, `.env.local`, `.env.<environment>`, and `.env.<environment>.local` from its working directory for every command.
A committed `.env` holding `CLOUDFLARE_API_BASE_URL`, or `HTTPS_PROXY` with `NODE_TLS_REJECT_UNAUTHORIZED=0`, would send a deploy's token elsewhere, and nothing in the workflow had to change for that to happen.

## Decision

**Both environments deploy without approval, in two phases.**
A pushed release tag `vX.Y.Z` deploys production once that tag's Release run has passed; a hand dispatch from `main` deploys staging.
Production loses its reviewer in step C9, before `v1.2.0`'s tag.
Staging loses its reviewer in step C19, after Epic C merges and after `main` requires one approval on every pull request, with the manager working from a machine account with the write role.
Staging stays a hand dispatch: nothing deploys it on a push to `main`.

**The gate accepts an environment without a reviewer, but only in these shapes.**
Both environments need a branch policy, custom deployment policies, and administrators' bypass off.
`hosted-production` needs policies exactly `tag:v*.*.*`; a required reviewer is allowed but not required.
`hosted-staging` needs either policies exactly `branch:main`, with or without a required reviewer, or policies exactly `branch:main` and `branch:feature/issue-137-epic-hosted` with a required reviewer.
The second form is today's setting, kept until C19 removes the Epic C branch.

**What replaces production's reviewer.**
The gate's existing checks: the tag's commit is a first-parent commit of `main`, the tag equals `package.json`'s version, and it is the highest stable tag.
A new gate check for production: an active tag ruleset whose `conditions.ref_name.include` holds `refs/tags/v*.*.*`, with nothing excluded, and whose rules include `creation`, `update`, and `deletion`;
where GitHub shows its bypass list, that list may name the repository admin role alone;
the gate logs only its name, enforcement, and rule types, and a production dry run reports it as a notice.
A new job, with no environment and only `actions: read` and `contents: read`, that waits for `release.yml`'s push run of the tag's commit, polling once a minute for at most 120 minutes, and fails unless the latest such run has concluded `success`, at once on a client error, and after 10 minutes when no such run exists;
the production job needs both the gate and this job, so a dispatch on the tag passes only once its Release run has passed.
The production job's first step checks again, before any Infisical login, that the tag is still the highest stable tag, so neither the wait, the queue, nor a re-run of failed jobs, which skips the gate, lets an older tag deploy over a newer one.
The person who pushes the release tag is production's only human gate: the ruleset admits the repository admin role alone, so after C19, with the manager on a write role, release tags are the owner's to push.
Each check runs its comparison on fixed documents first, so a broken comparison refuses every deploy.

**No `.env` file reaches Wrangler.**
Every Wrangler command in the workflow passes `--env-file` naming an empty file the step creates under `RUNNER_TEMP`, which in Wrangler 4.168.0 replaces the default list of `.env` files rather than adding to it; the gate refuses a run while any tracked file's base name is `.env` or starts with `.env.`.
The owner's `wrangler secret put` commands in `RELEASING.md` pass the same flag with an empty file of the owner's.

**What the reviewers were.**
Each environment listed two reviewers, any one of whom could approve, and self-review was allowed, so a reviewer was one approval by whoever started the run, not a second person (the consult's finding F7).

**The accepted residuals**, stated once, the owner having said that every admin account and app is the owner's own:

- The one identity reads both tokens, so an unapproved staging job can read production's token and deploy production, or bind its Worker to any storage on the shared Cloudflare account.
- What staging runs is therefore guarded by `main`'s pull-request rule (one approval and the required checks) and by GitHub's deployment policies.
- The Epic C branch is unprotected until C19 removes it from staging's policies; until then staging keeps its reviewer.
- Two GitHub Apps with administration write on every repository can edit environments and rulesets.
- A tag deploys production with no check for each deploy after the release cut's review.
- The gate runs inside the workflow it guards, so it is defense in depth, not a barrier.
- The run's read token is given no ruleset bypass list, so the gate cannot check who may bypass the tag ruleset and relies on its admin-only bypass ([ADR 0022](0022-release-without-approval.md)).

**Hardening considered and not adopted**, kept as optional notes:
two identities and two Infisical projects;
a `CODEOWNERS` file with code-owner review;
required checks pinned to the GitHub Actions app;
organization two-factor authentication, and the setting that requires actions pinned by commit hash;
narrowing the identity's tag and workflow claims;
and a monthly reading of Cloudflare's audit log against GitHub's deployment history.

## Consequences

- A release reaches production with no one at the keyboard, and only after its own Release run has passed; a failed release run stops the deploy; once the release's failed jobs pass on a re-run, a fresh dispatch on the tag, or a re-run of all the deploy run's jobs, deploys it, never a re-run of its failed jobs alone.
- A tag's deploy job holds its runner for up to 120 minutes while the Release run finishes.
- Staging deploys at the owner's or the manager's dispatch from `main`, whose pull-request rule becomes what guards both deploy tokens.
- A repository that tracks a `.env` file cannot deploy, and a `.env` file an earlier step writes is never read by Wrangler.
- The gate refuses an environment whose reviewer was removed before its policies allow it: staging without a reviewer while it still admits the Epic C branch.
- Infisical and Cloudflare do not change.

## Alternatives considered

- **Keep the reviewers:** each was one approval by whoever started the run (F7), so it added a wait and no second person; the owner chose automatic deploys.
- **A wait timer:** it delays every deploy and protects no more than the tag ruleset and the Release-run check.
- **A `workflow_run` trigger on the Release workflow's completion:** its job runs on the default branch, which `hosted-production`'s tag-only policy refuses, so production could not deploy from it.

## Receipts

- Wrangler 4.168.0 (`cloudflare/workers-sdk`, tag `wrangler@4.168.0`): `packages/wrangler/src/index.ts`, lines 623 to 629 (the global flag `env-file`) and 698 to 708 (`args["env-file"] ?? getDefaultEnvFiles(args.env)`, then `process.env = loadDotEnv(...)`), and `packages/dev-helpers/src/dot-env.ts`, lines 57 to 65 (the default list).
  Run locally on 2026-12-02 against a planted `.env` naming a local address and a made-up token, `wrangler whoami` sent that token to the local address, and with `--env-file` naming an empty file it sent nothing and reported no login.
- The `release tags` ruleset, read 2026-12-02: active, for `refs/tags/v*.*.*`, with the rules `creation`, `update`, and `deletion`.
- `release.yml`'s run for `v1.1.0`'s commit, found by `GET /repos/nemarOrg/orcid-mock/actions/workflows/release.yml/runs?event=push&head_sha=...`: one run, completed, `success`.
- GitHub's documentation of `workflow_run`, which runs the triggered workflow from the default branch: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run
- The owner's answers Q16 and OQ1 to OQ3, advisor consult 5 (findings F5 and F7), the lead's rulings lead-ad-1 and lead-ad-2 of 2026-12-02, and decision D20 are in `.context/plans/production/plan.md` and the production board's log.
