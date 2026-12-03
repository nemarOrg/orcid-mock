# Production plan: every distribution path usable

**Status:** approved by the owner on 2026-11-28 (question Q0); pack review dispositioned (Appendix A); the owner's answers to Q0 to Q5 are in section 6
**Date:** 2026-11-28, revised the same day after the pack review, and after A1.1's stop (decision D16); revised 2026-11-29 after the owner named the npm scope (decision D17), and 2026-11-30 after the owner chose unscoped names (decision D18)
**Lead:** plan lead, Opus at `xhigh`
**Seeded by:** [`advisor-2026-11-28.md`](advisor-2026-11-28.md), a long-horizon advisor consult (strong input, not binding; where this plan differs, section 3 says why)

The owner's goal, in the owner's words: "make sure we can set up the service so people can actually use it".
This plan takes orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service, from a finished first minimum viable product (MVP1) that nobody can install
to all four distribution paths of [`.context/plan.md`](../../plan.md) in production.
A mechanical manager runs it with the `project:manager-loop` skill; phase work follows `project:epic-dev`.

Files in this pack (`PACK` is `/Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production`):
[`runbook.md`](runbook.md) (the manager's tick and event handlers),
[`cards/README.md`](cards/README.md) (the worker preamble) and one card per step under [`cards/`](cards/),
[`queue.md`](queue.md) (slots and collisions),
[`checkpoints.md`](checkpoints.md),
and [`risks.md`](risks.md).
The state lives outside the pack (decision D14): `BOARD` is `/Users/yahya/Documents/git/nemar/orcid-mock-board/board.md`, with its history in `board-log.md` beside it, on the long-lived branch `production-board`.
The manager's first tick moved them there on 2026-11-28 (runbook section 5, step 1); the branch is pushed to `origin` once, then at every checkpoint (decision D14).

## 0. How the manager uses this plan

### 0.1 Start prompt and pacing

Start Claude Code in `/Users/yahya/Documents/git/nemar/orcid-mock-plan` with Opus at `medium` effort (the manager is a mechanical driver, not the lead), and enter:

```text
/loop You are the manager of orcid-mock, production track.
Run one tick of the runbook at /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/runbook.md, exactly as written, using the project:manager-loop skill.
The state is the board at /Users/yahya/Documents/git/nemar/orcid-mock-board/board.md; if it does not exist yet, runbook section 5 step 1 creates it.
Your manager id is mba-claude-opus, the same on every tick.
Do not write product code.
Do not change the plan, a card, a gate, the parity, or a budget limit.
When the runbook says to stop or to ask, or does not cover what you see, record it on the board, ask the owner with a structured question, and stop that thread of work.
```

`/loop` gets no interval: the manager paces itself.
It ends each tick with ScheduleWakeup at 1800 seconds while any worker runs and at 3600 seconds while everything left waits on people,
and a background worker's completion wakes it sooner.
When the manager's context runs long, it finishes the tick, writes the board, and the owner restarts the session with the same prompt; the first tick of a session reconciles the board with the world.

### 0.2 The tick

The tick is [`runbook.md`](runbook.md), which follows the skill's tick and adds this project's event handlers.
Nothing is dispatched before the owner approves this plan (question Q0) and the pack pull request (PR) is merged into `main` (step P0).

### 0.3 Precedence

1. The owner's later instructions override this plan; the manager records each with `decide <text> --by owner`.
2. The repository's [`AGENTS.md`](../../../AGENTS.md) and [`.rules/`](../../../.rules/) override this plan, with two explicit exceptions:
   - branches are brought up to date by merging the base in, never by rebasing (the skill's rule; `.rules/git.md` suggests a rebase, which breaks review rounds on a pushed branch);
   - `docs/production-plan` merges into `main` with a regular merge, because it lives on after each merge (decision D14).
3. The owner's global instructions (`~/.claude/CLAUDE.md`) set the model routing in section 0.6 and the commit rules in the worker preamble.
4. A card overrides nothing above it; a card that seems to contradict them is a stop condition.

### 0.4 Merge authority

The owner's rule of 2026-11-28 (board log, Decisions), which overrides the narrower table the owner approved with this plan (Q0):
the manager may merge any PR in the rows below that name it, once the PR's `project:pr-review-toolkit` review has converged, every finding is addressed (fixed, rejected with a reason in the PR, or filed as an issue), and every check is green on the final head.
Tags, publishing, deploys, account and secret settings, and the release freeze stay as written below.
The owner's answer OQ2 (2026-12-02) would have added the owner's approving review to every PR into `main` from C19's step 2; the owner's decision QM1 of 2026-12-03 superseded it: `main` requires no approval, and the merge gate above (CI and the review panels) stays the gate.

| PR | Who merges | How |
|---|---|---|
| P0, the pack PR from `docs/production-plan` (it also changes `AGENTS.md` and `.context/plan.md`) | the manager, under the owner's rule (it merged #69 on 2026-11-28) | regular merge |
| A later checkpoint docs PR from `docs/production-plan` | the manager, after a one-reviewer review | regular merge |
| A Track A step PR into `main` that is not a release cut (A1.1 to A1.6, A2.3, A2.4, A4.1, A5.1, A5.5 to A5.10) | the manager, after the merge gate | squash |
| An Epic B or Epic C phase PR into its epic branch | the manager, after the merge gate | squash |
| A review-fix or lead fix-card PR into the branch it fixes | the manager, after its review | squash |
| A release-cut PR (A3.1, A4.2, A5.3, B7, C8): the version bump that the owner tags next | the manager, after the merge gate and outside a release freeze, before the owner step that follows, which then skips its merge step | squash |
| An epic's final PR into `main` (B6, C7) | the manager, after the seam review finds every goal met and the merge gate passes | regular merge |
| A Dependabot PR | nobody: a card takes its change in one reviewed PR, and the manager closes it as superseded (runbook section 3) | none |
| A PR in another repository (A6, in nemar-cli, which deploys from `main`) | the owner | that repository's rule |

The manager pushes a tag, applies release notes, runs npm's web login for the owner's upkeep, and deploys to Cloudflare only under the exceptions of runbook section 9 (the owner's decisions of 2026-11-30); it never approves a GitHub environment deployment, and never merges anything that publishes or deploys.
Release freeze: while a release's owner step (A3.2, A4.3, A5.4, B8, C9) is in state `owner`, the manager merges nothing into `main`, so the tagged commit is the one the release cut was checked on.
Nothing from Epic B or Epic C reaches `main` before the `v1.0.0` tag: B6 depends on A5.4.
A merge the host refuses goes to the owner as a question; it is never retried or routed around.

### 0.5 Question classes that may take a default

None.
Every owner question waits for the owner's answer; silence is never an answer.

### 0.6 Routing, tiers, and budgets

Cards name a tier; the board's Parity table maps it to a model on Claude Code, the only platform this plan uses (no Codex or Copilot slot is open, and no Sonnet is used anywhere).

| Tier | Claude Code | Used for |
|---|---|---|
| worker-light | Haiku at `max` | clear, repeatable cards from a full brief: pin bumps, version bumps |
| worker | Opus at `medium` | routine implementation and documentation |
| worker-hard | Opus at `xhigh` | security, authorization, storage, the release pipeline |
| lead | Opus at `xhigh` | design records, outline cards at checkpoints, fix cards, first-level advice |
| reviewer | Opus at `medium` | every `project:pr-review-toolkit` reviewer, seam reviews |
| frontier | Fable | only on the triggers below |

The lead is reached by an Agent call at lead tier with a brief, working in its own worktree on a branch off `docs/production-plan`; it returns a commit hash that the manager merges locally (runbook section 2, "Reach the lead").

Frontier triggers (the advisor role only, one read-only consult each, spent from the Advisor consults budget):

1. The lead-tier advisor cannot decide (it returns no verdict, or its verdict and the lead disagree).
2. The same item has looped three times (two failed approaches and one advisor ruling that also failed).
3. The anticipation pass at checkpoints CP2 and CP4 (section 0 of [`checkpoints.md`](checkpoints.md)), which is the long-horizon planning of this production track that the owner named.

With none of these, the lead tier is the advisor, and a question the lead tier cannot settle goes to the owner.

Budgets, approved by the owner with this plan on 2026-11-28 (question Q0; the board's Budget table holds them; `spend` refuses to pass them); the owner has since raised Agents today, to 60 on 2026-11-30 (board log, Decisions), and the board holds the current limit:

| Item | Limit | Basis |
|---|---|---|
| Agents today | 30 | three worker slots and one lead slot; a step costs about six agents (one implementer, a panel of up to three, one delta reviewer, about one fix dispatch); four merged steps a day is about 24, plus a lead call, a seam review, or an advisor; below the hard cap of 40 in `project:agent-fanout` |
| Agents this wave | 15 | the template default; this plan names no wave (decision D13), so it applies only if a checkpoint names one |
| Advisor consults | 10 | the whole plan, lead or frontier tier: two Fable consults at CP2 and CP4, and room for the security, red-gate, and stuck-step triggers of the runbook; each consult also spends one of Agents today |

### 0.7 Hosts and capabilities

Each step names a host.
`claude` means a Claude Code subagent that the manager dispatches in the background on a worktree it created.
`owner` means the person: a step that only the owner can take (publishing, tags, registry and Cloudflare accounts, secrets, Domain Name System (DNS) records, deploys, package visibility).
On the board an owner step carries `Needs=owner`, a capability no slot has, so `status` never places it; the runbook turns it into a notification with the card's exact commands.
An owner step's timebox only re-notifies the owner, at most once a day; it never escalates to the advisor.

Capability vocabulary: `owner` (only the person), `network` (GitHub, registries, the ORCID sandbox).
No local Docker exists on the manager's machine (checked 2026-11-28), so every gate that needs Docker (the helpers' container tests, image builds) is proven by continuous integration (CI) through `gh pr checks`, never claimed locally.

## 1. Goal and definition of done

Goal: a stranger can use orcid-mock on each of the four paths, from published artifacts and the README alone, and the project can keep releasing after npm ends direct publishing with two-factor-bypass tokens (targeted around January 2027).

| Path | Done when (each command is the literal check) |
|---|---|
| 1. Local process | `bun x orcid-mock@1 --version` prints a `1.x.y` version, and `uv add orcid-mock-testing` resolves in a scratch project |
| 2. CI service container | an anonymous manifest request for `ghcr.io/nemarorg/orcid-mock:1` succeeds (runbook section 8, "Registry checks"), and the services smoke run on that image concludes `success` |
| 3. Self-hosted Worker | from the `v1.1.0` tag, `bun x wrangler@4 deploy` on a scratch Cloudflare account serves a discovery `issuer` equal to its `PUBLIC_BASE_URL`, refuses `POST /__admin/reset` without the admin token (401), keeps an admin-created user across a redeploy, and passes `bun run conformance` |
| 4. Hosted by the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) | a fresh tenant is created through the creation route the owner chooses (question Q7), gets an expiring base URL, and the scheduled conformance probe against a fresh tenant is green in production |

Also done: npm publishes through trusted publishing with provenance and no stored token (`curl -s https://registry.npmjs.org/orcid-mock/1.0.0 | jq -e '.dist.attestations'` succeeds), a sandbox conformance run has passed with all twelve reads checked before `1.0.0` was tagged, and the README names the public surface that `1.0.0` freezes (question Q5).
NEMAR adopts the mock in nemar-cli's backend tests (A6, issue #17).

## 2. Scope

In scope: the three releases `1.0.0` (paths 1 and 2), `1.1.0` (path 3), and `1.2.0` (path 4); the dependency and security backlog; npm trusted publishing; a versioning policy; the hosted service's design, security review, deployment, operations, and policy text; adoption in nemar-cli.

Out of scope, kept in [`.context/plan.md`](../../plan.md) as the rest of the second minimum viable product (MVP2) and in [`.context/ideas.md`](../../ideas.md):
member-API writes, Extensible Markup Language (XML), webhooks, rate-limit and 503 emulation, JSON Web Key Set (JWKS) rotation, failure injection,
and the extra channels (Homebrew, Nix, Helm, deploy buttons, Dev Container feature).
A checkpoint may propose them after `1.2.0`; none is a step here.
The website's open questions 1 and 2 in `.context/plan.md` stay open: no step here touches the website.

## 3. Decisions

Settled by this plan, which the owner approved on 2026-11-28 (Q0).
Each decision that needs an Architecture Decision Record (ADR) names the step whose PR writes it; the ADR lands in that PR.

**D1. Three tracks map to one tracking epic and two epics with branches.**
Epic A, "1.0.0 release and adoption", is a GitHub epic issue with a sub-issue per step and **no epic branch**: each Track A step is a single-phase PR to `main`, as `AGENTS.md` prescribes for single-phase changes.
Reason: the Release workflow refuses a tag that is not on `main`, and each release candidate needs its pieces on `main`; an epic branch would put an owner-gated epic merge in front of every candidate.
Epic B, "self-hosted Worker (path 3), 1.1.0", and Epic C, "hosted service (path 4), 1.2.0", each get an epic issue, a long-lived epic branch (`feature/issue-N-epic-worker`, `feature/issue-N-epic-hosted`), and a child issue, worktree, and branch per phase, squash-merged into the epic branch after a `project:pr-review-toolkit` review; each epic reaches `main` by one regular merge after a seam review (section 0.4 names who merges).
Two epics, not one: path 3 is useful on its own and ships as `1.1.0` without waiting for the hosted service's account, hostname, and policy decisions.

**D2. Epic B runs in parallel with Track A, and nothing from it reaches `main` before `v1.0.0`.**
Epic B's phases merge into its epic branch only; its final PR (B6) depends on A5.4, the `v1.0.0` tag.
Track A has priority: it comes first in the board's order, so a free worker slot goes to Track A.
The owner chose this on 2026-11-28 (question Q4) over holding Epic B until `1.0.0`.

**D3. The dependency backlog is three grouped PRs, not 19 merges, and only two are on the release path; A1.6, added at the first weekly checkpoint, is a fourth, on the release path through A4.2.**
The 19 open Dependabot PRs are stale (several propose versions below the patched ones: `hono` 4.13.13 where the advisories need 4.13.16; `@types/bun` 1.4.4 beside `oven/bun` 1.4.5 beside `packageManager` 1.4.3),
and the five Bun pins are already split on `main` (`packageManager` 1.4.3 in both manifests, `@types/bun` 1.4.2 in both, `oven/bun` 1.4.2 in the `Dockerfile`), which `RELEASING.md` forbids.
So: A1.1 fixes the seven security alerts (hono, zod, certifi) with regression tests for the admin guard; A1.2 moves the five Bun pins together to one version and the GitHub Actions pins; A1.3 takes the remaining tool bumps off the release path (it must merge before the seam review A5.2, not before rc.1).
Each Dependabot PR is closed by Dependabot itself once `main` passes its version, or by the manager with a comment naming the superseding PR (runbook section 8, "After A1.3 merges").
Dependabot PRs that open during the loop wait for the weekly checkpoint, where the lead may batch them into a card; a new alert graded high or critical is an event the same tick.
At the first weekly checkpoint (CP-W, 2026-11-30) the week's three proposals (#66 `oven/bun` 1.4.5, #67 ty 0.0.107, #68 Ruff 0.17.6) were already closed as superseded by A1.2 and A1.3, and the lead batched the Node pins with the two proposals that A1.2's versions left open (#50 `docker/login-action` v4.8.0, #56 `astral-sh/setup-uv` v10.4.0) into A1.6.
A4.2 depends on A1.6, because the login step runs only on a tag: rc.2's Release run is then the first to execute v4.8.0, so a release candidate, not `1.0.0`, absorbs a surprise there.

**D4. npm publishing moves to trusted publishing through the npm command line, in the `npm` job only (ADR 0010, written in A4.1, before rc.1).**
npm targets about January 2027 to stop direct publishing with tokens that bypass two-factor authentication (2FA), leaving trusted publishing (OpenID Connect (OIDC)) and staged publishing with a human approval (GitHub changelogs of 2026-07-08 and 2026-09-18, read 2026-11-28).
`bun publish` has no OIDC and no staged publishing, so every automated route needs the npm command line;
ADR 0010 records that single, scoped exception to the Bun-only rule: `npm publish` of tarballs that `bun pm pack` built in jobs without credentials, with automatic provenance; the `npm` job needs npm 11.21.0 or later so it may also move the `next` dist-tag (npm's documentation, read 2026-11-28).
No Node release at least seven days old bundles that npm yet (Node 24.22.3 bundles 11.19.1, `nodejs.org/dist/index.json`, read 2026-11-28), so the job installs npm itself at an exact version, 11.21.3, with the same seven-day rule as every other pin (the lead's ruling of 2026-11-28 when A4.1 stopped; the owner's moving `next` by hand after each stable release, and waiting for a Node release that bundles it, are the rejected alternatives that ADR 0010 records).
The workflow re-sets `next` right after each trusted publish of a prerelease, so the dist-tag permission is proven at rc.2 rather than first used at `1.0.0` (risk R22).
The owner approved the exception on 2026-11-28 (question Q3).
Precedent in the same organization: nemarOrg/nemar-cli already publishes its `nemar-cli` package with the npm command line through trusted publishing (`.github/workflows/npm-publish.yml`: `npm publish` with `id-token: write` in an `npm` environment; its published versions carry provenance attestations, checked 2026-11-28).

**D5. npm publishing is OpenID Connect from the first release where npm allows it; no npm token is stored.**
The owner answered Q2 on 2026-11-28: they configure npm trusted publishing through OIDC themselves, as they already do for nemar-cli.
A trusted publisher is configured from a package's settings page on npmjs.com, which implies the package must exist (not stated outright), and a saved configuration expires unless its first publish succeeds within two days (stated, read 2026-11-28).
So the owner checks in A2.1, without saving anything, whether npm offers a trusted publisher for a package name that does not exist yet, and A3.2 follows the answer:
- **OIDC from rc.1** (npm allows it): on the day of the rc.1 tag the owner adds the trusted publishers for both names, and the tag's Release run publishes rc.1 through OIDC.
- **Minimal hand creation first** (npm does not allow it): the owner publishes rc.1's two tarballs, built by a dry run of the release-cut commit, by hand with interactive 2FA (`bun publish`, or the npm command line); the tag's Release run skips npm because the versions exist; the trusted publishers are added on the day rc.2 is tagged, and rc.2's run is their first publish.
Either way A4.1 lands before rc.1, so the workflow holds no token and the dry run uploads both tarballs.
A short-lived bypass token, used by hand and deleted the same day, is the last resort only if both fail (risk R3); npm's changelog does not settle whether such a token may create a new package (withdrawn on 2026-11-30, decision D18: A3.2 creates no token).
The owner answered A2.1 on 2026-11-29: npm offers no trusted publisher for a package that does not exist yet, so A3.2 is the minimal hand creation, through npm's web login with no token (A3.2's route since 2026-11-30, decision D18), and rc.2's run is the trusted publishers' first publish (A4.3).
The owner also planned to add the trusted publishers on rc.1's day; npm expires a configuration that has not published within two days (read 2026-11-29), so A4.3 removes and adds them again if they are older than that, and question Q12 asks which day the owner prefers.
A3.2's report of 2026-11-30 settles it: none was added on rc.1's day (Q12's recommended answer), so A4.3 adds both on rc.2's tag day; npm's page, read again at CP1 the same day, still states these rules (last edited 2026-10-06).

**D6. The sandbox gate is real before `1.0.0`.**
The weekly sandbox job has never run (it skips with a warning: no client is registered).
A5.2 depends on A2.2, whose acceptance is a successful sandbox run that printed exactly twelve "checked" lines (two per read section; `conformance/conformance.test.ts` has six at `15ea4b4`).
A failing run turns outline A2.3 into a fix card; the fix changes the mock or the assertion, never weakens a check.
If the sandbox client is still not registered on 2026-12-08 (A2.2's first Acceptance command does not print both secret names), question Q6 is asked that day; its answer is needed by 2026-12-10.

**D7. Hosting for paths 3 and 4 is a Cloudflare Worker with SQLite-backed Durable Objects, one object per tenant (ADR 0011, written in B1).**
It closes open question 4 of `.context/plan.md`: it scales to zero, an alarm gives the time-to-live (TTL), and ADR 0002 already assumes one Durable Object per tenant.
Rejected: a container on NEMAR infrastructure (always on, its own persistence and eviction, and an in-process tenant map that ADR 0002 rejected).
The owner confirmed Cloudflare on 2026-11-28 (question Q4) and added: "we can also use NEMAR infra if that would cost a lot of CPU time; if it is small response times we can use CF [Cloudflare]."
Revisit trigger, recorded in ADR 0011 (B1): at CP2 the lead compares the CPU time per request measured on the scratch deploy (B5) and the cost projected from Q7's audience with Cloudflare's pricing that day; if the median CPU time per request exceeds 10 ms (the Free plan's per-request limit) or the projected monthly cost exceeds the Workers Paid budget of Q9, Epic C is re-planned on a container on NEMAR infrastructure, which the portable layer keeps open (path 3 stays on Cloudflare either way).
Read at CP2 on 2026-12-01 (late: CP2 was missed at A5.4 and run with CP4; ruling lead-cp2-4): B5's median was 1.1 ms of CPU time per Worker request (90th percentile 1.59 ms, 99th 2.27 ms, 48 requests, no error), and Q7's CI audience, bounded by ADR 0015 at about 1 million requests a day, costs at most about 55 US dollars a month on Workers Paid at Cloudflare's prices of that day; so the hosted mode stays on Cloudflare, on the condition of Q15 (Workers Paid).

**D8. The Durable Object store implements the frozen `Store` interface on the object's SQL storage, and its storage is versioned from the first release (ADR 0012, written in B1, built in B3).**
Tables `users`, `clients`, `codes`, `tokens` (indexed on the refresh token and the iD), `sessions`, and `meta` (baseline, counters, clock offset, signing key, `schema_version`);
forward-only migrations run at open inside `transactionSync`, records are read tolerantly (a field the code does not know never fails a read and a user keeps it as written, missing optional fields defaulted), and the class name `OrcidMockTenant` is frozen (a rename needs a `renamed_classes` migration);
every check-then-write method and `deleteUser` and `reset` run inside `transactionSync`;
the unchanged contract suite (`tests/helpers/store-contract.ts`) runs against it with every call executing inside workerd through Miniflare;
B4 commits storage persisted by `1.1.0` code as a fixture, and from `1.2.0` on a test opens it.
Every stored value has a bound below Cloudflare's 8 MB row limit: an admin record through the body cap of D10, and the `nonce` and `redirect_uri` that a public authorization request stores through a 2,000-character limit, the width of ORCID's own `nonce` column, which B4 adds and records in ADR 0012 (the lead added this on 2026-11-28, after B3 found that the test harness's workerd refuses rows over 2,200,000 bytes).
Rejected: `MemoryStore` plus a snapshot of the whole state per write (value-size limits, a rewrite on every token).

**D9. Tenancy is a path prefix with authenticated tenant ids, and every URL still derives from `PUBLIC_BASE_URL` (ADR 0013, written in B1).**
A tenant's base URL is the deployment's `PUBLIC_BASE_URL` plus `/t/{id}`, taken from the path and never from `Host`;
the id is 128 random bits plus a tag computed with a keyed hash (HMAC) under a Worker secret, verified in constant time before any object is addressed, so a made-up id never reaches or creates a Durable Object;
the Worker strips the prefix and forwards to the object `idFromName(id)`;
isolation comes from one session store per object, and the session cookie's `Path` (the pathname of `PUBLIC_BASE_URL`, set in B2.1) is hygiene, not an isolation boundary.
Rejected: a subdomain per tenant, because routing would then read `Host`, and per-tenant subdomains cannot work on `workers.dev`.

**D10. The admin API gains an optional bearer token, enforced before Hono's router (ADR 0014, written in B1, built in B2.1 and B2.2).**
`ADMIN_TOKEN` (or `--admin-token-file PATH`, never a token on the command line, where `ps` and shell history would show it) is off by default for loopback and CI, so nothing changes for paths 1 and 2;
when set, every request whose path, decoded the way Hono's router decodes it, is under `/__admin` (except `GET /__admin/health`) needs `Authorization: Bearer <token>`;
the check runs in a plain `fetch` wrapper in front of Hono together with the ADR 0009 guard, so a router bug like the advisory A1.1 fixes cannot skip it, and the existing Hono middleware stays as a second layer;
the wrapper compares SHA-256 digests in constant time, so a hosted tenant can store only the digest of its token;
both Worker entries refuse to serve without a token of at least 32 characters;
the helpers and the conformance round trip send `ORCID_MOCK_ADMIN_TOKEN` when it is set;
`PUT /__admin/baseline` replaces the baseline users file and resets to it, since a Worker has no `USERS_FILE`;
and the portable layer enforces a request-body cap of 8 MiB (the Bun server's own cap) as a code option of `createMockApp`, not a user setting, which the Worker entries lower: to 2 MiB on path 3 (B4, recorded in ADR 0014), because A1.4 measured about 94 MB of memory to parse an 8 MiB users file and a Worker isolate has 128 MB, and the hosted mode to ADR 0015's value, at most that (the lead added this on 2026-11-28).
Public exports change only additively.
ADR 0014 amends ADRs 0008 and 0009.

**D11. The hosted policy is decided at checkpoint CP4 (ADR 0015, outline step C1), with these points fixed now.**
Limit values, the hostname, the Cloudflare account and plan, the creation route, and the policy text depend on owner answers (Q7 to Q10) and on what Epic B teaches; the starting values are the advisor's (TTL of 24 hours by default and 7 days at most, 256 KiB fixtures, 200 users, 10,000 live tokens, 20 requests a second per tenant).
Fixed now, because the pack review showed the advisor's proposal could not be built as written:
- **Creation and renewal.** The recommended creation route is `POST /tenants` authenticated by a GitHub Actions OIDC token (attribution and quota per repository; the scheduled probe uses it), with an admin-token `POST /__admin/renew` that slides the TTL up to a maximum lifetime; a Turnstile-protected page for people is optional (question Q7).
- **Quotas.** Cloudflare's rate-limit binding accepts only 10- or 60-second periods, counts per location, and is approximate (Cloudflare's documentation, read 2026-11-28), so an hourly creation quota lives in a small limiter Durable Object keyed by the hashed repository or address; the binding is only a 60-second burst guard.
- **Operations.** An operator token (the hosted entry's own `ADMIN_TOKEN`), `DELETE /tenants/{digest}`, a `SERVING_ENABLED` switch beside `CREATION_ENABLED`, and a minimal registry (the id's digest, the object's id, a keyed creator pseudonym, creation and expiry times) in one directory object, which also feeds the metrics (amended by rulings lead-c1-1 and lead-c1-3).
- **Environments.** Two GitHub environments, two Workers, two scoped Cloudflare tokens: `hosted-staging` (dispatched by hand from the epic branch or `main`) and `hosted-production` (release tags only, a required reviewer).
Settled at CP4 on 2026-12-01 with the owner's answers (section 6) and recorded in ADR 0015 by C1 (ruling lead-cp4-1): the advisor's values stand except 5 clients and a 10,000-request daily budget per tenant, 10 creations an hour per repository, 300 a day, and 100 live tenants; both hosted environments keep a required reviewer, unlike the release environment (decision D19), because Q9 put the hosted Workers on an account that other projects share.
After the advisor's verdict on C1 (ruling lead-c1-3, with the owner's answers QA and QB of 2026-12-01): each hosted Worker has its own account-owned token (Editor on that Worker and Workers Routes on the dedicated zone, expiring within 90 days), the owner creates each Worker once by hand, the tag and creator keys are derived from `TENANT_ID_KEY` with separate labels, a tenant object is provisioned only by a remote procedure call, and a tenant's budget counts per 24-hour window from its creation.
On 2026-12-02 the owner amended ADR 0015 (ruling lead-inf-1): deploy tokens last one year, and the hosted secrets live in the owner's Infisical project, read by OIDC machine identities bound to each GitHub environment (C15, ADR 0026).
Because Infisical's Free plan has no custom project role (the owner's finding at C6, step 3, 2026-12-02; ruling lead-inf-7, with the owner's answer QI11): each hosted environment's Cloudflare token and account id live in an Infisical project of their own, which only that environment's identity joins, as a Viewer, and the Worker secrets stay in the NEMAR project, which no CI identity joins (C6; C16 rewords ADR 0026).
The same day the owner superseded that layout (`decide --by owner`; ruling lead-inf-8): one deploy project, `orcid-mock-hosted`, with `dev` for staging and `prod` for production, which both identities join as Viewers; the owner accepts that the staging identity can read production's deploy token (risk R27), and both tokens are rotated whenever the identity's binding changes (C6; C17 rewords ADR 0026).
Later that day the owner decided one machine identity, `orcid-mock`, for both environments (`decide --by owner`; ruling lead-inf-9): a Viewer of `orcid-mock-hosted`, organization role No Access, with the union of both environments' claims and a subject glob over the environment name only; GitHub's deployment policies and reviewers alone pair refs with environments, a widening the owner accepted (risk R27).
After C4's finding H1 and advisor consult 3 (ruling lead-c4-1, with the owner's answers QH1 and QH2 of 2026-12-01): only allowlisted GitHub owners create (ADR 0024 amends ADR 0015's "any repository may create"), each owner within its own caps, with a reserved pool for the probe; and the hosted mode shows an interstitial before redirecting to a host that is not the caller's own machine (ADR 0025).

**D12. The hosted service does not live under `nemar.org`.**
NEMAR's hosts-and-routes page (docs.nemar.org, read 2026-11-28) says the backend's global Cross-Origin Resource Sharing (CORS) policy "allows `*.nemar.org` broadly";
tenants register any `redirect_uri`, so the sign-in route's error redirects reach arbitrary sites, and a Safe Browsing flag on a NEMAR subdomain would hurt `nemar.org`.
Question Q8 therefore offers a dedicated registrable domain or the Worker's `workers.dev` address; the existing strict Content Security Policy (CSP) of the sign-in page (`src/oauth/authorize.ts`, line 261) stays, and C4 reviews the redirect exposure.

**D13. Slots, not waves.**
Almost every step depends on the one before it or shares a file with a neighbor, which the skill says never runs as a wave.
The board's Waves table stays empty; a checkpoint may name a wave for a later batch of independent steps.

**D14. The pack lives on `docs/production-plan`; the board lives on its own branch.**
The pack (`PACK`) stays on `docs/production-plan` in `/Users/yahya/Documents/git/nemar/orcid-mock-plan`, merged into `main` once by the owner (P0) and afterwards at checkpoints by the manager, always with a regular merge.
Only the manager commits there, and only to merge a lead branch or a checkpoint; the lead works in its own worktree.
The board and its log live on the orphan branch `production-board` in `/Users/yahya/Documents/git/nemar/orcid-mock-board`, committed every tick, pushed to `origin` once when it is created and then at every checkpoint (a backup, and so the pointer in `AGENTS.md` resolves for anyone who clones the repository), and never merged: no workflow runs on pushes to it (CI runs on pull requests and pushes to `main` only), so board commits can never hold a required check hostage, and no commit anywhere uses `[skip ci]`.
The closeout docs PR (CP6) copies the final board into the pack.

**D15. Releases are cut from `main` as `RELEASING.md` describes, and `1.0.0` names its public surface.**
`1.0.0-rc.1`, `1.0.0-rc.2`, `1.0.0`, `1.1.0`, `1.2.0`; each starts with a release-cut PR (A3.1, A4.2, A5.3, B7, C8) that a worker-light implementer opens, the manager reviews and merges (section 0.4, the owner's rule of 2026-11-28), and the owner tags.
`package.json` already says `1.0.0`, and nothing has been published, so rc.1 sets the version back to `1.0.0-rc.1`.
Before `1.0.0`, A5.1 adds a README "Versioning" section (the public surface: command-line flags and environment variables, the admin API, the fixture schema, the package exports, image tags, the Action's inputs and outputs, the helpers' interfaces; additive changes and fidelity corrections are minors, called out in the release notes) and a supported-versions line in `SECURITY.md`, as the owner decides (question Q5).

**D16. Fixture validation is bounded before `1.0.0` (ADR 0016, written in A1.4), and rc.1 waits for it.**
A1.1 found that the fixture schema has no bounded collection, so zod's fix for alert 2 changes nothing here, while Zod collects one issue per invalid element of an unbounded array:
a 1 MB body to `POST /__admin/users` cost about 450 MB of memory, and bodies of 2 to 8 MB, under the request cap, answered `500` (measured on zod 4.6.5 and 4.6.7 in PR #95).
A1.4 refuses a user or client of more than 5,000 JSON values before Zod parses it and stops every validation at 100 issues;
ADR 0016 makes both limits part of the fixture schema, which `1.0.0` freezes (D15), so they ship in rc.1 instead of changing between candidates.
Rejected: per-array `maxItems` (nested arrays multiply, so per-array bounds that admit realistic records bound nothing in total), catching the `RangeError` or truncating the list after parsing (the memory is spent first), and accepting the behavior (B2.1's baseline upload would expose it on internet-facing Workers).
A1.4 depends only on P0 and runs beside A1.1, A1.2, and A4.1, so rc.1 waits for it only if it takes longer than those three (risk R21); B2.1 depends on it, so the baseline upload is built on the bounded loader.
The lead added this decision on 2026-11-28, after the owner approved the plan; it moves no owner step and no target date.

**D17. Both npm packages publish under the scope `@nemar-org`, renamed on `main` before rc.1 is tagged (ADR 0017, written in A1.5); superseded by D18 on 2026-11-30.**
On 2026-11-29 the owner answered A2.1 (issue #75): the scope is `@nemar-org`, the scope of the npm account `nemar-org` (`https://www.npmjs.com/~nemar-org`) that owns and publishes nemar-cli, not the `@nemarorg` that this plan and the repository assumed.
No npm scope `nemarorg` exists (`https://registry.npmjs.org/-/org/nemarorg/package` answers "Scope not found"), and nothing is published anywhere (npm and PyPI answer 404, no tags), so the rename breaks no user; only the npm scope changes: the GitHub organization `nemarOrg`, the image `ghcr.io/nemarorg/orcid-mock` (the registry lowercases the organization), the Action, and the PyPI project `orcid-mock-testing` keep their names.
A1.5 renames `@nemarorg` to `@nemar-org` and the tarball names `nemarorg-orcid-mock-*` to `nemar-org-orcid-mock-*` by one substitution in every tracked file outside the ADRs and this pack, rewords three sentences of `RELEASING.md`, and writes ADR 0017, which amends ADRs 0005, 0008, and 0010 through their status lines and index entries only: an accepted ADR's text is never rewritten (`.context/decisions/README.md`, Convention), so those three keep the old name as history.
A3.2 depends on A1.5, so the tag lands on a commit that has it; A3.1's release cut (PR #106) is already on `main` and is not redone, because the rename changes no version, and A3.2's own dry run checks the renamed tarballs.
Epic B takes the rename in at the next epic sync, resolved by `scripts/merge-scope-rename.sh` and `scripts/merge-adr-index.sh` (runbook section 3), which the lead tested on a scratch merge of the epic branch at `f44b82b`.
Rejected: an npm organization `nemarorg` to match the image path (the owner chose the account that already holds nemar-cli's trusted publishing), and unscoped names (nothing ties them to NEMAR, and anyone can publish a look-alike).
The lead added this decision on 2026-11-29; it adds one step before rc.1's tag and moves no target date.

**D18. Both npm packages are unscoped, `orcid-mock` and `orcid-mock-testing`, renamed on `main` before rc.1 is tagged (ADR 0018, written in A1.7, superseding ADR 0017).**
On 2026-11-30 the first hand publish of rc.1 (A3.2) put both packages on npm as `@nemar-org/orcid-mock` and `@nemar-org/orcid-mock-testing`, and npm held each new package as a staged release (a holding version `0.0.0-stage` while the registry answered Not found; the testing package went live about three minutes later).
The owner then chose unscoped names, as nemar-cli is published, had both scoped packages deleted on npmjs.com, and pushed no tag; `@nemar-org/*@1.0.0-rc.1` can never be published again (`https://docs.npmjs.com/policies/unpublish`, read 2026-11-30), while `1.0.0-rc.1` under the new names was never used, so A3.1's release cut stands.
A1.7 removes the scope by one substitution in the same 15 files that A1.5 renamed, rewrites `RELEASING.md`'s hand publish as the web-login route that worked, and writes ADR 0018, which supersedes ADR 0017 and amends ADRs 0005, 0008, and 0010 through their status lines and index entries.
A3.2 depends on A1.7, so A3.2 leaves the `owner` state until A1.7 merges, which ends rc.1's release freeze for that time; the freeze starts again when A3.2 is `owner` once more.
Epic B takes the rename in at the next epic sync, resolved by `scripts/merge-scope-rename.sh` (now applying both renames in order) and `scripts/merge-adr-index.sh` (now also taking an index entry that main marks superseded), which the lead tested on a scratch merge of this change into the epic branch at `e7db472`: both printed their OK line, and the epic's gates passed; the PR #114 reviewer repeated the merge on the epic's `03cdd1a` (merge base `d13a969`): the same conflicts, both OK lines, and the same four grep lines; the gates were not rerun.
D17's objection to unscoped names is answered only in part, and ADR 0018 says so: npm refuses a later name that differs from an existing one only by punctuation (`https://blog.npmjs.org/post/168978377570/new-package-moniker-rules`), so those look-alikes were checked free before the rename, but a typo name such as `orcid-mok` stays open to anyone; each package's `repository` field and, from rc.2 on, trusted publishing's provenance tie a version to this repository.
On 2026-11-30 the owner also decided that the manager may type A3.2's web route (`npm login --auth-type=web`, the two publishes, `npm logout`) while the owner signs in and approves 2FA in the owner's own browser, which runbook section 9 records as a narrow exception; this explicit instruction in the session overrides, for that step only, the manager-loop skill's default of handing every publish to the owner as exact commands (section 0.3, item 1).
Rejected: keeping `@nemar-org` (the owner's choice), and an npm organization `nemarorg` (rejected in D17).
The lead added this decision on 2026-11-30; it adds one step before rc.1's tag and moves no target date (risk R10).

**D19. A release publishes when its tag is pushed, with no environment approval (proposal P-auto, accepted by the owner on 2026-11-30).**
The owner told the manager "we need to make it automatic", and the manager removed the `release` environment's required reviewer that evening; the environment keeps its deployment policy (tags `v*.*.*` only) and holds no secret, and the `pypi` environment had no reviewer.
So the tag is the release's only gate: the tag ruleset on `v*`, and runbook section 9's tag exception, which needs the owner's ask in the session.
ADR 0005 records the reviewer and ADR 0010 counts on it, so step A5.6 writes ADR 0022, which amends both, and corrects `RELEASING.md`; cards B8 and later no longer have an approval step.
The same day the owner also let the manager apply release notes and type npm's web login, `npm deprecate`, and `npm logout` for release cards (runbook section 9), and raised Agents today to 60 (section 0.6).

**D20. Hosted deploys run without approval: production on its release tag now, staging from `main` after Epic C merges (proposal P-autodeploy, the lead's ruling lead-ad-1 of 2026-12-02; the owner's answer Q16 "Both" and OQ1 to OQ3 after advisor consult 5; re-planned in the lead's ruling lead-ad-2 of 2026-12-02).**
On 2026-12-02 the owner asked in the session, not yet as a decision, that hosted deploys run without the owner's approval once C6 is confirmed.
Both hosted environments' required reviewers (QC1) are the barrier that ADRs 0015 and 0026, `SECURITY.md`, and the deploy workflow's gate rely on, and D11 kept them because the hosted Workers share the lab organization's Cloudflare account, where a per-Worker token can still bind its Worker to any storage on the account.
Production can lose its reviewer the way the `release` environment did (D19, ADR 0022): only the repository admin role can push a `v*.*.*` tag, and that role can also edit any environment's reviewers, so the reviewer limits no one the tag ruleset does not and adds one approval per release; the reviewer's two checks are automated (the gate's first-parent, version, and highest-tag checks, and a new job that waits for the tag's Release run to pass), and the gate also reads the tag ruleset.
Staging keeps its reviewer: it runs from branches that more people can push to, and the one Infisical identity reads production's token (R27), so an unapproved staging job could deploy production or bind another project's storage; automating staging needs two identities and two projects again, `main`'s branch protection as its only barrier, and advisor consult 5 first.
For production alone no advisor consult is needed: no frontier trigger of section 0.6 holds, the lead tier is the advisor, and C18's review panel includes the security lens.
The text above was the lead's proposal before Q16, and one correction followed:
Each environment listed two reviewers, any one could approve, and self-review was allowed, so a reviewer was one approval, not a second person (advisor consult 5, F7).
The owner answered Q16 "Both" on 2026-12-02.
Advisor consult 5 (6 of 10) found production's change sound now, and staging's sound only after Epic C merges, once staging deploys from `main` alone and `main` needs an approval.
The owner then kept one Infisical project and identity, accepting that staging reads production's token (OQ1); chose one required approval on every PR into `main` (OQ2); kept the two apps with administration write on every repository (OQ3); and said that every admin account and app is the owner's own, so the plan stays lean (all `decide --by owner`).
So C18 makes the gate accept both environments without a reviewer (staging only once its policy is `main` alone) and wait for the tag's Release run, fixes the advisor's F5 (Wrangler loads a committed `.env`, which could redirect a deploy's token), and writes ADR 0027 with every accepted residual stated once.
C19 (owner) moves the manager to a write-role machine account, which OQ2 needs because GitHub forbids self-approval and which CP5 already made a condition of C9.
It also sets one approval on `main`, and after C7 removes the Epic C branch from staging's policy and the identity's `ref` claim, rotates both tokens, and removes staging's reviewer.
C9 removes production's reviewer before `v1.2.0`'s tag, and from C19's step 1 the owner pushes release tags.
On 2026-12-03 the owner decided QM1 (ruling lead-qm1-1): no machine account and no required approval on `main`; the manager keeps working through the owner's admin credential, and CI and the review panels stay the gate.
QM1 supersedes OQ2, QC2's write-role machine-account condition, and CP5's condition for C9, which are kept above and in section 6 as history; C19's steps 1 and 2 are dropped, its steps 3 to 5 were done that day, and release tags stay the owner's, or the manager's at the owner's request under runbook section 9's tag exception.
The residual the owner accepts with QM1: staging runs whatever merges into `main` once the required checks pass, and its job can read production's token (OQ1); C23 records it in ADR 0029, which amends ADR 0027.
The advisor's other findings: two identities and projects (F2), declined (OQ1); CODEOWNERS (F4), pinned checks (F9), organization settings (F11), narrower tag claims (F10), and a monthly audit-log reading, optional notes in ADR 0027, not gates (the owner, 2026-12-02). Staging stays a hand dispatch, with no deploy on push to `main`, as the advisor advised.

## 4. Steps

The board's Steps table holds the same steps in dispatch order (identifiers are stable labels, so A4.1 runs before A3.1).
"Owns" lists the files a step may change; collisions between steps are in [`queue.md`](queue.md).
Gates use the repository's own commands; four are named once here and used throughout:

- `SERVER_GATES`: `bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run test`
- `NODE_GATES`: `cd clients/node && bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run build`
- `PYTHON_GATES`: `cd clients/python && uv sync --locked && uv run ruff check && uv run ruff format --check && uv run ty check`
- `WORKFLOW_GATES`: `actionlint .github/workflows/*.yml && uvx zizmor@1.30.1 --offline --no-progress .github/workflows action.yml`

Every PR also needs `gh pr checks N` green on its final head (the merge gate), which runs the helpers' Docker tests that no local machine here can.
Every card that edits Markdown also runs the em-dash check of the worker preamble.
The owner answered Q0 to Q5 on 2026-11-28, so the answer gates of A3.1, A4.1, A5.1, and B1 are met; A4.2 waited on the lead's CP1 decision (runbook section 6, "Gates on answers"), made on 2026-11-30, and now waits only for A2.3.

### Step P0: the pack reaches `main`

**P0 Pack PR: review, then a regular merge** · host `claude` · tier reviewer · depends none · [card](cards/P0.md)
Goal: this pack, the `AGENTS.md` pointer, and the `.context/plan.md` notes are on `main` before any worker starts, so every worktree made from `main` has the pack's paths.
Gate: the one-reviewer review converges; `gh pr checks N` green; it is merged with a regular merge (section 0.4); `git ls-tree origin/main .context/plans/production/plan.md` prints one line.
Owns: nothing new (it reviews the pack PR the manager opened in runbook section 5).

### Track A: Epic A, 1.0.0 release and adoption (single-phase PRs to `main`)

**A1.1 Security bumps and admin-guard regression tests** · host `claude` · tier worker-hard · depends P0 · [card](cards/A1.1.md)
Goal: the seven open Dependabot alerts are fixed on `main`, with tests proving the admin guard holds for the route shapes the Hono advisories describe, including percent-encoded admin paths.
Gate: `SERVER_GATES` pass with the new tests; `bun pm ls | sed 's/\x1b\[[0-9;]*m//g' | grep -E ' (hono|zod)@'` shows hono at least 4.13.16 and zod at least 4.6.6; `grep -A1 'name = "certifi"' clients/python/uv.lock` shows at least 2026.10.18; after merge, `gh api "repos/nemarOrg/orcid-mock/dependabot/alerts?state=open" --jq length` prints `0`.
Owns: `package.json` (the `hono` and `zod` entries), `bun.lock`, `clients/python/uv.lock`, `fixtures/users.schema.json` (only if regenerated), `tests/admin-guard-paths.test.ts` (new); the oversized-collections test moved to A1.4 (decision D16).

**A1.2 Bun five pins and Actions pins** · host `claude` · tier worker-light · depends A1.1 · [card](cards/A1.2.md)
Goal: the five Bun pins agree on one version and the GitHub Actions pins are current, in one PR.
Gate: the five-pin check in the card prints `five pins at` followed by one version; `SERVER_GATES`; `NODE_GATES`; `WORKFLOW_GATES`.
Owns: `package.json` and `clients/node/package.json` (`packageManager`, `@types/bun`), `bun.lock`, `clients/node/bun.lock`, `Dockerfile` (the `oven/bun` line), the `uses:` lines in `.github/workflows/*.yml`.

**A1.3 Tool bumps** · host `claude` · tier worker · depends A1.2 · [card](cards/A1.3.md)
Goal: the remaining Dependabot proposals (Biome, Playwright, testcontainers, jose, Ruff, ty, pytest) are on `main` with every new diagnostic fixed; off the release path, before A5.2.
Gate: `SERVER_GATES`; `NODE_GATES`; `PYTHON_GATES`; after merge, none of the 19 listed Dependabot PRs is open (runbook section 8, "After A1.3 merges").
Owns: the manifests, lockfiles, and Biome configurations of the root and `clients/node`, `clients/python/pyproject.toml` and `uv.lock`, and source files only where a new lint or type diagnostic needs a mechanical fix.

**A1.4 Bounded fixture validation (ADR 0016)** · host `claude` · tier worker-hard · depends P0 · [card](cards/A1.4.md)
Goal: no users file and no admin body under the 8 MiB cap can make fixture validation answer `500` or spend memory out of proportion to its size; ADR 0016 records the limits (5,000 JSON values per user or client, 100 issues per validation) before `1.0.0` freezes the fixture schema.
Gate: `SERVER_GATES` with every existing test unchanged; `bun test tests/fixture-limits.test.ts` passes; `bun run schema && git diff --exit-code fixtures/users.schema.json` exits 0.
Owns: `src/fixtures/schema.ts`, `src/fixtures/load.ts`, `src/routes/admin.ts` (the client upsert's validation only), `fixtures/users.schema.json` (regenerated), `tests/fixture-limits.test.ts` (new), ADR 0016 (new), the ADR index, the status line of ADR 0003, and one sentence each in the README's "The users file" and "The admin API".

**A1.5 npm scope `@nemar-org` (ADR 0017)** · host `claude` · tier worker · depends A4.1 · [card](cards/A1.5.md)
Goal: `main` names both npm packages under `@nemar-org` everywhere except in the text of accepted ADRs, the tarballs carry the new names, and ADR 0017 records the scope, before A3.2 tags rc.1 (decision D17).
Gate: `git grep -c -e '@nemarorg' -e 'nemarorg-orcid-mock' HEAD -- . ':!.context/plans/production/' ':!.context/decisions/0017-npm-scope.md'` prints only the three lines of ADRs 0005, 0008, and 0010; every other changed file equals its base under the substitution; `SERVER_GATES`; `NODE_GATES`; `WORKFLOW_GATES`; a dry run of `release.yml` on the PR branch exits 0 and uploads `nemar-org-orcid-mock-1.0.0-rc.1.tgz` and `nemar-org-orcid-mock-testing-1.0.0-rc.1.tgz`.
Owns: the 15 files the substitution touches (the two manifests and lockfiles, `clients/node/README.md`, `clients/node/src/playwright.ts`, the two package tests, `tests/npm-tags.test.ts`, `scripts/npm-tags.ts`, `.github/workflows/release.yml`, `README.md`, `RELEASING.md` with three reworded sentences of owner checklist item 4, `.context/plan.md`, and `.memory/playwright-runner-and-ts-packages.md`), ADR 0017 (new), the ADR index, and the status lines of ADRs 0005, 0008, and 0010 (ADR 0010's taken over from A5.1).

**A1.6 Node pins and two Actions pins** · host `claude` · tier worker-light · depends A4.1 · [card](cards/A1.6.md)
Goal: the Node 24 and Node 22 pins of `ci.yml` and the Node 24 pin of `release.yml`'s `npm` job are the newest releases past the seven-day cooldown (24.22.3 and 22.23.5 on 2026-11-30), and `docker/login-action` v4.8.0 and `astral-sh/setup-uv` v10.4.0 replace Dependabot's #50 and #56, in one PR that may be built during a release freeze but merges outside one, before A4.2's release cut (decision D3).
Gate: the card's two pin counts; `WORKFLOW_GATES`; a dry run of `release.yml` on the PR branch exits 0 and prints `npm 11.21.3 on Node v24.22.3`; after the merge, the manager closes #50 and #56 as superseded.
Owns: in `.github/workflows/ci.yml` and `release.yml`, the three `node-version:` values, the five `astral-sh/setup-uv` `uses:` lines, and the two `docker/login-action` `uses:` lines.

**A1.7 Unscoped npm names `orcid-mock` and `orcid-mock-testing` (ADR 0018)** · host `claude` · tier worker · depends A1.5 · [card](cards/A1.7.md)
Goal: `main` names both npm packages unscoped everywhere except in the text of accepted ADRs, the tarballs carry the new names, `RELEASING.md` describes the web-login hand publish, and ADR 0018 supersedes ADR 0017, before A3.2 tags rc.1 (decision D18).
Gate: `git grep -c -e '@nemarorg' -e 'nemarorg-orcid-mock' -e '@nemar-org' -e 'nemar-org-orcid-mock' HEAD -- . ':!.context/plans/production/' ':!.context/decisions/0017-npm-scope.md' ':!.context/decisions/0018-unscoped-npm-names.md'` prints only the four lines of ADRs 0005, 0008, and 0010 and the ADR index; every other changed file equals its base under the substitution; `SERVER_GATES`; `NODE_GATES`; `WORKFLOW_GATES`; a dry run of `release.yml` on the PR branch exits 0 and uploads `orcid-mock-1.0.0-rc.1.tgz` and `orcid-mock-testing-1.0.0-rc.1.tgz`.
Owns: the same 15 files as A1.5 (with `RELEASING.md`'s owner checklist item 4 rewritten as the web-login route), ADR 0018 (new), the ADR index, and the status lines of ADRs 0005, 0008, 0010, and 0017.

**A2.1 Owner: npm scope, OIDC check, Python Package Index (PyPI) pending publisher, public packages** · host `owner` · depends none · [card](cards/A2.1.md)
Goal: everything rc.1 needs from the owner's accounts exists (the `@nemar-org` scope of the npm account `nemar-org`, which publishes nemar-cli, decision D17), the owner reports whether npm allows a trusted publisher before a package exists, and no npm token is stored anywhere.
Answered on 2026-11-29: the scope is `@nemar-org`; npm allows no trusted publisher before a package exists (path H); the PyPI pending publisher is saved; left are the organization's package setting and a look at whether a granular token can be limited to the scope.
Gate: `gh api repos/nemarOrg/orcid-mock/environments/release/secrets --jq .total_count` prints `0`; `curl -s https://registry.npmjs.org/-/user/nemar-org/package` lists `nemar-cli`; the owner's report confirms the PyPI pending publisher's four values and the organization setting that allows public packages, and says whether a granular token can be limited to `@nemar-org`.

**A2.2 Owner: sandbox client and a green sandbox run** · host `owner` · depends none · [card](cards/A2.2.md)
Goal: the weekly sandbox conformance job runs for real and passes, with all twelve reads checked.
Gate: `gh api repos/nemarOrg/orcid-mock/environments/conformance/secrets --jq '[.secrets[].name]|sort|join(",")'` prints `ORCID_SANDBOX_CLIENT_ID,ORCID_SANDBOX_CLIENT_SECRET`; then the manager dispatches the sandbox run (runbook section 8, "Run lookup"), `gh run watch RUN --repo nemarOrg/orcid-mock --exit-status` exits 0, and `gh run view RUN --repo nemarOrg/orcid-mock --log | grep -cE '[AB][0-9] .* checked$'` prints exactly `12`.

**A2.3 Sandbox conformance fixes, ADR 0019** · host `claude` · tier worker-hard · depends none · [card](cards/A2.3.md)
Goal: every case that fails against the sandbox is fixed in the mock or in the assertion, with the reason recorded, and the sandbox run is green.
Completed by the lead at checkpoint CP-S on 2026-11-30, after A2.2's run 46390274230 failed only case T1: the sandbox's client-credentials reply has no `refresh_token` and writes its keys in the order of ORCID's new authorization server, which a production reply of 2026-04-27 shows for the authorization-code grant too, so the mock's token replies take that order and ADR 0019 records it.
Gate: `SERVER_GATES`, `NODE_GATES`, and `PYTHON_GATES`; the suite against a local mock passes; after it merges, the manager reruns A2.2's check (runbook section 8), which must conclude `success` with exactly `12` checked lines and T1 passed.
Owns: `src/oauth/token-response.ts`, the comments of `src/oauth/token.ts`, `conformance/shapes.ts` (`clientCredentialsGrant` and `check`), the T1 entry of the header comment of `conformance/conformance.test.ts`, `tests/oauth-token.test.ts`, `tests/oauth-revoke.test.ts`, the `id_token` key-order test of `tests/oidc.test.ts`, `tests/conformance-support.test.ts`, `tests/helpers/oauth.ts`, the token-reply parts of `README.md` that its card's Scope lists, line 47 of `.context/plan.md`, the doc comments of the helpers' token-reply types, and ADR 0019 (new) with its index entry.

**A2.4 The client-credentials `orcid`, ADR 0020** · host `claude` · tier worker · depends none · [card](cards/A2.4.md)
Goal: the `orcid` of the client-credentials reply is what the sandbox answers, in the mock and in T1, recorded in ADR 0020, and the sandbox run after it is green.
Written by the lead at CP-S's second reading on 2026-11-30, after rerun 46399126638 on A2.3's merge failed only T1 with `$.orcid: expected null, got string`; question Q13 or the card's observe round supplies the value, and the card fixes the change for the client's own `client_id` and for the registering record's iD in advance.
Gate: `SERVER_GATES`; the suite against a local mock passes; after the fix round merges, the manager reruns A2.2's check (runbook section 8), which must conclude `success` with exactly `12` checked lines and T1 passed.
Owns: `src/oauth/token-response.ts` and the client-passing lines and comments of `src/oauth/token.ts`, `clientCredentialsGrant` and a describing function in `conformance/shapes.ts`, T1 and its header entry in `conformance/conformance.test.ts`, the `client_credentials` tests of `tests/oauth-token.test.ts`, `tests/conformance-support.test.ts`, the comment above `TokenResponse` in `tests/helpers/oauth.ts`, line 44 of `.context/research.md`, the `client_credentials` row, one unobserved bullet, and the Conformance `T` row of `README.md`, line 47 of `.context/plan.md`, and ADR 0020 (new) with the status line and index entry of ADR 0019.

**A4.1 Trusted publishing for npm (ADR 0010)** · host `claude` · tier worker-hard · depends A1.2 · [card](cards/A4.1.md)
Goal: the Release workflow publishes both npm packages through trusted publishing with provenance, moves `next` forward on stable releases, holds no npm token, and documents the first hand publish.
Gate: `grep -cE 'NPM_TOKEN|NODE_AUTH_TOKEN|NPM_CONFIG_TOKEN' .github/workflows/release.yml` prints `0`; `WORKFLOW_GATES`; `SERVER_GATES`; a dry run of `release.yml` on the PR branch exits 0 under `gh run watch --exit-status` and uploads the `server-dist` and `node-dist` artifacts.
Owns: `.github/workflows/release.yml`, `scripts/npm-tags.ts` and `tests/npm-tags.test.ts` (new; added by the lead on 2026-11-29), `.github/zizmor.yml`, `RELEASING.md`, ADR 0010 (new) and the ADR index, the status line of ADR 0005, the Bun-only lines of `AGENTS.md`, `.rules/javascript.md`, and README's Contributing section, and open question 5 of `.context/plan.md`.

**A3.1 Release cut `1.0.0-rc.1`** · host `claude` · tier worker-light · depends A4.1, A1.4 · [card](cards/A3.1.md)
Goal: a PR that sets all three versions to `1.0.0-rc.1` and passes a release dry run.
Gate: the three-version check in the card; `SERVER_GATES`; a dry run of `release.yml` on the PR branch exits 0 under `gh run watch --exit-status`.
Owns: `package.json`, `clients/node/package.json`, `clients/python/pyproject.toml` (the `version` lines), `clients/python/uv.lock`.

**A3.2 Owner: minimal hand creation, tag `v1.0.0-rc.1`, make the image public** · host `owner` · depends A3.1, A2.1, A1.5, A1.7 · [card](cards/A3.2.md)
Goal: rc.1 is public on every channel, its npm packages `orcid-mock` and `orcid-mock-testing` created by the owner's minimal hand publish from a dry run of `main`'s head after A1.7 (decision D5, path H, which A2.1's answer of 2026-11-29 chose; decision D18), once npm has released both from its staged-release hold.
Gate (the manager runs these after the owner reports): the registry checks of runbook section 8 for `1.0.0-rc.1` (npm `next` on both packages, PyPI `1.0.0rc1`, an anonymous image manifest), `gh release view v1.0.0-rc.1 --repo nemarOrg/orcid-mock --json isPrerelease --jq .isPrerelease` prints `true`, and the services smoke run on `ghcr.io/nemarorg/orcid-mock:1.0.0-rc.1` exits 0 under `gh run watch --exit-status`.

**A4.2 Release cut `1.0.0-rc.2`** · host `claude` · tier worker-light · depends A3.2, A1.6, A2.3, A2.4 · [card](cards/A4.2.md)
Goal and gate as A3.1, for `1.0.0-rc.2`; it waited for the CP1 decision row (runbook section 6), made on 2026-11-30, and from then on waits only for A2.3 and, since CP-S's second reading on 2026-11-30, A2.4 (A3.2 and A1.6 are done).

**A4.3 Owner: trusted publishers, tag `v1.0.0-rc.2`, lock publishing** · host `owner` · depends A4.2 · [card](cards/A4.3.md)
Goal: rc.2 is on npm with provenance through trusted publishing (both configurations added on rc.2's tag day, as A3.2 added none on rc.1's), both packages refuse tokens, and no npm token exists anywhere.
Gate: `curl -s https://registry.npmjs.org/orcid-mock/1.0.0-rc.2 | jq -e '.dist.attestations'` and the same for `orcid-mock-testing` succeed; `gh api repos/nemarOrg/orcid-mock/environments/release/secrets --jq .total_count` prints `0`.

**A5.1 README: which way to run it, versioning; supported versions** · host `claude` · tier worker · depends A3.2 · [card](cards/A5.1.md)
Goal: the README opens with a table of the four paths, has a "Versioning" section naming the public surface, every install command works against rc.1, and `SECURITY.md` says which versions get fixes.
Gate: `grep -c '^## Which way to run it' README.md` and `grep -c '^## Versioning' README.md` each print `1`; each command the card lists prints what it says, quoted in the report.
Owns: `README.md` (except Contributing), `SECURITY.md` (one supported-versions line), and the Bun version in the header comment of `clients/node/src/client.ts` (ADR 0010's status line moved to A1.5 on 2026-11-29).

**A5.2 Seam review of Track A before `1.0.0`** · host `claude` · tier reviewer · depends A4.3, A5.1, A2.2, A1.3 · [card](cards/A5.2.md)
Goal: a `project:pr-review-toolkit` seam review of everything merged to `main` since `15ea4b4` finds every Track A goal met.
Gate: the lead-confirmed goal matrix lists each goal `met`; any `partial` or `unmet` goal blocks A5.3 until a lead fix card merges and a delta seam review passes.

**A5.5 Track A seam fixes before `1.0.0`, ADR 0021** · host `claude` · tier worker · depends A5.2 · [card](cards/A5.5.md)
Goal: the documents a user reads before `1.0.0` agree with what Track A did, so a delta seam review reads A5.2's goals 6 and 7 `met`.
Written by the lead on 2026-11-30 from A5.2's verdict, ready-with-fixes (ruling lead-a52-1): ADR 0021 records the owner's by-hand npm upkeep through the web login (first publish, deprecation, printed dist-tag move; ruling lead-a55-1), and the npm sentences, README's prerelease paragraph, `RELEASING.md`'s release-notes step and owner checklist, and `.rules/javascript.md` are corrected.
Gate: `SERVER_GATES`; the card's greps; after the merge, a delta seam review of goals 6 and 7 reads `met`.
Owns: ADR 0021 (new), the status line and index entry of ADR 0010, line 16 of `AGENTS.md`, lines 9 and 30 of `.rules/javascript.md`, README's npm sentence in Contributing and its prerelease paragraph, and `RELEASING.md`'s "Cutting a release" and owner checklist for `1.0.0`.

**A5.3 Release cut `1.0.0`** · host `claude` · tier worker-light · depends A5.2, A5.5 · [card](cards/A5.3.md)
Goal and gate as A3.1, for `1.0.0`; the same PR deletes README's prerelease paragraph (A5.5, ruling lead-a52-1).

**A5.4 Owner: tag `v1.0.0` and the post-release checks** · host `owner` · depends A5.3 · [card](cards/A5.4.md)
Goal: `1.0.0` is public, the floating tags point at it, `next` no longer points below it, and paths 1 and 2 meet section 1.
Gate: the registry checks for `1.0.0` (npm `latest` and `next`, PyPI, anonymous manifests for `1.0.0`, `1`, and `latest`), `git ls-remote https://github.com/nemarOrg/orcid-mock refs/tags/v1 'refs/tags/v1.0.0^{}'` shows one commit, `gh attestation verify oci://ghcr.io/nemarorg/orcid-mock:1.0.0 --repo nemarOrg/orcid-mock` succeeds, and the services smoke run on `:1` exits 0.

**A5.6 Release records after `1.0.0`, ADR 0022** · host `claude` · tier worker-light · depends A5.4 · [card](cards/A5.6.md)
Goal: `RELEASING.md` and the decision records say that a pushed `v*.*.*` tag publishes with no environment approval (decision D19), and that `1.0.0` is out.
Written by the lead on 2026-11-30 after A5.4 (ruling lead-rel-2), with PR #128's two review notes (line 7 of `RELEASING.md`, and "Done" notes on checklist items 10 and 11).
Gate: `SERVER_GATES`; the card's greps.
Owns: ADR 0022 (new), the status lines and index entries of ADRs 0005 and 0010, and in `RELEASING.md` line 7, "Cutting a release" step 4, and owner checklist items 4, 5, 10, and 11.

**A5.7 Manual pins and release-run warnings** · host `claude` · tier worker · depends none · [card](cards/A5.7.md)
Goal: uv, zizmor, BuildKit, and Alpine move to their newest releases past the seven-day cooldown, the `image` and `pypi` jobs stop warning, and `RELEASING.md` item 4 says how a wrong trusted publisher is corrected; it merges before C8 (ruling lead-cp2-2: CP2 was missed, so the card meant for before B7's cut lands now, off the release path).
Gate: `WORKFLOW_GATES` with `zizmor@1.33.1`; `SERVER_GATES`; `PYTHON_GATES` under `uvx uv@0.13.10`; a release dry run on the branch exits 0 under `gh run watch --exit-status`.
Owns: the `version:`, `BUILDKIT_IMAGE`, and zizmor lines of `ci.yml`; the `version:` and `BUILDKIT_IMAGE` lines, the attestation step's `create-storage-record`, and the `pypi` job's `ignore-empty-workdir` in `release.yml`; `ALPINE_IMAGE` in `smoke-binaries.yml`; the comment in `.github/zizmor.yml`; two sentences of `RELEASING.md` item 4.

**A5.8 Documentation follow-ups after `1.1.0`** · host `claude` · tier worker-light · depends none · [card](cards/A5.8.md)
Goal: README's "Upgrading to 1.1.0" names its two exceptions plainly (the cap a fidelity correction, the bounds orcid-mock choices), its Versioning list adds the Worker's `TENANT` binding, `OrcidMockTenant` class, and storage from `1.1.0`, and `wrangler.toml` line 9 also names a refused setting (ruling lead-cp2-3, from B7's review).
Gate: `SERVER_GATES`; the card's greps.
Owns: the first paragraph of README's "Upgrading to 1.1.0", README's Versioning list and its introducing sentence, and `wrangler.toml` line 9.

**A5.9 Dependency round before `1.2.0`** · host `claude` · tier worker · depends none · [card](cards/A5.9.md)
Goal: `overrides` take undici and sharp (development only, through Miniflare) past their advisories, and hono, Biome, and jose move to their newest patch past the cooldown, before C8 (ruling lead-c4-2, from C4's dependency audit).
Gate: `SERVER_GATES`; the card's audit check.
Owns: `package.json` (`overrides`, three versions) and `bun.lock`.

**A5.10 Dependency follow-ups after A5.9** · host `claude` · tier worker-light · depends none (not before 2026-12-05) · [card](cards/A5.10.md)
Goal: `RELEASING.md` records the three Miniflare overrides and when to drop them, `clients/node` overrides cross-spawn to 7.1.0 for its Critical (Windows only), and hono moves to its newest patch past the cooldown, before C8 (ruling lead-c10-1).
Gate: `SERVER_GATES`; `NODE_GATES`; the card's checks.
Owns: one row of `RELEASING.md`'s "What stays manual", `clients/node/package.json`'s `overrides` and its `bun.lock`, and the root `package.json`'s hono with `bun.lock`.

**A6 Adopt orcid-mock in nemar-cli (#17)** · host `claude` · tier worker · depends A5.4 · [card](cards/A6.md)
Goal: no backend test in nemar-cli starts its own ORCID stand-in; each starts `orcid-mock` 1.1.0 (exact; ruling lead-cp2-1, since CP2 ran after `1.1.0` was public) in process through `orcid-mock/server` and signs in users it mints through the admin API.
Completed by the lead at CP2 on 2026-12-01, in nemar-cli's terms (its `AGENTS.md`, `.rules/git.md`, and testing policy, read on its `dev` branch).
Gate: nemar-cli's quick gates (`bun install --frozen-lockfile`, `bun run typecheck`, `bun run lint`, `bun run migrations:d1-check`, the 15 files by path); `git grep -nE 'pathname[^;]*(oauth/token|personal-details)' -- backend/test` and `git grep -n 'hostname.endsWith("orcid.org")' -- backend/test` print nothing; `gh pr checks N --repo nemarOrg/nemar-cli` green; the owner merges the PR into `dev`.
Owns: in nemarOrg/nemar-cli, the root `package.json` devDependency `orcid-mock` and `bun.lock`, `backend/test/helpers/orcid-mock.ts` (new), and the ORCID stand-ins, bindings, `fetch` overrides, and comments of the 15 `backend/test` files the card lists.

### Epic B: self-hosted Worker (path 3), 1.1.0 (phases into `feature/issue-N-epic-worker`)

**B1 Design records for the Worker modes (ADRs 0011 to 0014)** · host `claude` · tier lead · depends P0 · [card](cards/B1.md)
Goal: ADRs 0011 (hosting), 0012 (versioned Durable Object store), 0013 (tenancy and issuer URLs), and 0014 (admin token, baseline upload, body cap) record D7 to D10 with verified platform facts.
Gate: `ls .context/decisions/001[1-4]-*.md | wc -l` prints `4`; `grep -cE 'ADR 001[1-4]' .context/decisions/README.md` prints at least `4`; `grep -n "$(printf '\342\200\224')" .context/decisions/*.md; test $? -eq 1` exits 0 (no em-dash).
Owns: those four ADRs, the ADR index, the status lines of ADRs 0005, 0008, and 0009, and open question 4 and the MVP2 hosted bullet of `.context/plan.md`.

**B2.1 Admin token, baseline upload, body cap, cookie path** · host `claude` · tier worker-hard · depends B1, A1.4 · [card](cards/B2.1.md)
Goal: the server implements ADR 0014 and the cookie part of ADR 0013, with the token and guard enforced in a `fetch` wrapper before Hono, proven over HyperText Transfer Protocol (HTTP) against a real server.
Gate: `SERVER_GATES` with the new test files; `bun test tests/admin-token.test.ts tests/admin-baseline.test.ts tests/body-cap.test.ts tests/cookie-path.test.ts` passes.
Owns: `src/routes/admin.ts`, `src/config.ts`, `src/main.ts`, `src/app.ts`, `src/bootstrap.ts`, `src/oauth/session.ts`, `src/server.ts` (the token and body-cap options of `startServer`, serving the gated `fetch`, and its start log line; added by the lead on 2026-11-29), new `src/admin-gate.ts` and `src/body-cap.ts`, those four test files, `tests/harness.ts` (environment only), the `PUT /baseline` case of `tests/admin-guard-paths.test.ts`, the admin API section, the configuration table, and the admin API sentence of "As a container" in `README.md`, the threat model in `SECURITY.md`, and one sentence of ADR 0014 (the token's characters and an empty token file).

**B3 Durable Object store and its contract run in workerd** · host `claude` · tier worker-hard · depends B1 · [card](cards/B3.md)
Goal: `DurableObjectStore` implements `Store` on SQLite-backed Durable Object storage with a schema version and forward-only migrations, and passes the unchanged contract suite inside workerd.
Gate: `SERVER_GATES`; `bun test tests/store-durable-object.test.ts` runs every case of `tests/helpers/store-contract.ts` and passes.
Owns: `src/store/durable-object.ts` (new), `tests/store-durable-object.test.ts` (new), a test Worker under `tests/fixtures/do-store/` (new), `tests/helpers/store-contract.ts` only to accept an asynchronous factory, the tolerant-read sentence of ADR 0012, and the memory entry on the harness's SQLite row limit.

**B3.1 Both stores agree on the refresh-token index** · host `claude` · tier worker · depends B3 · [card](cards/B3.1.md)
Goal: replacing or deleting a token drops its refresh token from `MemoryStore`'s index only while the index still points at it, as the Durable Object store already does, proven by two new contract cases that both stores run (the lead's decision of 2026-11-28 on B3's question; no behavior over HTTP changes).
Gate: `SERVER_GATES`; `bun test tests/store.test.ts tests/store-durable-object.test.ts` passes with two more cases in each file.
Owns: `deleteUser` and `#insertToken` in `src/store/memory.ts`, two new cases in `tests/helpers/store-contract.ts`, and the comment above `#insertToken` in `src/store/durable-object.ts`.

**B2.2 Helpers and conformance send the admin token** · host `claude` · tier worker · depends B2.1 · [card](cards/B2.2.md)
Goal: the Node and Python helpers and the conformance round trip work against a mock that requires an admin token.
Gate: `NODE_GATES`; `PYTHON_GATES`; `SERVER_GATES`; the conformance suite passes against a local mock started with `ADMIN_TOKEN` (command in the card).
Owns: `clients/node/**`, `clients/python/**`, `conformance/round-trip.test.ts`, `conformance/target.ts`, and the helpers and Conformance sections of `README.md`.

**B4 Self-hosted Worker entry with a Durable Object** · host `claude` · tier worker-hard · depends B2.2, B3, B3.1, A5.1 · [card](cards/B4.md)
Goal: `wrangler deploy` from the repository gives a durable, admin-gated, single-tenant mock, proven in workerd, documented with an "Upgrading to 1.1.0" note, with a persisted-storage fixture for later releases.
Gate: `SERVER_GATES`; `bun test tests/worker.test.ts tests/worker-persistence.test.ts` passes; `bun x wrangler deploy --dry-run --outdir dist/worker` succeeds.
Owns: `src/worker.ts`, `src/bootstrap.ts` (only to accept a caller-built store), `wrangler.toml`, `tests/worker.test.ts`, `tests/worker-persistence.test.ts` (new), `tests/fixtures/do-storage-v1/` (new), the Worker section, path 3's row, and the Versioning section's upgrade note in `README.md`, a self-hosted section of `SECURITY.md` and the Worker clause of its threat model, and the stored-value bounds: the two length checks in `src/oauth/authorize.ts`, `tests/oauth-stored-bounds.test.ts` (new), the long-nonce case of `tests/oidc.test.ts`, a paragraph of ADR 0012, the status line of ADR 0004, and the endings of the index lines of ADRs 0003 and 0004; one sentence of ADR 0014 (the Worker's 2 MiB body cap); `.memory/miniflare5-dispatchfetch-under-bun.md` and its index row.

**B5 Owner: deploy the epic branch to a scratch Cloudflare account** · host `owner` · depends B4 · [card](cards/B5.md)
Goal: path 3's definition of done (section 1) holds on a real Cloudflare account, deployed with the current Wrangler 4 rather than the test harness's pin, and the Worker's CPU time per request is measured for decision D7's revisit trigger.
Gate: the owner's report quotes the five checks of the card, each as expected, and the median and 99th-percentile CPU time per request.

**B6 Epic B final PR: seam review, then a regular merge** · host `claude` · tier reviewer · depends B5, A5.4 · [card](cards/B6.md)
Goal: the epic branch merges into `main` after a seam review finds every Epic B goal met.
Gate: the lead-confirmed goal matrix lists each goal `met` and its Review is recorded; `gh pr checks N` green; the manager merges with a regular merge (section 0.4).

**B6.1 Store growth bounds and Epic B seam fixes** · host `claude` · tier worker-hard · depends none · [card](cards/B6.1.md)
Goal: no public request can make the store grow without bound (expired codes and sessions swept on write, at most 10,000 tokens per client, in both stores), so a delta seam review reads B6's goals G3 and G7 `met` before #130 merges.
Written by the lead on 2026-11-30 from B6's verdict, ready-with-fixes (ruling lead-b6-1); based on the epic branch, with README line 911 and `wrangler.toml` line 8 fixed in the same PR.
Gate: `SERVER_GATES`; the new contract cases fail on `bb47be4` and pass in Bun and workerd; no schema change; the delta seam review reads G3 and G7 `met`.
Owns: `src/store/durable-object.ts`, `src/store/memory.ts`, the doc comments of three methods in `src/store/types.ts`, `tests/helpers/store-contract.ts`, one sentence of ADR 0012, `SECURITY.md` line 39, README line 911 and one unobserved bullet, and `wrangler.toml` lines 8 and 15.

**B7 Release cut `1.1.0`** · host `claude` · tier worker-light · depends B6 · [card](cards/B7.md)
Goal and gate as A3.1, for `1.1.0`.

**B8 Owner: tag `v1.1.0`, release notes, verify** · host `owner` · depends B7 · [card](cards/B8.md)
Goal: `1.1.0` is public, moves `latest`, `1`, and `1.1`, and its release notes point to the README's upgrade note.
Gate: the registry checks for `1.1.0`, and `git ls-remote https://github.com/nemarOrg/orcid-mock refs/tags/v1 'refs/tags/v1.1.0^{}'` shows one commit.

### Epic C: hosted service (path 4), 1.2.0 (phases into `feature/issue-N-epic-hosted`; completed at CP4 on 2026-12-01)

The lead fixed the gates below at CP4 on 2026-12-01, with the owner's answers to Q7 to Q10 and Q15's pending answer (section 6).
CP4 triggers when B6 is done (Epic B is on `main`, so Epic C's branch can start from it), in parallel with the `1.1.0` release.

**C1 Hosted policy (ADR 0015) and threat model draft** · host `claude` · tier lead · depends B6, Q15 · [card](cards/C1.md)
Goal: ADR 0015 records the hosted policy with a number for every limit, from Q7 to Q10 and Q15, and `SECURITY.md` has the hosted threat model's draft.
Completed by the lead at CP4 on 2026-12-01 (ruling lead-cp4-1): CI tenants by GitHub Actions OIDC, 24 hours and at most 7 days, 10 creations an hour per repository, 300 a day and 100 live, per-tenant limits below ADR 0016's, the shared lab account on Workers Paid only, narrow tokens and required reviewers on both hosted environments, and two kill switches.
Gate: `SERVER_GATES`; the card's greps on ADR 0015 and `SECURITY.md`.

**C2 Tenant router, creation, renewal, TTL, limits, operations** · host `claude` · tier worker-hard · depends C1 · [card](cards/C2.md)
Goal: the hosted entry (`src/hosted.ts`, `wrangler.hosted.toml`) routes `/t/{id}` with tagged ids, creates tenants from GitHub Actions OIDC tokens, renews, expires, enforces the per-tenant limits, and serves the operator endpoints and kill switches in workerd; `1.1.0` storage, its signing key included, still opens; no schema version 2 (ruling lead-cp4-2).
Gate: `SERVER_GATES`; the card's Miniflare cases; both hosted dry runs.

**C3 Creation quotas and request budgets** · host `claude` · tier worker · depends C2 · [card](cards/C3.md)
Goal: ADR 0015's creation quotas (per creator, per day, live tenants) and per-tenant budgets hold for every request; no page for people (Q7).
Gate: `SERVER_GATES`; the card's Miniflare cases.

**C4 Security review, hosted threat model, policy text** · host `claude` · tier lead · depends C3, C5 · [card](cards/C4.md)
Goal: a `project:security-audit` review of the whole hosted surface finds no open Critical or High finding, and `SECURITY.md` and the `/policy` page carry the policy text the owner approves (Q10).
Gate: the audit report, the owner's approval in the board log, and `SERVER_GATES`.

**C5 Deploy workflows, staging, scheduled conformance probe** · host `claude` · tier worker-hard · depends C2 · [card](cards/C5.md)
Goal: `deploy-hosted.yml` deploys staging by dispatch and production from release tags, each through its own environment with a narrow token and a required reviewer, with the kill switches as inputs; `probe-hosted.yml` creates a tenant every 6 hours with no secret and runs the conformance suite against it.
Gate: actionlint and zizmor; a dispatched dry run with no environment; `SERVER_GATES`.

**C6 Owner: Cloudflare account, two environments, keys, DNS, staging** · host `owner` · depends C5, Q15, C15 (from step 3) · [card](cards/C6.md)
Goal: the dedicated domain's zone on the shared account, two narrow tokens, both environments with reviewers, staging deployed and its secrets set, a billing notification, a green staging probe, and a kill-switch drill.
Gate: the card's `gh api` and `curl` checks, never printing a value.

**C10 Creation authorization by owner allowlist, ADR 0024** · host `claude` · tier worker-hard · depends C3, C5 · [card](cards/C10.md)
Goal: only listed GitHub owners create tenants (`nemarOrg` at launch, others on request), each within 20 live and 60 a day, the burst guard keyed by owner, renewal rechecks the owner, a reserved probe pool (2 live, 8 a day) matched on the repository and the probe's exact workflow on `main`, and operator bulk deletion; fixes C4's H1, M1, and L2 (ruling lead-c4-1).
Gate: `SERVER_GATES`; the card's workerd cases; both hosted dry runs.

**C11 Redirect interstitial in the hosted mode, ADR 0025** · host `claude` · tier worker-hard · depends C2 · [card](cards/C11.md)
Goal: in the hosted mode a redirect to a host that is not loopback, `.localhost`, or `.test` shows a page with no script that names the target; paths 1 to 3 keep ORCID's direct redirect; fixes C4's M2 and risk R18 (ruling lead-c4-1, QH2).
Gate: `SERVER_GATES` with every existing test unchanged; the conformance suite against a local mock and a hosted tenant; the sandbox run after Epic C reaches `main`.

**C12 A tenant deletes itself** · host `claude` · tier worker-light · depends C10 · [card](cards/C12.md)
Goal: `DELETE {tenant}/__admin/tenant` with the tenant's token frees its live place at once, and the probe deletes its tenant after every run; fixes C4's L3.
Gate: `SERVER_GATES`; the card's workerd cases; the probe's dry run.

**C13 Hosted hardening from the security review's lows** · host `claude` · tier worker · depends C10, C11 · [card](cards/C13.md)
Goal: C4's lows A1 to A6: the kill switches come from the hosted environments' variables, so a release tag cannot undo one; the gate compares the environments' policy names; `nosniff` on every hosted answer and `Referrer-Policy: no-referrer` on the sign-in page and the interstitial; the sign-in page's banner; client secrets compared in constant time; `.dev.vars` ignored (ruling lead-c4-2).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; the card's cases.

**C14 Self-delete ordering and the delisting note** · host `claude` · tier worker-light · depends C12 · [card](cards/C14.md)
Goal: the tenant self-delete writes its tombstone before it removes the registry row, so a storage failure cannot bring a deleted tenant back, and `SECURITY.md` says what delisting an owner stops (CP5's delta review, L-1 and I-1; ruling lead-cp5-1).
Gate: `SERVER_GATES`; the card's workerd cases.

**C15 Hosted deploy secrets from Infisical, ADR 0026** · host `claude` · tier worker · depends C14, QI1b, QI1c, QI2b, QI3b, QI8 · [card](cards/C15.md)
Goal: the hosted deploys read their Cloudflare credentials from the owner's self-hosted Infisical, in one `run` step with no third-party action, through two new OIDC machine identities bound to each GitHub environment's immutable subject and to the deploy workflow, with separate deploy and worker folders, no GitHub secret, and no long-lived Infisical credential (ruling lead-inf-2, after advisor consult 4); Infisical is the source of record for the two Worker secrets; deploy tokens last one year (the owner's decision of 2026-12-02; ruling lead-inf-1).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; no `secrets.` left in the deploy workflow; C6's first staging deploy fetches from Infisical.

**C16 Infisical deploy projects in ADR 0026** · host `claude` · tier worker-light · depends C15, QI11 · [card](cards/C16.md)
Goal: ADR 0026, `RELEASING.md`, `SECURITY.md`, and the deploy workflow's comments say that each hosted environment's deploy values live in an Infisical project of their own, which its identity joins as a Viewer, and that the Worker secrets stay in the NEMAR project, with no behavior change (ruling lead-inf-7, after the Free plan refused a custom role).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; the workflow's diff touches comments only.

**C17 One Infisical deploy project and identity in ADR 0026** · host `claude` · tier worker-light · depends C16, the owner's decisions of 2026-12-02 · [card](cards/C17.md)
Goal: ADR 0026, `RELEASING.md`, `SECURITY.md`, and the deploy workflow's comments say that both hosted environments' deploy values live in the Infisical project `orcid-mock-hosted`, which one identity, `orcid-mock`, joins as a Viewer with the union of both environments' claims, that an approved staging run can read production's token and that GitHub's policies alone pair refs with environments (accepted residuals, risk R27), and that both tokens rotate whenever the identity's binding changes, with no behavior change (rulings lead-inf-8 and lead-inf-9).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; the workflow's diff touches comments only.

**C18 Hosted deploys without approval, the `.env` fix, and ADR 0027** · host `claude` · tier worker-hard · depends C17, Q16, OQ1 to OQ3 · [card](cards/C18.md)
Goal: the gate accepts `hosted-production` with or without a reviewer, reads the tag ruleset, and waits for the tag's Release run, and accepts `hosted-staging` without a reviewer once its policy is `main` alone; no Wrangler run loads a `.env` file; ADR 0027 states the accepted residuals once (decision D20, rulings lead-ad-1 and lead-ad-2).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; the gate's self-checks; production and staging dry runs report the protection check, and production's the tag ruleset, as passing.

**C19 Owner: the manager's machine account, one approval on `main`, staging without approval** · host `owner` · done 2026-12-03 (steps 3 to 5; steps 1 and 2 dropped by QM1) · [card](cards/C19.md)
Goal: the manager works through a write-role machine account and every PR into `main` needs one approval; after Epic C merges, staging's policy is `main` alone, the identity's `ref` claim drops the Epic C branch, both tokens are rotated, and staging deploys with no approval (decision D20).

**C20 Seam-review fixes before Epic C merges** · host `claude` · tier worker-light · depends C18 · [card](cards/C20.md)
Goal: the README and `SECURITY.md` call path 4 available from `1.2.0` on production's hostname, the ADR 0026 index line and the deploy workflow's log messages name the one Infisical identity, and `SECURITY.md` dates `main`'s one-approval rule from C19 (C7's seam review, findings 3 to 5; ruling lead-c7-1).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; the workflow's diff touches the six messages only.

**C7 Epic C final PR: seam review, then a regular merge** · host `claude` · tier reviewer · depends C4, C6, C10, C11, C12, C13, C14, C15, C16, C17, C18, C20 · [card](cards/C7.md)
Goal: the epic branch merges into `main` after a seam review finds every Epic C goal met.

**C21 A static landing page at `/` of the hosted service, ADR 0028** · host `claude` · tier worker · depends C7, QL1 · [card](cards/C21.md)
Goal: `GET` and `HEAD /` answer a static page with `/policy`'s headers and no script or form, built from constants and `PUBLIC_BASE_URL` only, which says what the service is, shows the README's tenant snippet (kept word for word by a test), says how to be allowlisted, and links to the README, the policy, and the repository; it answers before the kill switches and any limiter, as `/policy` does; ADR 0028 amends ADR 0015's "no page for people" (the owner's answer QL1; ruling lead-c21-1).
Gate: `SERVER_GATES`; the page's workerd and lifecycle cases; merged into `main` before C8 starts.

**C22 The hosted service refuses an `http` base URL outside test hosts** · host `claude` · tier worker-light · depends C21 (done) · [card](cards/C22.md)
Goal: `readHostedSettings` treats an `http` `PUBLIC_BASE_URL` whose host is not loopback or `.test` as a settings error, so the Worker answers `500 misconfigured` rather than building `http` links on `/`, `/policy`, and the tenant URLs; paths 1 to 3 keep accepting `http` (PR #183's review; ruling lead-c21-2); and `src/banner.ts`'s header comment names the landing page (ruling lead-c22-1).
Gate: `SERVER_GATES`; the workerd cases; merged into `main` before C8 starts.

**C23 No required approval on `main` and no machine account (QM1), ADR 0029** · host `claude` · tier worker-light · depends QM1, C19 · [card](cards/C23.md)
Goal: ADR 0029 records QM1 and amends ADR 0027 by its status line; `RELEASING.md` and `SECURITY.md` state staging on `main` alone with no reviewer since 2026-12-03, no required approval on `main`, and who pushes release tags (ruling lead-qm1-1).
Gate: `SERVER_GATES`; merged into `main` before C8 starts.

**C24 The deploy gate admits staging from `main` alone** · host `claude` · tier worker-light · depends C23 · [card](cards/C24.md)
Goal: the gate refuses staging from any ref but `main` and any `hosted-staging` policy set but exactly `main`, its self-checks make the old two-branch form fail, and `RELEASING.md` and `SECURITY.md` drop the Epic C branch's transition; ruled before `1.2.0` because the transition ended with C19 on 2026-12-03, GitHub's policy and the identity already refuse that branch (so the path could only pass the gate and fail at the Infisical login), `1.2.0` is the first release whose gate the public reads, and C8 cannot start before 2026-12-05 anyway (ruling lead-c23-1).
Gate: `SERVER_GATES`; `WORKFLOW_GATES`; a staging dry run passes; merged into `main` before C8 starts.

**C8 Release cut `1.2.0`** · host `claude` · tier worker-light · depends C7, C21, C22, C23, C24, A5.7, A5.9, A5.10 · [card](cards/C8.md)
Goal and gate as A3.1, for `1.2.0`.

**C9 Owner: tag `v1.2.0`, production deploys without approval, go live** · host `owner` · depends C8, CP5's go (its machine-account condition dropped by QM1) · [card](cards/C9.md)
Goal: path 4's definition of done (section 1) holds in production: `1.2.0` public, the production deploy approved, its secrets set, the release notes applied, and the production probe green.
Gate: the registry checks for `1.2.0`, the tag's Release and deploy runs, the production probe, `/policy`, and a made-up tenant's `404`.

## 5. Critical path and target dates

Targets, not deadlines; the risks in [`risks.md`](risks.md) carry the dates on which nobody may keep hoping.

| Milestone | Steps | Target |
|---|---|---|
| Plan approved, pack on `main` | Q0, P0 | 2026-11-30 |
| Security, fixture limits, and pins on `main` | A1.1, A1.4, A1.2 | 2026-12-02 |
| Trusted-publishing job on `main` | A4.1 | 2026-12-04 |
| `v1.0.0-rc.1` public | A2.1, A3.1, A1.5, A1.7, A3.2 | 2026-12-07; met 2026-11-30 |
| Sandbox green | A2.2 (and A2.3 and A2.4 if needed) | 2026-12-03 (2026-12-10 before CP1) |
| `v1.0.0-rc.2` on trusted publishing | A1.6, A4.2, A4.3 | 2026-12-04 (2026-12-11 before CP1) |
| `v1.0.0` public | A1.3, A5.1 to A5.5 | met 2026-11-30 (target 2026-12-11) |
| Epic B verified on a real account | B1 to B5 | met 2026-11-30 (target 2026-12-18) |
| Epic B on `main`, CP4 | B6 | met 2026-11-30, CP4 on 2026-12-01 (target 2026-12-21) |
| `v1.1.0` public | B7, B8 | met 2026-11-30 (target 2027-01-08) |
| `v1.2.0` live | C1 to C9 | 2027-02-12 |

Read at CP-W on 2026-11-30: the first three milestones were met on 2026-11-28 and 2026-11-29, ahead of their targets (P0 #69, A1.1 #95, A1.4 #100, A1.2 #99, A4.1 #102), and rc.1 waits only on the owner's A3.2; no target moved (risk R10).
Later that day A3.2 went back to wait for A1.7, the unscoped rename (decision D18); A1.7 is about half a day, so the rc.1 target of 2026-12-07 still stands.
Read at CP1 on 2026-11-30: rc.1 went public that day (A3.2, Release run 46386483765 at `a2cbcd5`), a week before its target, so the three Track A milestones after it move a week earlier.
The sandbox-green date follows A2.3, a one-day card in progress since CP-S, with its review and the sandbox rerun; rc.2 follows a day later (A4.2's two hours, then the owner's half day of A4.3); and `1.0.0` keeps its week after rc.2 (A1.3 merged on 2026-11-29, and A5.1 is ready).
Epic B's dates stay: B6 waits for B5 (2026-12-18) as well as A5.4, and nothing from Epic B reaches `main` before `v1.0.0` (decision D2), so `1.1.0` and `1.2.0` stay too.
The dates in [`risks.md`](risks.md) stay as they are (R1 on 2026-12-19, R5 on 2026-12-10): they are the days on which nobody may keep hoping, not targets.

The critical path is Q0, P0, A1.1, A1.2, A4.1, A3.1, A1.5, A1.7, A3.2, A4.2, A4.3, A5.2, A5.5, A5.3, A5.4, then B6, then CP4 and all of Epic C.
A1.4 runs beside A1.1, A1.2, and A4.1, and joins the critical path at A3.1 only if it takes longer than they do (risk R21).
A1.6 merged on 2026-11-30 (PR #112, `d13a969`), before A3.2 was done, so it never joined the critical path, and A4.2 keeps it in Depends, already met (CP1).
A2.4, written at CP-S's second reading on 2026-11-30 after A2.3's merge, joins the critical path at A4.2 in the same way; with Q13 answered by 2026-12-01 it is one round and the sandbox-green target of 2026-12-03 holds, and with its observe round it is two, which can move that target and rc.2's by a day.
A2.3, completed at CP-S on 2026-11-30, joins the critical path at A4.2: rc.2 must carry the token replies of ADR 0019, which `1.0.0` freezes, and A2.3's target is the sandbox-green date, 2026-12-03 since CP1, a day before rc.2's; from CP1 it is the only step A4.2 still waits for.
The owner's steps and answers are the likeliest delays; the manager notifies on each the tick it becomes ready, and at most once a day after.

## 6. Open judgment calls for the owner

Each is on the board as a question with the same identifier.
Six are asked now, in one batch; five are asked later at the named moment; Q11 (A4.1, 2026-11-28, on the board), Q12, Q13, and Q15 (below) came up during the work.

### Now (before the first dispatch)

| ID | Question | Options (recommendation first) | Needed by |
|---|---|---|---|
| Q0 | Do you approve this plan as written, including its budgets (30 agents a day, 10 advisor consults), the parity (no Sonnet; Fable only on section 0.6's triggers), and the merge authority of section 0.4 (you merge release cuts, epic final PRs, and the pack PR; you do every tag)? | **Approve as written**; approve with changes you state; not yet | 2026-11-30 |
| Q1 | Does the npm organization `nemarorg` exist under your control? | **It exists, proceed**; create the free organization `nemarorg` on npmjs.com now; rename the scope before anything is public (every manifest, the README, and the Action change) | 2026-12-01 |
| Q2 | How are the two npm packages first created, at rc.1 (decision D5)? | **You publish both rc.1 tarballs by hand with `bun publish` and interactive 2FA, no token stored**; the same by hand with a seven-day bypass token, deleted right after (it may be refused for a first publish); the same by hand with the npm command line (`npm login`, `npm publish --otp`) | 2026-12-01 |
| Q3 | May the Release workflow's `npm` job use the npm command line, the only exception to Bun-only (ADR 0010)? | **Yes, for `npm publish` and `npm dist-tag` with trusted publishing**; stage-only tokens with `npm stage publish` and your 2FA approval on every release (still the npm command line, plus a 90-day secret); wait for `bun publish` to gain OIDC (oven-sh/bun#22423 is open; automated npm publishing would stop around January 2027) | 2026-12-02 |
| Q4 | Where do paths 3 and 4 run, and does Epic B start now? | **Cloudflare Workers with Durable Objects, and Epic B starts now on its own branch, with Track A first and nothing on `main` before `v1.0.0`**; Cloudflare, but hold Epic B until `1.0.0` is public; a container on NEMAR infrastructure instead (the lead re-plans Epics B and C) | 2026-11-30 |
| Q5 | What does `1.0.0` promise about change (decision D15)? | **A README "Versioning" section names the public surface; additive changes and fidelity corrections are minors called out in the release notes; breaking the named surface is a major; `SECURITY.md` supports the latest minor of the latest major**; the same, but fidelity corrections that change a response are majors; no written policy | 2026-12-07 |

### Owner answers, 2026-11-28

Recorded in the board log's Decisions; each question is closed on the board.

| ID | Answer | Effect on the plan |
|---|---|---|
| Q0 | Approve as written | The plan, its budgets, parity, and merge authority stand; the owner merges PR #69 as step P0 |
| Q1 | "We have it on ../nemar-cli, the same org will make this" | The npm account behind nemar-cli (which publishes `nemar-cli` through trusted publishing) owns the packages; A2.1 confirms the `@nemarorg` scope, and renaming the scope stays a stop condition there, not a question. Corrected on 2026-11-29: the owner named that account's own scope, `@nemar-org`, so A1.5 renames the packages (decision D17) |
| Q2 | "I make oidc for it" | Decision D5: OIDC from rc.1 if npm allows a trusted publisher before a package exists (checked in A2.1), else a minimal hand creation first; a hand-used bypass token is the last resort |
| Q3 | Yes | A4.1 writes ADR 0010 with nemar-cli's `npm-publish.yml` as precedent |
| Q4 | Cloudflare; Epic B starts now; nothing from it on `main` before `v1.0.0`; "we can also use NEMAR infra if that would cost a lot of CPU time" | Decision D7's revisit trigger at CP2, recorded in ADR 0011; B5 measures CPU time per request |
| Q5 | Minor for fixes | A5.1 as written: a README "Versioning" section, additive changes and fidelity fixes as minors in the release notes, the latest minor gets security fixes |

### Later (asked at the named moment)

| ID | Asked | Question | Options (recommendation first) | Needed by |
|---|---|---|---|---|
| Q6 | 2026-12-08, only if the sandbox client is still not registered (A2.2's first Acceptance command) | The sandbox client cannot be registered; what gates `1.0.0`? | **Keep the full sandbox run as the gate and let `1.0.0` slip**; accept an anonymous-only run, which skips the token and authenticated-read cases (the lead then edits A2.2's acceptance) | 2026-12-10 |
| Q7 | CP2 | Who is the hosted service for, and how do they create a tenant (decision D11)? | **CI jobs and preview deploys: `POST /tenants` with a GitHub Actions OIDC token (per-repository quota; the probe uses it) and admin-token renewal up to a maximum lifetime; no public page**; the same plus a Turnstile-protected page for people; a Turnstile page only (the probe then needs its own credential, and CI cannot create tenants) | 2027-01-08 |
| Q8 | CP2 | Which hostname serves the hosted mode (decision D12)? | **A dedicated registrable domain, outside `nemar.org`**; the Worker's `workers.dev` address only | 2027-01-08 |
| Q9 | CP2 | Which Cloudflare account and plan host it? | **A dedicated account on Workers Paid (5 US dollars a month) with a billing alert and the `CREATION_ENABLED` and `SERVING_ENABLED` switches**; a dedicated account on the Free plan (account-wide daily caps of 100,000 requests and 100,000 rows written fail hard until 00:00 Coordinated Universal Time (UTC)); NEMAR's existing account (shares its caps or its bill with the production `nemar-api` Worker) | 2027-01-08 |
| Q10 | CP2 | Who approves the hosted service's policy text (best effort, fictional data only, deletion at TTL, abuse removal, contact)? | **You, from C4's draft**; NEMAR's institutional review as well, which adds its own lead time | 2027-01-08 |
| Q12 | 2026-11-29, with A2.1's answers | On which day do you add the two npm trusted publishers (decision D5)? | **On rc.2's tag day, in A4.3: rc.1's run publishes nothing to npm, and a configuration expires unless it publishes within two days**; on rc.1's day as you planned, and A4.3 removes and adds both again if rc.2 is tagged more than two days later; on rc.1's day, with rc.2 tagged within two days of it (A4.2 and the CP1 decision then come first, the same or the next day) | A3.2's day |
| Q13 | 2026-11-30, at CP-S's second reading (rerun 46399126638) | What does the sandbox's client-credentials reply hold in `orcid` (card A2.4)? Run the three commands below in your own terminal, in zsh or bash: they read the client id and secret from you, send the secret on standard input so that it is never an argument, and print one line that names the kind of value and prints it only if it is an iD; tell the manager that line | **Run it and report the line: about a minute, and A2.4 then needs one round**; leave it to A2.4's observe round, which costs an extra pull request, its review, and a sandbox run | 2026-12-01 (after that, A2.4 starts with its observe round) |
| Q15 | 2026-12-01, at CP4, after Q9's answer | Is the lab organization's shared Cloudflare account, which Q9 chose for the hosted mode, on Workers Paid? (Say only yes or no; never its name or id.) | **Yes, Workers Paid: C1 to C6 proceed as written, with ADR 0015's bound (about 1 million requests a day, at most about 55 US dollars a month) and a 20-dollar billing notification**; no, the Free plan: path 4 does not deploy there, because its 100,000 requests a day are shared with `nemar-api` and the other projects (decision D7, risk R17), and the lead re-plans path 4 (a Paid plan, or NEMAR infrastructure) | before C1 is dispatched |
| QI1 | 2026-12-02, with the owner's Infisical decision | Which Infisical site holds the NEMAR project? | **Infisical Cloud, in the region the project already uses (say US or EU)**; a self-hosted instance (give its address) | before C15 |
| QI2 | 2026-12-02 | Which project slug, which two environment slugs, and which folder path hold the hosted secrets? (Slugs and paths only, never a secret.) | **Two environments named for the hosted ones (for example `staging` and `prod`) and one folder, `/orcid-mock-hosted`**; your existing layout | before C15 |
| QI3 | 2026-12-02 | Do machine identities with GitHub OIDC authentication exist for this, or will you create them? | **You create two, one per hosted environment, OIDC only, bound exactly as C15 says (subject, `repository_id`, `environment`, audience, 10-minute tokens, read access to one folder)**; one identity for both (rejected by the lead: the staging job could then read production's token) | before C15 |
| QI4 | 2026-12-02 | Who may read the hosted secrets in that project? | **Only you and the two machine identities**; also named NEMAR administrators (name a role, never a person here) | before C6, step 3 |
| QI5 | 2026-12-02 | Does the organization's GitHub Actions policy allow `Infisical/secrets-action`? | **Yes, or you add it to the allowed actions**; no: C15 stops and the lead re-plans the fetch | before C15 |
| QI1b | 2026-12-02, after QI1 (self-hosted) | May the self-hosted Infisical address appear in the public workflow? | **No: it stays in each environment's `INFISICAL_DOMAIN`, and the workflow pins its digest**; yes, write it in the workflow | before C15 |
| QI1c | 2026-12-02 | Is the self-hosted instance reachable from GitHub-hosted runners over the internet, with its OpenID Connect login enabled? | **Yes**; no: C15 stops and the lead re-plans (for example a self-hosted runner, or GitHub secrets after all) | before C15 |
| QI2b | 2026-12-02, after QI2 (`dev` and `prod`) | Map `hosted-staging` to `dev` and `hosted-production` to `prod`, each with the folders `/orcid-mock-hosted/deploy` and `/orcid-mock-hosted/worker`? | **Yes**; another mapping or path (say which) | before C6, step 3 |
| QI3b | 2026-12-02, after QI3 (reuse the existing identity) | May we create two new identities dedicated to these deploys, leaving the existing one with its app? | **Yes, two new ones: reusing the existing identity would break its app's binding or widen it to both apps, and one identity for both environments lets staging read production's token**; reuse it anyway (the lead advises against it) | before C6, step 3 |
| QI6 | 2026-12-02 (advisor consult 4) | Does the instance keep audit logs of logins, secret reads, and identity changes, and for how long? | **Yes, for at least a year (the token's life)**; shorter (say how long) | before C15 |
| QI7 | 2026-12-02 (advisor consult 4) | How many administrators do the Infisical organization and the NEMAR project have, by role? (Counts only, no names.) | **A count you are content to trust with a production deploy token** | before C6, step 3 |
| QI8 | 2026-12-02 (advisor consult 4) | When a deploy cannot run, which emergency stop is the default? | **Set the environment's `SERVING_ENABLED` first, then the dashboard's**; a zone firewall rule blocking the hosted hostname | before C9 |
| QI9 | 2026-12-02, after QI7 | Your Infisical organization has a machine identity with the organization Admin role, last used about four months ago, which can read the hosted deploy tokens. Delete it, or narrow it, before a deploy token is stored? | **Delete it if nothing uses it; if an app needs it, give it a project role that cannot read `/orcid-mock-hosted`, and rotate its credential**; keep it as it is (then whoever holds its credential can read both deploy tokens, with no audit log to show it) | answered: Keep it (the owner, 2026-12-02, after the Free plan refused to pin it to loopback): a recorded residual in ADR 0026 |
| QI10 | 2026-12-02, after QI6 | Infisical's Free plan shows no audit log, so reads of a deploy token cannot be reviewed. Keep the tokens' one-year lifetime? | **Keep one year if QI9 removes or narrows the Admin identity, reviewing the Cloudflare account's audit log at each rotation**; go back to 90 days, or upgrade Infisical to a plan with audit logs | answered: Keep one year (the owner, 2026-12-02) |
| QI11 | 2026-12-02, after C6, step 3 (ruling lead-inf-7) | Infisical's Free plan has no custom roles, and its Viewer role reads a whole project, so the two deploy identities can be kept from the Worker secrets and from each other's token only if each hosted environment's Cloudflare token and account id sit in a project of their own. Create two new Infisical projects, one per hosted environment, holding only those two values, with the Worker secrets left in the NEMAR project? | **Yes, two deploy projects**: no code change and no cost; C6, step 3, creates them and C16 rewords ADR 0026; upgrade Infisical to Enterprise for a custom role in the NEMAR project (C6 as first written; C16 not needed); put the deploy token and account id back in GitHub environment secrets, with Infisical kept as the Worker secrets' record (a new card reverts C15's fetch and amends ADR 0026) | answered: two deploy projects (the owner, 2026-12-02; C16), then superseded the same day by the owner's decision of one deploy project, `orcid-mock-hosted`, both identities Viewers, the cross-read accepted (ruling lead-inf-8; C17; risk R27) |
| Q16 | 2026-12-02, after the owner's request in the session (decision D20, ruling lead-ad-1) | You asked for hosted deploys without your approval. Which deploys should run without it? | **Production only, on its release tag**: a pushed `vX.Y.Z` tag deploys production once that tag's Release run passes, as the release already does (ADR 0022); only repository admins can push such a tag, so the tag is your approval; staging keeps your approval, because it runs from branches more people can push to and its Infisical identity can also read production's token; one code card (C18), no change in Infisical or Cloudflare; staging and production both: staging would also deploy from `main` with no approval, which needs two Infisical identities and two projects again, branch protection on `main` as its only barrier, and an advisor consult first, and anyone who can merge to `main` could then put any code on a Worker whose token can bind other projects' storage on the shared Cloudflare account; keep your approval on both (no change) | answered: Both (the owner, 2026-12-02); see OQ1 to OQ3 and decision D20 |

Q13's commands, run in order; the second line is one command:

```bash
printf 'client id: '; read -r CID; printf 'client secret: '; read -rs CSEC; echo
printf %s "$CSEC" | curl -sS https://sandbox.orcid.org/oauth/token -H 'Accept: application/json' --data-urlencode "client_id=$CID" --data-urlencode 'client_secret@-' -d grant_type=client_credentials -d scope=/read-public | CID="$CID" jq -r 'if (has("access_token") | not) then "error: " + (.error // "no token") elif (has("orcid") | not) then "no orcid key" elif .orcid == null then "null" elif (.orcid | type) != "string" then "a " + (.orcid | type) elif .orcid == env.CID then "the client id" elif (.orcid | test("^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$")) then "iD: " + .orcid else "another string (not printed)" end'
unset CID CSEC
```

It prints one of `no orcid key`, `null`, `the client id`, `iD: ` and the iD, `another string (not printed)`, `a TYPE`, or `error: ` and the error code, and a network failure goes to standard error; the access token is never printed.
It prints an iD on its pattern alone, without the check-character test of A2.4's observe round, because it prints the iD in full and the manager compares it with A2.4's value.

### Owner answers, 2026-12-01

Recorded in the board log's Decisions; read by the lead at CP2 and CP4 (rulings lead-cp2-4 and lead-cp4-1).

| ID | Answer | Effect on the plan |
|---|---|---|
| Q7 | The recommended option: CI jobs, `POST /tenants` with a GitHub Actions OIDC token, a quota per repository, renewal with the admin token up to a maximum lifetime, no page for people | ADR 0015 (C1) records it; C2 builds creation and renewal; C3 builds the quotas and no page |
| Q8 | The recommended option: a dedicated registrable domain outside `nemar.org` | A zone on the shared account (C6); both hosted Workers keep `workers_dev = false` |
| Q9 | Neither dedicated option: the lab organization's existing Cloudflare account, which already hosts NEMAR and several other projects | Q15 asks its plan; ADR 0015 gives the hosted Workers their own names, namespaces, and narrow, expiring tokens, required reviewers on both hosted environments, a request bound, a billing notification, and kill switches, and records the residual risk that a deploy token reaches every Worker on the account (risk R17) |
| Q10 | The recommended option: the owner approves the policy text from C4's draft | C4 records the approval with `MB decide --by owner` |
| QH1 | Listed owners only: an allowlist of GitHub owners, `nemarOrg` at launch, others added on request by a GitHub issue; per-owner caps and a reserved probe pool | C10 (ADR 0024) |
| QH2 | An interstitial with no script for every redirect target that is not loopback; loopback, `.localhost`, and `.test` redirect directly | C11 (ADR 0025) |
| QI6, QI7 | Infisical's Free plan, with no audit log view (storage reported on); one user (Admin) and two organization machine identities, one with the organization Admin role, one with no access (read by the manager in the dashboard, counts only, 2026-12-02) | No Infisical audit review is claimed (a residual); QI9 and QI10 gate C6, step 3 (ruling lead-inf-4) |
| OQ1 to OQ3 (advisor consult 5) | One Infisical project and identity stay, staging reading production's token accepted ("don't be too skeptical"); one required approval on every PR into `main` (OQ2, superseded by QM1 on 2026-12-03); the two apps with administration write on every repository stay; every admin account and app is the owner's own, so the plan stays lean | C18 and C19 (ruling lead-ad-2); ADR 0027 states the residuals once; the advisor's hardening items are optional notes |
| QM1 | No machine account and no required approval on `main`; the manager keeps the owner's admin credential, and CI and the review panels stay the gate (2026-12-03) | Supersedes OQ2, QC2's write-role machine-account condition, and CP5's condition for C9; C19's steps 1 and 2 dropped; C9 patched; C23 writes ADR 0029 (ruling lead-qm1-1) |
| QL1 | Yes, a small static page at `/` of the hosted service, in `1.2.0` (2026-12-02) | C21 (ruling lead-c21-1), before C8; ADR 0028 |
| QI1 to QI5 | Self-hosted Infisical; the existing NEMAR project, environments `dev` and `prod`; an existing identity of another app (not reused, QI3b); readers the owner and NEMAR's project administrators; all actions allowed | C15 and C6 follow lead-inf-2 (advisor consult 4 applied); the trust base widens (ADR 0026) |
| 2026-12-02 (a decision, not a question) | Deploy tokens expire after one year, not 90 days; the hosted secrets move to the owner's NEMAR project in Infisical | C15 (ADR 0026), C6 and C9 patched; advisor consult 4 reviews C15 before dispatch (ruling lead-inf-1) |

## Appendix A. Pack review dispositions

Two fresh reviewers read the pack on 2026-11-28: an executability reviewer (24 findings, E1 to E24) and a design reviewer (17 findings, D1 to D17).
Outcomes: 36 fixed, 4 fixed and turned into an owner question, 1 rejected as a false positive.
"Fixed" names where; every factual claim a fix relies on was checked on 2026-11-28 unless the row says otherwise.
The owner's answers of 2026-11-28 later refined D1's outcome: OIDC from rc.1 where npm allows it, the hand creation as the fallback (decision D5, section 6).

| ID | Severity | Finding (short) | Disposition |
|---|---|---|---|
| E1 | Critical | The runbook never says how to reach the lead | Fixed: runbook section 2, "Reach the lead" (Agent call at lead tier, own worktree, branch off `docs/production-plan`, returns a commit the manager merges and records with `decide`); plan section 0.6 |
| E2 | Critical | Lead and manager write the same worktree | Fixed: the lead works in `/Users/yahya/Documents/git/nemar/orcid-mock-lead`; the board moved to its own branch and worktree (D14); only the manager commits in `PACK` |
| E3 | Important | Pack paths do not exist in worktrees made from `main` | Fixed: new step P0 puts the pack on `main` before any dispatch (A1.1 and B1 depend on it); board-log references are absolute `BOARD` paths |
| E4 | Important | The first docs PR touches files outside the manager's merge authority | Fixed: the owner merges P0 (plan section 0.4); the narrow rule applies to later checkpoint PRs |
| E5 | Important | A4.1 could dispatch before CP1 re-checks it | Fixed by the restructure: A4.1 now runs before rc.1 and verifies npm's documentation itself; CP1 now gates A4.2 (runbook section 6, "Gates on answers") |
| E6 | Important | Seam-review steps had no handler for partial or unmet goals | Fixed: runbook section 7, "A seam review returns" (lead confirms; non-met blocks the step and calls the lead for a fix card; delta seam review after) |
| E7 | Important | No exact command for the epic final PR; no rule for a red epic sync | Fixed: runbook section 3, "Epic final PR" (`gh pr create` with a `Closes #` per phase sub-issue) and "Epic sync" (red resets the local merge and goes to the advisor) |
| E8 | Important | Bookkeeping covered only Epic B | Fixed: runbook section 3 parameterizes both epics with exact issue titles, branches, and worktree paths |
| E9 | Important | Nothing reruns the sandbox after A2.3; `--limit 1` may read the Monday run | Fixed: runbook section 8, "After A2.3 merges" and "Run lookup" (run id from the dispatch's URL, else `--event workflow_dispatch --commit`; `gh run watch --exit-status`) |
| E10 | Important | "Twelve reads" is stale; the log has 14 lines | Rejected as a false positive: `READS` in `conformance/conformance.test.ts` has six entries at `15ea4b4` (A1 to A6, B1 to B6, twelve lines); the gate is tightened anyway from "at least 12" to "exactly 12" (A2.2, plan D6) |
| E11 | Important | Q6 and Q7 offered answers that contradict the plan, ungated | Fixed: the release-cut merger question is gone (merge authority is part of Q0); the sandbox fallback (now Q6) sends a non-recommended answer to the lead before A2.2 can finish; every non-recommended answer goes to the lead (runbook section 6) |
| E12 | Important | Owner-step timeboxes would spend advisor consults | Fixed: plan section 0.7 and runbook section 7: an owner timebox only re-notifies, once a day |
| E13 | Important | Four advisor consults cannot cover the mandatory triggers | Fixed: limit raised to 10 (plan section 0.6, board), and the authorization trigger narrowed to a Critical or High finding, or a failing authorization test (runbook section 7) |
| E14 | Important | B4 and A5.1 both edit README's path table | Fixed: B4 depends on A5.1, and the epic sync after every Track A merge brings the table in (queue.md) |
| E15 | Important | Collisions on `AGENTS.md` and `.context/plan.md` missing | Fixed: queue.md rows for P0 with A4.1 and B1 |
| E16 | Suggestion | Run lookups may read the wrong run | Fixed: runbook section 8, "Run lookup" (`--branch vV --event push` for tag runs; dispatch URL or `--commit` for dispatches); owner cards point to it |
| E17 | Suggestion | `--jq '.[0].conclusion'` is empty while running | Fixed: release-cut cards take the run id from the dispatch and use `gh run watch RUN --exit-status` |
| E18 | Suggestion | Branch names derived from the slug did not match cards | Fixed: runbook section 3 uses each card's Branch and Worktree fields verbatim, N substituted |
| E19 | Suggestion | `[skip ci]` on the docs branch would block its PR | Fixed: no `[skip ci]` anywhere; board on `production-board`, where no workflow runs (D14) |
| E20 | Suggestion | First tick did not check the owner's approval | Fixed: runbook section 5, step 2 (Q0 closed "approve", else ask and stop) |
| E21 | Suggestion | Unclear whether review panels take worker slots | Fixed: runbook section 6; reviewers spend Agents today and take no slot; the board's slot note says so |
| E22 | Suggestion | A scratch `uv init` under `tmp/` could be committed | Fixed: A5.1 uses `$(mktemp -d)` |
| E23 | Suggestion | Only B1 had an em-dash gate | Fixed: worker preamble rule for every card that edits Markdown, and the gate line in A4.1, A5.1, B2.1, B2.2, B4; the check greps the em-dash's bytes with plain `grep` and requires exit status 1, because the system `grep` has no `-P` (checked on this machine), which had also made B1's original gate pass vacuously; the preamble's form counts added lines in the diff, so it needs no word splitting and works in zsh |
| E24 | Suggestion | CP5's outcomes were not encoded as dependencies | Fixed: checkpoints CP4 and CP5 add fix cards to C7's Depends and re-run `card` on C7 and C8 |
| D1 | Important | A bypass token may be refused for a first publish | Fixed and turned into question Q2: A4.1 moves before rc.1; the owner publishes rc.1 by hand with 2FA; trusted publishers are added on rc.2's day (the reviewer's sequence would have let them expire, since rc.1's run skips npm); the bypass token is a hand fallback (D5, A3.2, A4.3). Whether a bypass token may create a package is unverified, so the plan works either way |
| D2 | Important | Workers plans and Free caps are account-wide; NEMAR's account runs `nemar-api` | Fixed and turned into question Q9 (account and plan in one question, recommending a dedicated Paid account); Free caps verified on Cloudflare's pricing page; risk R17 |
| D3 | Important | The rate-limit binding cannot express an hourly quota | Fixed: D11 (limiter Durable Object for the hourly quota, binding as a 60-second burst guard; 10- or 60-second periods verified); C3 rewritten |
| D4 | Important | Staging and production share one environment and token | Fixed: D11 and C1, C5, C6 (two environments, Workers, and tokens) |
| D5 | Important | Turnstile-only creation excludes CI and the probe; no renewal | Fixed and turned into question Q7: D11 recommends GitHub Actions OIDC creation and admin-token renewal; C2 and C3 follow the answer |
| D6 | Important | Nobody can list, find, or delete a tenant | Fixed: D11 (operator token, `DELETE /tenants/{id}`, `SERVING_ENABLED`, a minimal registry); C1 and C2 |
| D7 | Important | The token check sits in the same wildcard middleware as the advisory | Fixed: D10 and B1, B2.1 (a `fetch` wrapper before Hono, matching the path as Hono decodes it; Hono's `getPath` uses `decodeURI`, checked in `node_modules/hono/dist/utils/url.js`); `%5F` and `%61` variants added to A1.1 and B2.1 |
| D8 | Important | Persistent storage has no schema version | Fixed: D8 and B1, B3, B4 (`schema_version`, forward-only migrations, tolerant reads, frozen class name, a `1.1.0` storage fixture opened from `1.2.0`); C2 |
| D9 | Important | `1.0.0` freezes an undefined public surface | Fixed and turned into question Q5: D15; A5.1 adds README "Versioning" and a supported-versions line; B4 adds "Upgrading to 1.1.0"; B8 links it from the release notes; B2.1 and B4 keep exports additive |
| D10 | Important | The security review could precede creation and deploy code | Fixed: C4 depends on C3 and C5 |
| D11 | Suggestion | A1.3 sits on rc.1's critical path; R1 overstates the cliff | Fixed: A1.3 off the release path (before A5.2), A4.1 dispatchable after A1.2, a release freeze keeps tags clean (plan section 0.4); R1 reworded |
| D12 | Suggestion | `next` stays on rc.2 forever after `1.0.0` | Fixed: A4.1 requires npm 11.21.0 or later (verified in npm's documentation) and moves `next` forward on stable releases; A4.3 enables "Allow npm dist-tag" |
| D13 | Suggestion | `--admin-token` leaks through argv; the body-cap setting is unnecessary | Fixed: D10, B1, B2.1 (`ADMIN_TOKEN` or `--admin-token-file`; the cap is a code option with an 8 MiB default) |
| D14 | Suggestion | ADR 0013's reasoning is inaccurate; random ids reach objects | Fixed: D9 and B1 (cookie path is hygiene, isolation is per-object; the real objection to subdomains is `Host` routing; ids carry an HMAC tag checked before any object is addressed) |
| D15 | Suggestion | Open redirects on a NEMAR subdomain; "add a CSP" is wrong | Fixed: D12 and Q8 (no `nemar.org` option; the existing CSP at `src/oauth/authorize.ts:261`, verified, stays); C4 reviews redirect exposure; risk R18 |
| D16 | Suggestion | C1 could start after B5, weeks earlier | Fixed, adjusted: C1 depends on B6, not B8, because Epic C's branch must start from `main` with Epic B merged; CP4 triggers on B6 |
| D17 | Suggestion | Self-hosters inherit the test harness's Wrangler pin | Fixed: B4's README decouples the deploy command (`bun x wrangler@4`) from the pin, and B5 proves a deploy with it |
