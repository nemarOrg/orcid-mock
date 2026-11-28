# Production plan: every distribution path usable

**Status:** proposed, awaiting the owner's approval and the pack review (Appendix A)
**Date:** 2026-11-28
**Lead:** plan lead, Opus at `xhigh`
**Seeded by:** [`advisor-2026-11-28.md`](advisor-2026-11-28.md), a long-horizon advisor consult (strong input, not binding; where this plan differs, section 3 says why)

The owner's goal, in the owner's words: "make sure we can set up the service so people can actually use it".
This plan takes orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service, from a finished first minimum viable product (MVP1) that nobody can install
to all four distribution paths of [`.context/plan.md`](../../plan.md) in production.
A mechanical manager runs it with the `project:manager-loop` skill; phase work follows `project:epic-dev`.

Files in this pack:
[`runbook.md`](runbook.md) (the manager's tick and event handlers),
[`cards/README.md`](cards/README.md) (the worker preamble) and one card per step under [`cards/`](cards/),
[`queue.md`](queue.md) (slots and collisions),
[`checkpoints.md`](checkpoints.md),
[`risks.md`](risks.md),
and the state in [`board.md`](board.md) with its history in [`board-log.md`](board-log.md).

## 0. How the manager uses this plan

### 0.1 Start prompt and pacing

Start Claude Code in `/Users/yahya/Documents/git/nemar/orcid-mock-plan` with Opus at `medium` effort (the manager is a mechanical driver, not the lead), and enter:

```text
/loop You are the manager of orcid-mock, production track.
Run one tick of the runbook at /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/runbook.md, exactly as written, using the project:manager-loop skill.
The state is the board beside it: /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/board.md.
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

### 0.3 Precedence

1. The owner's later instructions override this plan; the manager records each with `decide <text> --by owner`.
2. The repository's [`AGENTS.md`](../../../AGENTS.md) and [`.rules/`](../../../.rules/) override this plan, with two explicit exceptions:
   - branches are brought up to date by merging the base in, never by rebasing (the skill's rule; `.rules/git.md` suggests a rebase, which breaks review rounds on a pushed branch);
   - this docs branch merges into `main` with a regular merge, because it lives on after each merge (section 3, D14).
3. The owner's global instructions (`~/.claude/CLAUDE.md`) set the model routing in section 0.6 and the commit rules in the worker preamble.
4. A card overrides nothing above it; a card that seems to contradict them is a stop condition.

### 0.4 Merge authority

| Pull request (PR) | Who merges | How |
|---|---|---|
| A Track A step PR into `main` that is not a release cut (A1.1, A1.2, A1.3, A2.3, A4.1, A5.1) | the manager, after the merge gate | squash |
| An Epic B or Epic C phase PR into its epic branch | the manager, after the merge gate | squash |
| A review-fix PR into the PR branch it fixes | the manager, after its delta review | squash |
| A checkpoint docs PR from `docs/production-plan` into `main` that touches only `.context/plans/production/**` | the manager, after a one-reviewer review | regular merge |
| A release-cut PR (A3.1, A4.2, A5.3, B7, C8): the version bump that the owner tags next | the owner, then the owner tags | squash |
| An epic's final PR into `main` (B6, C7) | the owner, after the seam review | regular merge |
| A PR in another repository (A6, in nemar-cli, which deploys from `main`) | the owner | that repository's rule |

The manager never pushes a tag, never approves a GitHub environment deployment, and never merges anything that publishes or deploys.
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
| lead | Opus at `xhigh` | design records, outline cards at checkpoints, first-level advice |
| reviewer | Opus at `medium` | every `project:pr-review-toolkit` reviewer, seam reviews |
| frontier | Fable | only on the triggers below |

Frontier triggers (the advisor role only, one read-only consult each, spent from the Advisor consults budget):

1. The lead-tier advisor cannot decide (it returns no verdict, or its verdict and the lead disagree).
2. The same item has looped three times (two failed approaches and one advisor ruling that also failed).
3. The anticipation pass at checkpoints CP2 and CP4 (section 0 of [`checkpoints.md`](checkpoints.md)), which is the long-horizon planning of this production track that the owner named.

With none of these, the lead tier is the advisor, and a question the lead tier cannot settle goes to the owner.

Budgets, for the owner's approval with this plan (the board's Budget table holds them; `spend` refuses to pass them):

| Item | Proposed limit | Basis |
|---|---|---|
| Agents today | 30 | three worker slots and one lead slot; a step costs about six agents (one implementer, a panel of up to three, one delta reviewer, about one fix dispatch); four merged steps a day is about 24, plus a seam review or an advisor; below the hard cap of 40 in `project:agent-fanout` |
| Agents this wave | 15 | the template default; this plan names no wave (section 3, D13), so it applies only if a checkpoint names one |
| Advisor consults | 4 | the whole plan, lead or frontier tier |

### 0.7 Hosts and capabilities

Each step names a host.
`claude` means a Claude Code subagent that the manager dispatches in the background on a worktree it created.
`owner` means the person: a step that only the owner can take (publishing, tags, registry and Cloudflare accounts, secrets, Domain Name System (DNS) records, deploys, package visibility).
On the board an owner step carries `Needs=owner`, a capability no slot has, so `status` never places it; the runbook turns it into a notification with the card's exact commands.

Capability vocabulary: `owner` (only the person), `network` (GitHub, registries, the ORCID sandbox).
No local Docker exists on the manager's machine (checked 2026-11-28), so every gate that needs Docker (the helpers' container tests, image builds) is proven by continuous integration (CI) through `gh pr checks`, never claimed locally.

## 1. Goal and definition of done

Goal: a stranger can use orcid-mock on each of the four paths, from published artifacts and the README alone, and the project can keep releasing after npm ends token publishing in January 2027.

| Path | Done when (each command is the literal check) |
|---|---|
| 1. Local process | `bun x @nemarorg/orcid-mock@1 --version` prints a `1.x.y` version, and `uv add orcid-mock-testing` resolves in a scratch project |
| 2. CI service container | an anonymous manifest request for `ghcr.io/nemarorg/orcid-mock:1` succeeds (runbook, "Registry checks"), and `gh workflow run conformance.yml --repo nemarOrg/orcid-mock -f job=services-smoke -f image=ghcr.io/nemarorg/orcid-mock:1` concludes `success` |
| 3. Self-hosted Worker | from the `v1.1.0` tag, `bun x wrangler deploy` on a scratch Cloudflare account serves a discovery `issuer` equal to its `PUBLIC_BASE_URL`, refuses `POST /__admin/reset` without the admin token (401), keeps an admin-created user across a redeploy, and passes `bun run conformance` |
| 4. Hosted by the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) | from a clean browser, a person creates a tenant on the hosted page, gets an expiring base URL, and the scheduled conformance probe against a fresh tenant is green |

Also done: npm publishes through trusted publishing with provenance and no stored token (`curl -s https://registry.npmjs.org/@nemarorg%2forcid-mock/1.0.0 | jq -e '.dist.attestations'` succeeds), and a sandbox conformance run has passed with every read checked before `1.0.0` was tagged.
NEMAR adopts the mock in nemar-cli's backend tests (A6, issue #17).

## 2. Scope

In scope: the three releases `1.0.0` (paths 1 and 2), `1.1.0` (path 3), and `1.2.0` (path 4); the dependency and security backlog; npm trusted publishing; the hosted service's design, security review, deployment, and policy text; adoption in nemar-cli.

Out of scope, kept in [`.context/plan.md`](../../plan.md) as the rest of the second minimum viable product (MVP2) and in [`.context/ideas.md`](../../ideas.md):
member-API writes, Extensible Markup Language (XML), webhooks, rate-limit and 503 emulation, JSON Web Key Set (JWKS) rotation, failure injection,
and the extra channels (Homebrew, Nix, Helm, deploy buttons, Dev Container feature).
A checkpoint may propose them after `1.2.0`; none is a step here.
The website's open questions 1 and 2 in `.context/plan.md` stay open: no step here touches the website.

## 3. Decisions

Settled by this plan, subject to the owner's approval of it.
Each decision that needs an Architecture Decision Record (ADR) names the step whose PR writes it; the ADR lands in that PR.

**D1. Three tracks map to one tracking epic and two epics with branches.**
Epic A, "1.0.0 release and adoption", is a GitHub epic issue with a sub-issue per step and **no epic branch**: each Track A step is a single-phase PR to `main`, as `AGENTS.md` prescribes for single-phase changes.
Reason: the Release workflow refuses a tag that is not on `main`, and each release candidate needs its pieces on `main`; an epic branch would put an owner-gated epic merge in front of every candidate.
Epic B, "self-hosted Worker (path 3), 1.1.0", and Epic C, "hosted service (path 4), 1.2.0", each get an epic issue, a long-lived epic branch (`feature/issue-N-epic-worker`, `feature/issue-N-epic-hosted`), and a child issue, worktree, and branch per phase, squash-merged into the epic branch after a `project:pr-review-toolkit` review; each epic reaches `main` by one regular merge that the owner makes after a seam review.
Two epics, not one: path 3 is useful on its own and ships as `1.1.0` without waiting for the hosted service's account, hostname, and policy decisions.

**D2. Epic B runs in parallel with Track A, and nothing from it reaches `main` before `v1.0.0`.**
Epic B's phases merge into its epic branch only; its final PR (B6) depends on A5.4, the `v1.0.0` tag.
Track A has priority: it comes first in the board's order, so a free worker slot goes to Track A.
The owner may hold Epic B until `1.0.0` instead (question Q5).

**D3. The dependency backlog is three grouped PRs, not 19 merges.**
The 19 open Dependabot PRs are stale (several propose versions below the patched ones: `hono` 4.13.13 where the advisories need 4.13.16; `@types/bun` 1.4.4 beside `oven/bun` 1.4.5 beside `packageManager` 1.4.3),
and the five Bun pins are already split on `main` (`packageManager` 1.4.3 in both manifests, `@types/bun` 1.4.2 in both, `oven/bun` 1.4.2 in the `Dockerfile`), which `RELEASING.md` forbids.
So: A1.1 fixes the seven security alerts (hono, zod, certifi) with regression tests for the admin guard; A1.2 moves the five Bun pins together to one version and the GitHub Actions pins; A1.3 takes the remaining tool bumps.
They share `package.json` and the lockfiles, so they run in that order.
Each Dependabot PR is closed by Dependabot itself once `main` passes its version, or by the manager with a comment naming the superseding PR (runbook, "After A1.3 merges").
Dependabot PRs that open during the loop wait for the weekly checkpoint, where the lead may batch them into a card; a new alert graded high or critical is an event the same tick.

**D4. npm publishing moves to trusted publishing through the npm command line, in the `npm` job only (ADR 0010, written in A4.1).**
npm targets January 2027 to remove direct publishing with tokens that bypass two-factor authentication (2FA); verified on 2026-11-28 in GitHub's changelog of 2026-09-18.
`bun publish` has no OpenID Connect (OIDC) support and no staged publishing, so every remaining route (trusted publishing, or stage-only tokens with `npm stage publish`) needs the npm command line;
ADR 0010 records that single, scoped exception to the Bun-only rule: `npm publish` of tarballs that `bun pm pack` built in jobs without credentials, with automatic provenance.
The owner approves the exception (question Q3) before A4.1 is dispatched.

**D5. `1.0.0-rc.1` creates the npm packages with a short-lived token; `1.0.0-rc.2` proves trusted publishing.**
A trusted publisher is configured from a package's settings page on npmjs.com, which needs the package to exist (implied by npm's documentation, not stated outright), and a new configuration expires unless its first publish succeeds within two days (stated, checked 2026-11-28).
So rc.1 publishes once through the existing, dry-run-proven token path with a granular token that expires in seven days;
A4.1 then replaces the token path; the owner adds the trusted publishers on the day rc.2 is tagged, and deletes the secret afterwards.
The owner chooses this path or an alternative (question Q2).

**D6. The sandbox gate is real before `1.0.0`.**
The weekly sandbox job has never run (it skips with a warning: no client is registered).
A5.3, the `1.0.0` release cut, depends on A2.2, whose acceptance is a successful sandbox run that checked all twelve reads.
A failing run turns outline A2.3 into a fix card; the fix changes the mock or the assertion, never weakens a check.

**D7. Hosting for paths 3 and 4 is a Cloudflare Worker with SQLite-backed Durable Objects, one object per tenant (ADR 0011, written in B1).**
It closes open question 4 of `.context/plan.md`: it scales to zero, an alarm gives the time-to-live (TTL), and ADR 0002 already assumes one Durable Object per tenant.
Rejected: a container on NEMAR infrastructure (always on, its own persistence and eviction, and an in-process tenant map that ADR 0002 rejected).
The owner confirms (question Q4) before B1 is dispatched.

**D8. The Durable Object store implements the frozen `Store` interface on the object's SQL storage (ADR 0012, written in B1, built in B3).**
Tables `users`, `clients`, `codes`, `tokens` (indexed on the refresh token and the iD), `sessions`, and `meta` (baseline, counters, clock offset, signing key);
every check-then-write method and `deleteUser` and `reset` run inside `transactionSync`;
the unchanged contract suite (`tests/helpers/store-contract.ts`) runs against it with every call executing inside workerd through Miniflare.
Rejected: `MemoryStore` plus a snapshot of the whole state per write (value-size limits, a rewrite on every token).

**D9. Tenancy is a path prefix, and every URL still derives from `PUBLIC_BASE_URL` (ADR 0013, written in B1).**
A tenant's base URL is the deployment's `PUBLIC_BASE_URL` plus `/t/{id}`, with a 128-bit random id taken from the path and never from `Host`;
the Worker strips the prefix and forwards to the object `idFromName(id)`;
the session cookie's `Path` becomes the pathname of `PUBLIC_BASE_URL` (B2.1), which also fixes the cookie leaking across applications on a shared origin today.
Rejected: a subdomain per tenant (wildcard DNS and certificates, routing on `Host`, impossible on `workers.dev`).

**D10. The admin API gains an optional bearer token (ADR 0014, written in B1, built in B2.1 and B2.2).**
`ADMIN_TOKEN` (or `--admin-token`) is off by default for loopback and CI, so nothing changes for paths 1 and 2;
when set, every `/__admin/*` request except `GET /__admin/health` needs `Authorization: Bearer <token>` after the existing `Origin` and `Host` guard of ADR 0009;
the portable layer compares SHA-256 digests in constant time, so a hosted tenant can store only the digest of its token;
both Worker entries refuse to serve without a token of at least 32 characters;
the helpers and the conformance round trip send `ORCID_MOCK_ADMIN_TOKEN` when it is set;
`PUT /__admin/baseline` replaces the baseline users file and resets to it, since a Worker has no `USERS_FILE`;
and the portable layer enforces a request-body cap (default 8 MiB, the Bun server's cap), because the Worker has no socket-level cap.
ADR 0014 amends ADR 0009.

**D11. The hosted policy is decided at checkpoint CP4, after `1.1.0` (ADR 0015, outline step C1).**
Limit values, the hostname, the Cloudflare account and plan, Turnstile, logging, and the policy text depend on owner answers (Q8 to Q11) and on what Epic B teaches.
The advisor's proposal (TTL of 24 hours by default and 7 days at most, 256 KiB fixtures, 200 users, 10,000 live tokens, 20 requests a second per tenant, 5 creations an hour per address, a `CREATION_ENABLED` kill switch, Workers Logs with hashed tenant ids, a scheduled probe that is also the uptime check, launch on the Free plan) is the starting point for C1.

**D12. The hosted service should not live under `nemar.org` (recommendation; the owner decides, question Q8).**
NEMAR's hosts-and-routes page (docs.nemar.org, read 2026-11-28) says the backend's global Cross-Origin Resource Sharing (CORS) policy "allows `*.nemar.org` broadly".
A public, multi-tenant mock that renders caller-supplied fixture data under a `nemar.org` subdomain would sit inside that allowance and could set cookies for the parent domain.
A dedicated registrable domain removes both concerns; `orcid-mock.nemar.org` stays possible with a strict Content Security Policy (CSP), a "test mock, not ORCID" banner, and that host excluded from the backend's CORS allowance, which C4's security review must confirm.

**D13. Slots, not waves.**
Almost every step depends on the one before it or shares a file with a neighbor, which the skill says never runs as a wave.
The board's Waves table stays empty; a checkpoint may name a wave for a later batch of independent steps.

**D14. The pack and the board live on `docs/production-plan` in `/Users/yahya/Documents/git/nemar/orcid-mock-plan`.**
The manager runs from that worktree and commits the board there each tick.
At each checkpoint, the lead's docs PR (completed outline cards, risk updates, a note of at most one page, and the board as it stands) goes from this branch to `main` with a regular merge, so the branch continues without diverging.

**D15. Releases are cut from `main` exactly as `RELEASING.md` describes.**
`1.0.0-rc.1`, `1.0.0-rc.2`, `1.0.0`, `1.1.0`, `1.2.0`; each starts with a release-cut PR (A3.1, A4.2, A5.3, B7, C8) that a worker-light implementer opens, the manager reviews, and the owner merges and tags.
`package.json` already says `1.0.0`, and nothing has been published, so rc.1 sets the version back to `1.0.0-rc.1`.

## 4. Steps

The board's Steps table holds the same steps in dispatch order.
"Owns" lists the files a step may change; collisions between steps are in [`queue.md`](queue.md).
Gates use the repository's own commands; four are named once here and used throughout:

- `SERVER_GATES`: `bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run test`
- `NODE_GATES`: `cd clients/node && bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run build`
- `PYTHON_GATES`: `cd clients/python && uv sync --locked && uv run ruff check && uv run ruff format --check && uv run ty check`
- `WORKFLOW_GATES`: `actionlint .github/workflows/*.yml && uvx zizmor@1.30.1 --offline --no-progress .github/workflows action.yml`

Every PR also needs `gh pr checks N` green on its final head (the merge gate), which runs the helpers' Docker tests that no local machine here can.
Three steps also wait on owner answers and start `blocked` on the board (runbook section 6, "Question gates"): A3.1 on Q1 and Q2, A4.1 on Q3, and B1 on Q4 and Q5.

### Track A: Epic A, 1.0.0 release and adoption (single-phase PRs to `main`)

**A1.1 Security bumps and admin-guard regression tests** · host `claude` · tier worker-hard · depends none · [card](cards/A1.1.md)
Goal: the seven open Dependabot alerts are fixed on `main`, with tests proving the admin guard holds for the route shapes the Hono advisories describe.
Gate: `SERVER_GATES` pass with the new tests; `bun pm ls | grep -E ' (hono|zod)@'` shows hono at least 4.13.16 and zod at least 4.6.6; `grep -A1 'name = "certifi"' clients/python/uv.lock` shows at least 2026.10.18; after merge, `gh api "repos/nemarOrg/orcid-mock/dependabot/alerts?state=open" --jq length` prints `0`.
Owns: `package.json` (the `hono` and `zod` entries), `bun.lock`, `clients/python/uv.lock`, `tests/admin-guard-paths.test.ts` and `tests/oversized-collections.test.ts` (new).

**A1.2 Bun five pins and Actions pins** · host `claude` · tier worker-light · depends A1.1 · [card](cards/A1.2.md)
Goal: the five Bun pins agree on one version and the GitHub Actions pins are current, in one PR.
Gate: the five-pin check in the card prints `five pins at` followed by one version; `SERVER_GATES`; `NODE_GATES`; `WORKFLOW_GATES`.
Owns: `package.json` and `clients/node/package.json` (`packageManager`, `@types/bun`), `bun.lock`, `clients/node/bun.lock`, `Dockerfile` (the `oven/bun` line), the `uses:` lines in `.github/workflows/*.yml`.

**A1.3 Tool bumps** · host `claude` · tier worker · depends A1.2 · [card](cards/A1.3.md)
Goal: the remaining Dependabot proposals (Biome, Playwright, testcontainers, jose, Ruff, ty, pytest) are on `main` with every new diagnostic fixed.
Gate: `SERVER_GATES`; `NODE_GATES`; `PYTHON_GATES`; after merge, none of the 19 listed Dependabot PRs is open (runbook, "After A1.3 merges").
Owns: the manifests, lockfiles, and Biome configurations of the root and `clients/node`, `clients/python/pyproject.toml` and `uv.lock`, and source files only where a new lint or type diagnostic needs a mechanical fix.

**A2.1 Owner: npm organization, bootstrap token, Python Package Index (PyPI) pending publisher, public packages** · host `owner` · depends none · [card](cards/A2.1.md)
Goal: everything rc.1 needs from the owner's accounts exists.
Gate: `gh api repos/nemarOrg/orcid-mock/environments/release/secrets --jq '.secrets[].name'` prints `NPM_TOKEN`; the owner's report confirms the `@nemarorg` organization, the pending publisher's four values, and the organization setting that allows public packages.

**A2.2 Owner: sandbox client and a green sandbox run** · host `owner` · depends none · [card](cards/A2.2.md)
Goal: the weekly sandbox conformance job runs for real and passes, with all twelve reads checked.
Gate: `gh api repos/nemarOrg/orcid-mock/environments/conformance/secrets --jq '[.secrets[].name]|sort|join(",")'` prints `ORCID_SANDBOX_CLIENT_ID,ORCID_SANDBOX_CLIENT_SECRET`; then the manager dispatches `gh workflow run conformance.yml --repo nemarOrg/orcid-mock -f job=sandbox`, and for that run `gh run view RUN --repo nemarOrg/orcid-mock --json conclusion --jq .conclusion` prints `success` and `gh run view RUN --repo nemarOrg/orcid-mock --log | grep -cE '[AB][0-9] .* checked$'` prints at least `12`.

**A2.3 Sandbox conformance fixes** · host `claude` · tier worker-hard · depends none · **outline** · [card](cards/A2.3.md)
Goal: every case that fails against the sandbox is fixed in the mock or in the assertion, with the reason recorded, and the sandbox run is green.
Completed by the lead when the first real sandbox run fails (checkpoint CP-S); if A2.2 finishes green, the manager sets A2.3 `dropped` (this plan authorizes exactly that state change).

**A3.1 Release cut `1.0.0-rc.1`** · host `claude` · tier worker-light · depends A1.3 · [card](cards/A3.1.md)
Goal: a PR that sets all three versions to `1.0.0-rc.1` and passes a release dry run.
Gate: the three-version check in the card; `SERVER_GATES`; a dry run of `release.yml` on the PR branch concludes `success`.
Owns: `package.json`, `clients/node/package.json`, `clients/python/pyproject.toml` (the `version` lines), `clients/python/uv.lock`.

**A3.2 Owner: merge, tag `v1.0.0-rc.1`, make the image public** · host `owner` · depends A3.1, A2.1 · [card](cards/A3.2.md)
Goal: rc.1 is public on every channel.
Gate (the manager runs these after the owner reports): the registry checks in the runbook for `1.0.0-rc.1` (npm `next` tag on both packages, PyPI `1.0.0rc1`, an anonymous image manifest), `gh release view v1.0.0-rc.1 --repo nemarOrg/orcid-mock --json isPrerelease --jq .isPrerelease` prints `true`, and the services smoke run on `ghcr.io/nemarorg/orcid-mock:1.0.0-rc.1` concludes `success`.

**A4.1 Trusted publishing for npm (ADR 0010)** · host `claude` · tier worker-hard · depends A3.2 · [card](cards/A4.1.md)
Goal: the Release workflow publishes both npm packages through trusted publishing with provenance and holds no npm token.
Gate: `grep -c NPM_TOKEN .github/workflows/release.yml` prints `0`; `WORKFLOW_GATES`; `SERVER_GATES`; a dry run of `release.yml` on the PR branch concludes `success`.
Owns: `.github/workflows/release.yml`, `.github/zizmor.yml`, `RELEASING.md`, ADR 0010 (new) and the ADR index, the status line of ADR 0005, the Bun-only lines of `AGENTS.md`, `.rules/javascript.md`, and README's Contributing section, and open question 5 of `.context/plan.md`.

**A4.2 Release cut `1.0.0-rc.2`** · host `claude` · tier worker-light · depends A4.1 · [card](cards/A4.2.md)
Goal and gate as A3.1, for `1.0.0-rc.2`.

**A4.3 Owner: trusted publishers, tag `v1.0.0-rc.2`, delete the token** · host `owner` · depends A4.2 · [card](cards/A4.3.md)
Goal: rc.2 is on npm with provenance through trusted publishing, and no npm token exists anywhere.
Gate: `curl -s https://registry.npmjs.org/@nemarorg%2forcid-mock/1.0.0-rc.2 | jq -e '.dist.attestations'` and the same for `@nemarorg%2forcid-mock-testing` succeed; `gh api repos/nemarOrg/orcid-mock/environments/release/secrets --jq .total_count` prints `0`.

**A5.1 README: which way to run it** · host `claude` · tier worker · depends A3.2 · [card](cards/A5.1.md)
Goal: the README opens with a table of the four paths (two available, two marked for 1.1.0 and 1.2.0), and every install command in it works against rc.1.
Gate: `grep -n '^## Which way to run it' README.md` prints one line; each command the card lists prints what it says, quoted in the report.
Owns: `README.md`.

**A5.2 Seam review of Track A before `1.0.0`** · host `claude` · tier reviewer · depends A4.3, A5.1, A2.2 · [card](cards/A5.2.md)
Goal: a `project:pr-review-toolkit` seam review of everything merged to `main` since `15ea4b4` finds every Track A goal met.
Gate: the review report lists each goal as `met`; any `unmet` or `partial` goal becomes a fix card from the lead before A5.3.

**A5.3 Release cut `1.0.0`** · host `claude` · tier worker-light · depends A5.2 · [card](cards/A5.3.md)
Goal and gate as A3.1, for `1.0.0`.

**A5.4 Owner: tag `v1.0.0` and the post-release checks** · host `owner` · depends A5.3 · [card](cards/A5.4.md)
Goal: `1.0.0` is public, the floating tags point at it, and paths 1 and 2 meet section 1.
Gate: the registry checks for `1.0.0` (npm `latest`, PyPI, anonymous manifests for `1.0.0`, `1`, and `latest`), `git ls-remote https://github.com/nemarOrg/orcid-mock refs/tags/v1` names the release commit, `gh attestation verify oci://ghcr.io/nemarorg/orcid-mock:1.0.0 --repo nemarOrg/orcid-mock` succeeds, and the services smoke run on `:1` concludes `success`.

**A6 Adopt orcid-mock in nemar-cli (#17)** · host `claude` · tier worker · depends A5.4 · **outline** · [card](cards/A6.md)
Goal: no nemar-cli backend test starts its own ORCID stand-in; they use `@nemarorg/orcid-mock` pinned to `1.0.0`.
Completed by the lead at CP2, after reading nemar-cli's `AGENTS.md`, its testing policy, and `backend/test`.
Its PR is in nemarOrg/nemar-cli, which deploys from `main`, so the owner merges it.

### Epic B: self-hosted Worker (path 3), 1.1.0 (phases into `feature/issue-N-epic-worker`)

**B1 Design records for the Worker modes (ADRs 0011 to 0014)** · host `claude` · tier lead · depends none · [card](cards/B1.md)
Goal: ADRs 0011 (hosting), 0012 (Durable Object store), 0013 (tenancy and issuer URLs), and 0014 (admin token, baseline upload, body cap) record D7 to D10 with verified platform facts.
Gate: `ls .context/decisions/001[1-4]-*.md | wc -l` prints `4`; `grep -cE 'ADR 001[1-4]' .context/decisions/README.md` prints at least `4`; `grep -nP '\x{2014}' .context/decisions/*.md` prints nothing.
Owns: those four ADRs, the ADR index, the status lines of ADRs 0005, 0008, and 0009, and open question 4 and the MVP2 hosted bullet of `.context/plan.md`.

**B2.1 Admin token, baseline upload, body cap, cookie path** · host `claude` · tier worker-hard · depends B1 · [card](cards/B2.1.md)
Goal: the server implements ADR 0014 and the cookie part of ADR 0013, proven over HTTP against the real server.
Gate: `SERVER_GATES` with the new test files; `bun test tests/admin-token.test.ts tests/admin-baseline.test.ts tests/body-cap.test.ts tests/cookie-path.test.ts` passes.
Owns: `src/routes/admin.ts`, `src/config.ts`, `src/main.ts`, `src/app.ts`, `src/bootstrap.ts`, `src/oauth/session.ts`, a new `src/admin-token.ts` and `src/body-cap.ts`, those four test files, the admin API section of `README.md`, and the threat model in `SECURITY.md`.

**B3 Durable Object store and its contract run in workerd** · host `claude` · tier worker-hard · depends B1 · [card](cards/B3.md)
Goal: `DurableObjectStore` implements `Store` on SQLite-backed Durable Object storage and passes the unchanged contract suite inside workerd.
Gate: `SERVER_GATES`; `bun test tests/store-durable-object.test.ts` runs every case of `tests/helpers/store-contract.ts` and passes.
Owns: `src/store/durable-object.ts` (new), `tests/store-durable-object.test.ts` (new), a test Worker under `tests/fixtures/do-store/` (new), and `tests/helpers/store-contract.ts` only to accept an asynchronous factory.

**B2.2 Helpers and conformance send the admin token** · host `claude` · tier worker · depends B2.1 · [card](cards/B2.2.md)
Goal: the Node and Python helpers and the conformance round trip work against a mock that requires an admin token.
Gate: `NODE_GATES`; `PYTHON_GATES`; `SERVER_GATES`; the conformance suite passes against a local mock started with `ADMIN_TOKEN` (command in the card).
Owns: `clients/node/**`, `clients/python/**`, `conformance/round-trip.test.ts`, `conformance/target.ts`, and the helpers and Conformance sections of `README.md`.

**B4 Self-hosted Worker entry with a Durable Object** · host `claude` · tier worker-hard · depends B2.2, B3 · [card](cards/B4.md)
Goal: `wrangler deploy` from the repository gives a durable, admin-gated, single-tenant mock, proven in workerd and documented.
Gate: `SERVER_GATES`; `bun test tests/worker.test.ts tests/worker-persistence.test.ts` passes; `bun x wrangler deploy --dry-run --outdir dist/worker` succeeds.
Owns: `src/worker.ts`, `wrangler.toml`, `tests/worker.test.ts`, `tests/worker-persistence.test.ts` (new), the Worker section of `README.md`, and a self-hosted section of `SECURITY.md`.

**B5 Owner: deploy the epic branch to a scratch Cloudflare account** · host `owner` · depends B4 · [card](cards/B5.md)
Goal: path 3's definition of done (section 1) holds on a real Cloudflare account.
Gate: the owner's report quotes the five checks of the card, each as expected.

**B6 Epic B final PR: seam review, then the owner merges** · host `claude` · tier reviewer · depends B5, A5.4 · [card](cards/B6.md)
Goal: the epic branch merges into `main` after a seam review finds every Epic B goal met.
Gate: the seam review lists each goal `met` and its Review is recorded; `gh pr checks N` green; the owner merges with a regular merge.

**B7 Release cut `1.1.0`** · host `claude` · tier worker-light · depends B6 · [card](cards/B7.md)
Goal and gate as A3.1, for `1.1.0`.

**B8 Owner: tag `v1.1.0` and verify** · host `owner` · depends B7 · [card](cards/B8.md)
Goal: `1.1.0` is public and moves `latest`, `1`, and `1.1`.
Gate: the registry checks for `1.1.0`, and `git ls-remote https://github.com/nemarOrg/orcid-mock refs/tags/v1` names the `1.1.0` release commit.

### Epic C: hosted service (path 4), 1.2.0 (phases into `feature/issue-N-epic-hosted`; outline until CP4)

The gates below are provisional; the lead fixes them at CP4 with the owner's answers to Q8 to Q11.

**C1 Hosted policy (ADR 0015) and threat model draft** · host `claude` · tier lead · depends B8 · **outline** · [card](cards/C1.md)
Goal: ADR 0015 settles TTL, limits, tenant creation, abuse controls, logging, the Cloudflare plan, and the hostname, with the owner's answers.
Provisional gate: `ls .context/decisions/0015-*.md` prints one file.

**C2 Tenant router, tenant creation, TTL, limits** · host `claude` · tier worker-hard · depends C1 · **outline** · [card](cards/C2.md)
Goal: `/t/{id}` routing, `POST /tenants`, the TTL alarm, and per-tenant limits work in workerd.
Provisional gate: two tenants in one Miniflare instance; tenant A's admin token is refused on tenant B (401); a tenant with a 60-second TTL answers 404 after its alarm; the conformance suite passes against a tenant URL.

**C3 Creation page, Turnstile, creation rate limit** · host `claude` · tier worker · depends C2 · **outline** · [card](cards/C3.md)
Goal: a small static page creates a tenant behind Turnstile and the Workers rate-limit binding.

**C4 Security review, hosted threat model, policy text** · host `claude` · tier lead · depends C2 · **outline** · [card](cards/C4.md)
Goal: a `project:security-audit` review of the hosted surface has no open Critical or High finding, and `SECURITY.md` and the policy text cover hosted and self-hosted modes.

**C5 Deploy workflow, staging, scheduled conformance probe** · host `claude` · tier worker-hard · depends C2 · **outline** · [card](cards/C5.md)
Goal: hosted deploys come only from release tags through a `hosted` GitHub environment, and a scheduled job creates a tenant and runs conformance against it.

**C6 Owner: Cloudflare account, `hosted` environment, Turnstile keys, DNS, staging** · host `owner` · depends C5 · **outline** · [card](cards/C6.md)
Goal: staging serves the hosted mode on the chosen hostname, and the probe passes against it.

**C7 Epic C final PR: seam review, then the owner merges** · host `claude` · tier reviewer · depends C3, C4, C6 · [card](cards/C7.md)
Goal: the epic branch merges into `main` after a seam review finds every Epic C goal met.

**C8 Release cut `1.2.0`** · host `claude` · tier worker-light · depends C7 · [card](cards/C8.md)
Goal and gate as A3.1, for `1.2.0`.

**C9 Owner: tag `v1.2.0`, approve the production deploy, go live** · host `owner` · depends C8 · **outline** · [card](cards/C9.md)
Goal: path 4's definition of done (section 1) holds in production.

## 5. Critical path and target dates

Targets, not deadlines; the risks in [`risks.md`](risks.md) carry the dates on which nobody may keep hoping.

| Milestone | Steps | Target |
|---|---|---|
| Dependency backlog cleared | A1.1, A1.2, A1.3 | 2026-12-03 |
| Owner setup for rc.1 | A2.1 | 2026-12-03 |
| `v1.0.0-rc.1` public | A3.1, A3.2 | 2026-12-05 |
| Sandbox green | A2.2 (and A2.3 if needed) | 2026-12-10 |
| `v1.0.0-rc.2` on trusted publishing | A4.1, A4.2, A4.3 | 2026-12-12 |
| `v1.0.0` public | A5.1 to A5.4 | 2026-12-18 |
| Epic B ready to merge | B1 to B5 | 2026-12-18 |
| `v1.1.0` public | B6 to B8 | 2027-01-08 |
| CP4, Epic C cards complete | C1 to C9 cards | 2027-01-12 |
| `v1.2.0` live | C1 to C9 | 2027-02-12 |

The critical path is A1.3, A3.1, A3.2, A4.1, A4.2, A4.3, A5.2, A5.3, A5.4, then B6, B7, B8, then all of Epic C.
The owner's steps (A2.1, A2.2, A3.2, A4.3, A5.4) are the likeliest delays; the manager notifies on each the tick it becomes ready.

## 6. Open judgment calls for the owner

Each is recorded on the board as a question with the same identifier; the manager asks the first seven at its first tick.

| ID | Question | Options (recommendation first) | Needed by |
|---|---|---|---|
| Q1 | Does the npm organization `nemarorg` exist under your control? | **It exists, proceed**; create the free organization `nemarorg` on npmjs.com now; rename the scope before anything is public (every manifest, the README, and the Action change) | 2026-12-01 |
| Q2 | How do the npm packages get created? | **rc.1 through the existing token path with a granular token that expires in seven days, then trusted publishing from rc.2** (D5); publish a placeholder version by hand to create the names, then trusted publishing from rc.1 (a junk version stays forever); skip release candidates and tag `1.0.0` on the token, then `1.0.1` on trusted publishing | 2026-12-01 |
| Q3 | May the Release workflow's `npm` job use the npm command line, the only exception to Bun-only (ADR 0010)? | **Yes, for `npm publish` of Bun-packed tarballs with trusted publishing**; stage-only tokens with `npm stage publish` and your 2FA approval on every release (still the npm command line, plus a 90-day secret); wait for `bun publish` to gain OIDC (oven-sh/bun#22423 is open; npm's January 2027 change would stop releases) | 2026-12-05 |
| Q4 | Where do paths 3 and 4 run? | **Cloudflare Workers with Durable Objects** (D7); a container on NEMAR infrastructure | 2026-12-01 |
| Q5 | Does Epic B start now, in parallel with Track A? | **Yes, on its epic branch, with Track A first in priority; nothing reaches `main` before `v1.0.0`** (D2); hold Epic B until `1.0.0` is public | 2026-11-30 |
| Q6 | Who merges the release-cut PRs? | **You merge each and tag it right away** (0.4); the manager merges after the merge gate and you only tag | 2026-12-02 |
| Q7 | If the sandbox client cannot be registered by 2026-12-10, what gates `1.0.0`? | **Keep the full sandbox run as the gate and let `1.0.0` slip**; accept a run with `CONFORMANCE_ANONYMOUS_ONLY=1`, which skips the token and authenticated-read cases | 2026-12-10 |
| Q8 | Which hostname serves the hosted mode? | **A dedicated registrable domain** (D12); `orcid-mock.nemar.org` with a strict CSP, a banner, and the host excluded from the backend's `*.nemar.org` CORS allowance; the Worker's `workers.dev` address only | 2027-01-08 (CP4) |
| Q9 | Which Cloudflare account hosts it? | **NEMAR's existing account (the `nemar.org` zone is on Cloudflare), in its own Worker with an API token scoped to it**; a new account only for this service | 2027-01-08 (CP4) |
| Q10 | Which Cloudflare plan at launch? | **Free, with the `CREATION_ENABLED` kill switch and the daily caps as the cost ceiling**; Workers Paid (5 US dollars a month) from the start | 2027-01-08 (CP4) |
| Q11 | Who approves the hosted service's policy text (best effort, fictional data only, deletion at TTL, abuse removal, contact)? | **You, with C4's draft**; NEMAR's institutional review as well, which adds its own lead time | 2027-01-08 (CP4) |

## Appendix A. Pack review dispositions

Reviewers run after this pack is written; each finding gets a disposition here before the loop starts.
