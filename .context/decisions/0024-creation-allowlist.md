# Architecture Decision Record (ADR) 0024: Creation by owner allowlist

**Status:** accepted; amends [ADR 0015](0015-hosted-policy.md)
**Date:** 2026-12-01
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode of this mock of the Open Researcher and Contributor ID (ORCID) service let any GitHub Actions job create a tenant with a GitHub Actions OpenID Connect (OIDC) token: "Any repository may create" ([ADR 0015](0015-hosted-policy.md)).
The security review of step C4 found that anyone could then lock everyone else out (finding H1, High, which advisor consult 3 confirmed on 2026-12-01).
At 10 creations an hour per repository, 300 a day, and 100 live tenants in all, two repositories fill the 100 live places by about 05:00 Coordinated Universal Time (UTC), and ten do within an hour;
after that every creation answers `429` with the scope `live`, and ADR 0015's remedy, the operator deleting one actor's tenants, makes it worse, because each place taken again counts again.
Caps per owner and a deny list do not stop it, because GitHub organizations are free to make.
The same review found that the creation burst guard's one constant key lets one verified creator spend a location's 60 creations a minute (finding M1), which a check of the token's id (`jti`) cannot stop, because a running job can mint fresh tokens;
and that a renewal never rechecks who created the tenant (finding L2).
The owner answered on 2026-12-01 (QH1): listed owners only, `nemarOrg` at launch, others added on request by a GitHub issue; caps per owner; and a reserved pool for the uptime probe.

## Decision

**Who creates.**
A creation token must carry a decimal `repository_owner_id`, the id of the organization or user that owns the repository; without one, or with one that is not decimal, the creation answers `401`.
That owner must be in `ALLOWED_OWNER_IDS`, a Worker variable of decimal ids separated by commas, which the deploy passes from the GitHub environment variable `HOSTED_ALLOWED_OWNER_IDS`.
Any other owner gets `403 {"error":"owner_not_allowed","how_to_ask":...}`, where `how_to_ask` names the repository's issue tracker; an empty or missing variable allows no one, and a malformed one is refused like any malformed setting.
The check runs in the Worker isolate once the token is verified, and before any burst guard, quota, or tenant or limiter object; the refusal joins the isolate's refusal tally (`src/hosted/refusals.ts`), as `invalid_token` does, which reaches the directory at most once a minute per isolate (the lead's ruling lead-c10-1).
A maintainer adds an owner on request by an issue: a change to the environment variable and a deploy (`RELEASING.md`).

**The owner pseudonym.**
Owner ids are public, but no log line or registry row holds one: they hold the owner pseudonym, the hash-based message authentication code (HMAC) with Secure Hash Algorithm 256 (SHA-256) over the decimal id, in lowercase hexadecimal, under a key derived from `TENANT_ID_KEY` with the label `orcid-mock/v1/owner`, as ADR 0015 derives its two other keys.
The variable holds the raw ids, because a list of pseudonyms would empty at every rotation of `TENANT_ID_KEY`; they are public, and the deploy workflow's log shows them, but the Worker's logs never do.

**Caps.**
The creation burst guard, 60 a minute per location, is keyed by the owner pseudonym and spent only after the allowlist (M1), so one owner's flood cannot lock another out; a creation in the probe's pool spends its own key, `pool`, so a flood from the probe's own owner cannot block the probe either (lead-c10-1).
Each owner may hold 20 live tenants and make 60 creations a UTC day; past either, the creation answers `429` with the scope `owner_live` or `owner_daily`.
The caps for everyone become 98 live and 292 a day, and ADR 0015's 10 an hour per repository stays.

**The probe's reserved pool.**
A creation whose `repository_id` equals `PROBE_REPOSITORY_ID`, a Worker variable the deploy passes from `github.repository_id`, and whose `workflow_ref` is exactly `nemarOrg/orcid-mock/.github/workflows/probe-hosted.yml@refs/heads/main`, counts against a pool of 2 live tenants and 8 creations a day (scopes `pool_live` and `pool_daily`), not against its owner's caps or everyone's.
Nothing else in that repository matches, another workflow or another ref included; the probe's owner must still be listed.
After the token and the allowlist, a pool creation skips the repository's hourly quota and goes straight to the pool's burst key and the pool's caps, so the repository's other workflows cannot spend the probe's places.
A pool tenant lives 1 hour, and no renewal moves it past 1 hour from its creation (the lead's ruling lead-c10-2): the probe needs minutes and runs every 6 hours, so at most one scheduled probe tenant is live at a time, the second place is for a dispatched run, and the 8 a day cover 4 scheduled and 4 dispatched runs.
A full pool answers `429` with `pool_live` or `pool_daily` and never falls back to the owner's caps, so the two stay apart.
`GET /tenants/metrics` reports `pool_live_tenants` and `pool_creations_today`.

**The registry.**
Directory migration 2, forward only, adds each row's owner pseudonym and whether the pool holds it.
A row written before it has no owner: it counts against everyone's caps and no owner's.

**Renewal** rechecks the owner (L2), behind the tenant's admin token (the lead's ruling lead-c10-2).
The entry decides whether the tenant's owner is still listed and passes that to the tenant's object in an internal `x-orcid-mock-` header, which it sets only after deleting any that the client sent; the object checks the renewal's admin token first.
So a renewal without the token, or with another, answers the admin gate's `401` and learns nothing of the owner, and only an authenticated renewal whose owner is no longer listed, or whose row has no owner, answers `403 owner_not_allowed`; the tenant then expires on its own schedule.

**Operations.**
`DELETE /tenants?owner={pseudonym}` and `DELETE /tenants?creator={pseudonym}`, with the operator token, delete every matching tenant, storage first, and answer `{"deleted":N}`.
With the allowlist, they replace ADR 0015's remedy of deleting one actor's tenants one by one.
Each refusal's log line and count carry its reason and scope: `owner_not_allowed` (`owner_not_allowed:renewal` for a renewal), and `quota_exceeded` with `owner_live`, `owner_daily`, `live`, `daily`, `pool_live`, or `pool_daily`.

**Policy.**
The policy text and `SECURITY.md` say who may create, how to ask, that caps and eligibility may change without notice, and that the probe has a reserved pool.

## Consequences

- The maintainers choose who can take places, and one listed owner holds at most 20 of the 98, so locking everyone out takes five listed owners acting together.
- The allowlist does not stop a listed owner from using up its own caps, and the 98 live places and 292 creations a day for everyone are shared by every listed owner, so one listed owner can still crowd out the others up to its caps; the remedy is taking it off the list, not deleting its tenants, which it would only create again.
- Creation is no longer self-service: an owner asks by issue and waits for a deploy.
- All of an owner's repositories share its caps; a fork belongs to the account it was forked into, which must be listed itself.
- The probe keeps 2 places whatever anyone else does, its owner and its own repository included, but only from `main`: a run dispatched from another branch, such as C6's staging probe from the Epic C branch, meets `nemarOrg`'s caps.
- An owner taken off the list keeps its live tenants until they expire, at most 24 hours after their last renewal; the operator's bulk deletion ends them at once.
- A malformed `ALLOWED_OWNER_IDS` makes the Worker answer `500 misconfigured` on every request, as a malformed kill switch does, so the deploy refuses an empty or malformed `HOSTED_ALLOWED_OWNER_IDS` before Wrangler runs.
- Rotating `TENANT_ID_KEY` changes every owner pseudonym too, so the owner caps start again and rows from before a rotation no longer match their owners.
- Each Worker isolate asks the directory for a tenant's owner at the first renewal of it that it sees, and remembers the answer, so a flood of renewals reaches the directory once per isolate.

## Alternatives considered

- **Open creation with caps per owner or per repository, or a deny list:** GitHub organizations are free, so one actor makes as many owners as it needs.
- **Owner names (`repository_owner`) in the list:** a name can be changed and then taken by someone else; an id stays with its account.
- **A list of owner pseudonyms in the variable:** it would empty at every rotation of `TENANT_ID_KEY`.
- **The burst guard keyed by the token's id (`jti`):** a running job mints fresh tokens.
- **The probe's pool matched on the repository alone:** any workflow or branch of the repository could take it.

## Receipts

GitHub's OpenID Connect reference, read 2026-12-01: `repository_owner_id` is "The ID of the organization in which the `repository` is stored", `repository_id` "The ID of the repository from where the workflow is running", and `workflow_ref` "The ref path to the workflow. For example, `octocat/hello-world/.github/workflows/my-workflow.yml@refs/heads/my_branch`": https://docs.github.com/en/actions/reference/security/oidc

C4's findings H1, M1, and L2, advisor consult 3, the lead's ruling lead-c4-1, and the owner's answer QH1, all of 2026-12-01, are in `.context/plans/production/plan.md` and in the production board's log.
