# orcid-mock production track

<!--
manager-loop board: state only, history goes to the -log file beside it, specs to the plan and cards.
Write through the helper (manager_board.py set, tick, ask, propose, spend) and run `check` after any hand edit.
The owner owns Parity, Slots, and Budget limits: the manager proposes changes there, never makes them.
These are the defaults; the owner's approval of the plan accepts them.
Step states: outline (not dispatchable), todo, active, review, blocked, owner (waits on the owner), done, dropped.
In Steps and Questions, the first column holds each row's identifier (ID); in Steps, PR holds the pull request (PR) number.
-->

## Now

| Key | Value |
|---|---|
| Plan | /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/plan.md |
| Repo | nemarOrg/orcid-mock |
| Integration branch | main for Track A; feature/issue-N-epic-worker (Epic B); feature/issue-N-epic-hosted (Epic C) |
| Manager id | mba-claude-opus |
| State | running |
| Cadence | 30m with workers running, 60m waiting on people |
| Last tick | 2026-12-25T20:26-08:00 |
| Next tick | 2026-12-25T21:26-08:00 |
| Stop when | every step done, or all remaining work waits on the owner |
| Created | 2026-11-28T14:33-08:00 |

## Parity

| Tier | Claude | Codex | Copilot | Notes |
|---|---|---|---|---|
| worker-light | Haiku max | gpt-6-luna max | cost-efficient coding model | clear, repeatable cards from a full brief: pin bumps, release cuts (owner routing: Haiku max) |
| worker | Opus medium | gpt-6-luna max | balanced coding model | routine implementation and documentation (owner routing: Opus medium); no Sonnet anywhere |
| worker-hard | Opus xhigh | gpt-6.1-terra xhigh | balanced reasoning model | security, authorization, storage, the release pipeline (owner routing: Opus xhigh for hard tasks) |
| lead | Opus xhigh | gpt-6.2-sol xhigh | strong reasoning model | lead calls (own worktree), design records, outline and fix cards, first-level advice (owner routing: Opus xhigh) |
| frontier | Fable | gpt-6.2-astra xhigh | strongest model | Fable only on plan section 0.6 triggers: lead tier cannot decide, an item looped three times, the CP2 and CP4 anticipation passes |
| reviewer | Opus medium | gpt-6-luna max | balanced coding model | project:pr-review-toolkit reviewers and seam reviews; Claude only here, so a fresh context stands in for a different family |

## Slots

| Slot | Platform | Tiers | Max | Can | Notes |
|---|---|---|---|---|---|
| claude-worker | Claude | worker-light, worker, worker-hard, reviewer | 3 | gui, browser, network | no local Docker: Docker gates are proven by CI; review panels and lead calls take no slot; GUI only with announced consent |
| claude-opus | Claude | lead | 1 | gui, browser, network | lead-tier cards (B1, C1, C4); one at a time |
| codex | Codex | worker-light, worker, worker-hard, lead | 0 | | owner opens this slot; never computer use or visible runs |

## Budget

| Item | Limit | Used | Resets | Notes |
|---|---|---|---|---|
| Agents today | 100 | 4 | daily | owner raised to 100 for 2026-12-01 (in session, 13:5x); standing daily limit 60 |
| Agents this wave | 15 | 0 | wave | template default; no named waves in this plan (D13); applies only if a checkpoint names one |
| Advisor consults | 10 | 5 | never | whole plan; lead tier, or Fable on the plan's frontier triggers (section 0.6); each also spends Agents today |

## Waves

| Wave | Goal | Agents | State | Exit gate |
|---|---|---|---|---|

## Steps

| ID | Title | Wave | Tier | Needs | Slot | State | Depends | PR | Review | Started | Timebox | Next |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P0 | [Pack PR: review, owner merges](../orcid-mock-plan/.context/plans/production/cards/P0.md) | - | reviewer | network | claude-worker | done | - | 69 | r1 code+comments 7 fixed; r2 clean | 2026-11-28T14:44-08:00 | 2h | merged 2026-11-28 (regular merge) |
| A1.1 | [Security bumps and admin-guard tests](../orcid-mock-plan/.context/plans/production/cards/A1.1.md) | - | worker-hard | network | claude-worker | done | P0 | 95 | r1 code clean, tests 4 fixed; r2 clean | 2026-11-28T15:47-08:00 | 1d | merged to main |
| A1.2 | [Bun five pins and Actions pins](../orcid-mock-plan/.context/plans/production/cards/A1.2.md) | - | worker-light | network | claude-worker | done | A1.1 | 99 | r1 code clean | 2026-11-28T19:26-08:00 | 4h | merged to main |
| A4.1 | [Trusted publishing for npm (ADR 0010)](../orcid-mock-plan/.context/plans/production/cards/A4.1.md) | - | worker-hard | network | claude-worker | done | A1.2 | 102 | r1 security+code 10 fixed; r2 clean (1 suggestion fixed by test b75d2c5, verified by manager revert check) | 2026-11-28T19:39-08:00 | 1d | merged to main |
| A1.3 | [Tool bumps](../orcid-mock-plan/.context/plans/production/cards/A1.3.md) | - | worker | network | claude-worker | done | A1.2 | 101 | r1 code 1 fixed (one-line bump, no r2) | 2026-11-28T19:41-08:00 | 1d | merged to main |
| A2.1 | [Owner: npm scope, OIDC check, PyPI, public packages](../orcid-mock-plan/.context/plans/production/cards/A2.1.md) | - | - | owner | - | done | - | - | - | - | 1d | done 2026-11-29: scope @nemar-org, path H, PyPI done, public packages on, scoped token available |
| A2.2 | [Owner: sandbox client and a green sandbox run](../orcid-mock-plan/.context/plans/production/cards/A2.2.md) | - | - | owner | - | done | - | - | - | - | 1d | sandbox run 46464060382 on a44c951: success, 12 checked, T1 pass |
| A2.3 | [Sandbox conformance fixes](../orcid-mock-plan/.context/plans/production/cards/A2.3.md) | - | worker-hard | network | - | done | - | 118 | r1 code 0C/0I/2S, docs 0C/2I/3S; r2 clean; deviation 60fdcc5 accepted (cp118-1) | 2026-11-30T02:00-08:00 | 1d | merged 94e2c8e (#118); epic sync 1695439 (1035 pass) |
| A3.1 | [Release cut 1.0.0-rc.1](../orcid-mock-plan/.context/plans/production/cards/A3.1.md) | - | worker-light | network | claude-worker | done | A4.1, A1.4 | 106 | r1 code clean | 2026-11-29T00:46-08:00 | 2h | merged to main (owner rule 2026-11-28) |
| A3.2 | [Owner: hand-create npm packages, tag rc.1](../orcid-mock-plan/.context/plans/production/cards/A3.2.md) | - | - | owner | - | done | A3.1, A2.1, A1.5, A1.7 | - | acceptance 6/6: npm next both 1.0.0-rc.1; already-published count 2; PyPI 1.0.0rc1; anon manifest 200; isPrerelease true; services smoke 46387966233 exit 0 | - | 1d | tagged a2cbcd5; Release run 46386483765 success; image already public (owner) |
| A4.2 | [Release cut 1.0.0-rc.2](../orcid-mock-plan/.context/plans/production/cards/A4.2.md) | - | worker-light | network | claude-worker | done | A3.2, A1.6, A2.3, A2.4 | 125 | r1 code,comments clean | 2026-11-30T08:39 | 2h | merged 76b8709 (#125) |
| A4.3 | [Owner: trusted publishers, tag rc.2, lock publishing](../orcid-mock-plan/.context/plans/production/cards/A4.3.md) | - | - | owner | - | done | A4.2 | - | - | - | 1d | done: rc.2 published via trusted publishing (run 46478885054 attempt 2); publishing access locked, no npm token (owner, 2026-11-30) |
| A5.1 | [README: paths, Versioning; supported versions](../orcid-mock-plan/.context/plans/production/cards/A5.1.md) | - | worker | network | claude-worker | done | A3.2 | 121 | r1 code,comments 4 low fixed; manager verified | 2026-11-30T06:51 | 4h | merged ef90158 (#121) |
| A5.2 | [Seam review of Track A](../orcid-mock-plan/.context/plans/production/cards/A5.2.md) | - | reviewer | network | claude-worker | done | A4.3, A5.1, A2.2, A1.3 | - | seam r1 ready-with-fixes; delta r2 goals 6-7 met (ready) | 2026-11-30T19:01 | 3h | done: lead-a52-1 ready-with-fixes; fixes in A5.5, delta review of goals 6-7 before A5.3 |
| A5.3 | [Release cut 1.0.0](../orcid-mock-plan/.context/plans/production/cards/A5.3.md) | - | worker-light | network | claude-worker | done | A5.2, A5.5 | 128 | r1 merge (2 low follow-ups outside scope, to A5.4 housekeeping) | 2026-11-30T19:40 | 2h | merged 28fc04f (#128); main CI green |
| A5.4 | [Owner: tag v1.0.0, post-release checks](../orcid-mock-plan/.context/plans/production/cards/A5.4.md) | - | - | owner | - | done | A5.3 | - | - | 2026-11-30T19:55 | 1d | done: v1.0.0 run 46572611182 green; all acceptance pass; smoke 46582385447 green |
| A6 | [Adopt orcid-mock in nemar-cli (#17)](../orcid-mock-plan/.context/plans/production/cards/A6.md) | - | worker | network | claude-worker | done | A5.4 | nemar-cli#2585 | r1 fix lightly; fixes verified by manager | 2026-12-01T01:06 | - | merged into nemar-cli dev 4996e60 (#2585) at the owner's ask; orcid-mock #17 closed; local worktree removal failed (.git not a worktree file), left in place |
| B1 | [Design records ADRs 0011 to 0014](../orcid-mock-plan/.context/plans/production/cards/B1.md) | - | lead | network | claude-opus | done | P0 | 96 | r1 code+comments 7 fixed; r2 clean | 2026-11-28T15:48-08:00 | 1d | merged c044996 into epic branch |
| B2.1 | [Admin token and gate, baseline, body cap, cookie](../orcid-mock-plan/.context/plans/production/cards/B2.1.md) | - | worker-hard | network | claude-worker | done | B1, A1.4 | 105 | r1 code/tests/security 22 fixed; r2 code+security clean | 2026-11-28T23:07-08:00 | 2d | merged into epic branch |
| B3 | [Versioned Durable Object store, contract in workerd](../orcid-mock-plan/.context/plans/production/cards/B3.md) | - | worker-hard | network | claude-worker | done | B1 | 98 | r1 code/tests+errors/types 7 fixed + lead docs; r2 clean | 2026-11-28T19:11-08:00 | 2d | merged into epic branch |
| B2.2 | [Helpers and conformance send the token](../orcid-mock-plan/.context/plans/production/cards/B2.2.md) | - | worker | network | claude-worker | done | B2.1 | 107 | r1 code+tests 6 fixed; r2 clean | 2026-11-29T00:35-08:00 | 1d | merged into epic branch |
| B4 | [Self-hosted Worker entry](../orcid-mock-plan/.context/plans/production/cards/B4.md) | - | worker-hard | network | claude-worker | done | B2.2, B3, B3.1, A5.1 | 122 | r1 panel fixed; r2 clean, 4 items fixed; manager verified | 2026-11-30T07:06 | 2d | merged into epic 53c28c2 (#122); epic sync dbf01ac, 1080 pass |
| B5 | [Owner: scratch Cloudflare deploy (wrangler@4)](../orcid-mock-plan/.context/plans/production/cards/B5.md) | - | - | owner | - | done | B4 | - | - | 2026-11-30 | 1d | done: 6 checks pass; Worker CPU P50 1.1 ms, P99 2.27 ms (48 req); Worker and scratch file deleted, health 404 |
| B6 | [Epic B final PR: seam review](../orcid-mock-plan/.context/plans/production/cards/B6.md) | - | reviewer | network | claude-worker | done | B5, A5.4 | 130 | seam r1 ready-with-fixes (lead-b6-1); delta r2 G3, G7 met | 2026-11-30T21:30 | 3h | #130 merged into main c4899d9 (regular merge) |
| B7 | [Release cut 1.1.0](../orcid-mock-plan/.context/plans/production/cards/B7.md) | - | worker-light | network | claude-worker | done | B6 | 134 | r1 merge (3 low docs findings out of scope, to the lead) | 2026-11-30T22:22 | 2h | merged as b3d397a; the owner tags in B8 |
| B8 | [Owner: tag v1.1.0, release notes, verify](../orcid-mock-plan/.context/plans/production/cards/B8.md) | - | - | owner | - | done | B7 | - | - | 2026-11-30T22:33 | 1d | done: v1.1.0 run 46591942457 green; all acceptance pass; smoke 46593451782 green |
| C1 | [Hosted policy ADR 0015](../orcid-mock-plan/.context/plans/production/cards/C1.md) | - | lead | network | claude-opus | done | B6 | 150 | r1 fix first; advisor consult 1; lead-c1-3 fix list verified by manager | 2026-12-01T01:06 | - | merged into epic d584daa (#150) |
| C2 | [Tenant router, creation, renewal, TTL, operations](../orcid-mock-plan/.context/plans/production/cards/C2.md) | - | worker-hard | network | claude-worker | done | C1 | 151 | r1 panel 3; r2 delta merge; last 4 lows verified by manager | 2026-12-01T07:39 | - | merged into epic 0c7dc5a (#151) |
| C3 | [Creation page and quota](../orcid-mock-plan/.context/plans/production/cards/C3.md) | - | worker | network | claude-worker | done | C2 | 152 | r1 panel 2; r2 fix first (1 medium); last fixes verified by manager | 2026-12-01T09:08 | - | merged into epic ce7ce46 (#152) |
| C5 | [Deploy workflows, staging, probe](../orcid-mock-plan/.context/plans/production/cards/C5.md) | - | worker-hard | network | claude-worker | done | C2 | 153 | r1 panel 2 + advisor 2; r2 fix first; last fixes verified by manager with two passing dry runs | 2026-12-01T09:08 | - | merged into epic 8c3145b (#153) |
| C4 | [Security review, threat model, policy](../orcid-mock-plan/.context/plans/production/cards/C4.md) | - | lead | network | claude-opus | done | C3, C5 | 154 | r1 fix first; fix round verified by manager; policy approved by owner (Q10) | 2026-12-01T11:24 | - | merged into epic c7916a9 (#154); open findings tracked in C10-C13, A5.9; CP5 waits for them and a delta security review |
| C6 | [Owner: Cloudflare, two environments, keys, DNS](../orcid-mock-plan/.context/plans/production/cards/C6.md) | - | - | owner | - | done | C5 | - | - | 2026-12-01T11:24 | - | done 2026-12-02: deploys via Infisical, Worker secrets, probe, drill (503), HSTS, rate rule, billing alert; token reach verified by manager (see log); namespace listing left to the owner |
| C7 | [Epic C final PR: seam review](../orcid-mock-plan/.context/plans/production/cards/C7.md) | - | reviewer | network | claude-opus | done | C4, C6, C10, C11, C12, C13, C14, C15, C16, C17 | 177 | seam review ready-with-fixes; fixes in C20; token reach verified by manager | 2026-12-02T20:19-08:00 | 3h | merged #177 into main (3a2bcb9, regular merge); 18 child issues closed |
| C8 | [Release cut 1.2.0](../orcid-mock-plan/.context/plans/production/cards/C8.md) | - | worker | network | claude-worker | done | A5.10, A5.11, C25 | 229 | r1 comments: 2 Important, 5 Suggestions, all fixed; final text read by manager | 2026-12-25T17:10 | 2h | merged 7947b8d94ebf82930ac86e0d8dd19678823d2ebc |
| C9 | [Owner: tag v1.2.0, production deploy](../orcid-mock-plan/.context/plans/production/cards/C9.md) | - | - | owner | - | owner | C8 | - | - | 2026-12-25T20:28-08:00 | - | deployed (run 51896761661); owner sets HOSTED_HOSTNAME_PRODUCTION, then the production probe; then close #146, #70 |
| A1.4 | [Bounded fixture validation (ADR 0016)](../orcid-mock-plan/.context/plans/production/cards/A1.4.md) | - | worker-hard | network | claude-worker | done | P0 | 100 | r1 code+comments/tests/errors 7 fixed; r2 clean | 2026-11-28T19:11-08:00 | 1d | merged to main; synced into epic c30407c |
| B3.1 | [Both stores agree on the refresh-token index](../orcid-mock-plan/.context/plans/production/cards/B3.1.md) | - | worker | network | claude-worker | done | B3 | 104 | r1 dispatched 00:06, merged 00:07 before it returned (breach, lead-b6-1); rev-B3.1-post converged 2026-11-30 | 2026-11-28T23:07-08:00 | 4h | merged into epic branch |
| A1.5 | [npm scope @nemar-org (ADR 0017)](../orcid-mock-plan/.context/plans/production/cards/A1.5.md) | - | worker | network | claude-worker | done | A4.1 | 109 | r1 code+tests clean, comments 1 Imp+5 Sugg fixed; r2 comments 2 Sugg fixed; manager-verified final 2-line nits | 2026-11-29T17:15-08:00 | 4h | merged 275c8ad; post-merge scope grep shows only ADRs 0005/0008/0010 |
| A1.6 | [Node pins and two Actions pins, in one pull request](../orcid-mock-plan/.context/plans/production/cards/A1.6.md) | - | worker-light | network | - | done | A4.1 | 112 | r1 code clean (rev-a1-6.md), 0 findings | 2026-11-29T22:20-08:00 | 4h | merged d13a969; #50 #56 closed as superseded |
| A1.7 | [Unscoped npm names (ADR 0018)](../orcid-mock-plan/.context/plans/production/cards/A1.7.md) | - | worker | network | - | done | A1.5 | 115 | r1 code 0C/0I/2S, docs 0C/3I/5S; r2 0C/0I/3S; all fixed or rejected by lead; manager-verified 849842a | 2026-11-29T22:55-08:00 | 4h | merged a2cbcd5; scope grep 4 lines; epic sync f5e8a20 (1032 pass) |
| A2.4 | [Client-credentials orcid (ADR 0020)](../orcid-mock-plan/.context/plans/production/cards/A2.4.md) | - | worker | network | claude-worker | done | - | 124 | r1 clean, 3 nits fixed; manager verified | 2026-11-30T07:46 | 4h | merged a44c951 (#124); sandbox 46464060382 green, 12 checked, T1 pass |
| A5.5 | [Track A seam fixes, ADR 0021](../orcid-mock-plan/.context/plans/production/cards/A5.5.md) | - | worker | network | claude-worker | done | A5.2 | 127 | r1 fix first (lead-a55-1); fix round verified by manager | 2026-11-30T19:15 | 4h | merged 9cbe22c (#127); delta seam review of goals 6-7 running (A5.2's reviewer) |
| A5.6 | [Release records, ADR 0022](../orcid-mock-plan/.context/plans/production/cards/A5.6.md) | - | worker-light | network | claude-worker | done | A5.4 | 131 | r1 fix first; fix round verified by manager | 2026-11-30T21:30 | 2h | merged dd42b42 (#131); next epic sync takes ADR 0022 in by script |
| B6.1 | [Sweep expired codes and sessions, cap tokens](../orcid-mock-plan/.context/plans/production/cards/B6.1.md) | - | worker-hard | network | claude-worker | done | - | 133 | r1 panel 2: 6 sugg 2 nits; fix round verified by manager | 2026-11-30T21:40 | 1d | merged into epic e6fc1d4 (#133); epic sync ba2c9a8, 1095 pass |
| A5.7 | [Manual pins and release-run warnings](../orcid-mock-plan/.context/plans/production/cards/A5.7.md) | - | worker | network | claude-worker | done | - | 148 | r1 merge, 2 nits fixed; manager verified | 2026-12-01T01:06 | 4h | merged a2d9997 (#148) |
| A5.8 | [Docs follow-ups after 1.1.0](../orcid-mock-plan/.context/plans/production/cards/A5.8.md) | - | worker-light | network | claude-worker | done | - | 149 | r1 merge, nits plus lead-c1-2 widening; manager verified | 2026-12-01T01:06 | 2h | merged 990e14c (#149) |
| C10 | [Creation authorization by owner allowlist](../orcid-mock-plan/.context/plans/production/cards/C10.md) | - | worker-hard | network | claude-worker | done | C3, C5 | 162 | - | 2026-12-01T11:44 | 1d | merged #162 into Epic C (2de9f97, 1244 pass, 16/16); manager verified round 1 (header strip, fail-closed renewal); policy caps wording to QP2 |
| C11 | [Redirect interstitial](../orcid-mock-plan/.context/plans/production/cards/C11.md) | - | worker-hard | network | claude-worker | done | C2 | 160 | r1 panel 2: no security or correctness defect; rebase plus 5 small fixes | 2026-12-01T11:44 | 1d | merged #160 into Epic C (head 50fa742, 1221 pass, checks green); manager verified round 1 |
| C12 | [A tenant deletes itself](../orcid-mock-plan/.context/plans/production/cards/C12.md) | - | worker-light | network | claude-worker | done | C10 | 164 | - | 2026-12-01T16:47-08:00 | 4h | merged #164 into Epic C (c3c3147, 1258 pass, 16/16); manager verified round 1 (deleted flag, QP3 text) |
| C13 | [Hosted hardening](../orcid-mock-plan/.context/plans/production/cards/C13.md) | - | worker | network | claude-worker | done | C10, C11 | 163 | - | 2026-12-01T16:47-08:00 | 4h | merged #163 into Epic C (b142e6e, 1249 pass, 16/16); manager verified L1 gate refusal of repo/org vars |
| A5.9 | [Dependency round](../orcid-mock-plan/.context/plans/production/cards/A5.9.md) | - | worker-light | network | claude-worker | done | - | 161 | r1 merge, 4 follow-ups | 2026-12-01T11:55 | 2h | merged a8e523e (#161) |
| A5.10 | [Dependency follow-ups after A5.9](../orcid-mock-plan/.context/plans/production/cards/A5.10.md) | - | worker | network | claude-worker | done | - | 221 | r1 code+comments: 2 Important, 5 Suggestions, all fixed; fix diff read by manager | 2026-12-25T15:44 | 4h | merged f13525a4d6c2924f11c4a6de48e64596de3050ee |
| C14 | [Self-delete ordering and the delisting note](../orcid-mock-plan/.context/plans/production/cards/C14.md) | - | worker-light | network | claude-worker | done | C12 | 166 | - | 2026-12-01T18:41-08:00 | 4h | merged #166 into Epic C (e10db99, 1261 pass); lead-c14-1 residual recorded |
| C15 | [Hosted secrets in Infisical](../orcid-mock-plan/.context/plans/production/cards/C15.md) | - | worker | network | claude-worker | done | C14 | 168 | - | 2026-12-02T09:47-08:00 | 8h | merged #168 into Epic C; manager verified round 1 (use limit 2, revoke message, QI9, Cloudflare audit review) |
| C16 | [Two deploy projects in the docs](../orcid-mock-plan/.context/plans/production/cards/C16.md) | - | worker-light | network | claude-worker | done | C15 | 170 | - | 2026-12-02T11:31-08:00 | 4h | merged #170 into Epic C; manager verified round 1 |
| C17 | [One deploy project in the docs](../orcid-mock-plan/.context/plans/production/cards/C17.md) | - | worker-light | network | claude-worker | done | C16 | 172 | - | 2026-12-02T15:03-08:00 | 4h | merged #172 into Epic C; manager verified round 2 |
| C18 | [Production deploys on its release tag](../orcid-mock-plan/.context/plans/production/cards/C18.md) | - | worker-hard | network | claude-worker | done | C17 | 176 | - | 2026-12-02T17:35-08:00 | 8h | merged #176 into Epic C; manager verified round 1 (highest-tag re-check before deploy) |
| C19 | [Owner: machine account, one approval, staging from main](../orcid-mock-plan/.context/plans/production/cards/C19.md) | - | none | owner | - | done | C7 | - | - | - | - | done 2026-12-03: steps 3-5 by the manager; steps 1-2 dropped by the owner (QM1); lead to update C19 and C9 (lead-qm1-1) |
| C20 | [Seam fixes before Epic C merges](../orcid-mock-plan/.context/plans/production/cards/C20.md) | - | worker-light | network | claude-worker | done | C18 | 179 | - | 2026-12-02T20:35-08:00 | 4h | merged #179 into Epic C; manager verified the README fixes |
| C21 | [Hosted landing page, ADR 0028](../orcid-mock-plan/.context/plans/production/cards/C21.md) | - | worker | network | claude-worker | done | C7 | 183 | r1 panel 2: 2 medium, lows and nits fixed; manager verified round 1 | 2026-12-02T23:09-08:00 | 1d | merged #183 into main (09c0f7d, 1271 pass, checks green); banner.ts comment moved to C22 (lead-c22-1) |
| C22 | [Hosted service refuses an http base URL](../orcid-mock-plan/.context/plans/production/cards/C22.md) | - | worker-light | network | claude-worker | done | C21 | 185 | r1 panel 2: no defect; lows and nits fixed; manager verified round 1 | 2026-12-02T23:28-08:00 | 4h | merged #185 into main (0814802, 1274 pass, checks green); patch note: router.ts:870 and tests/helpers/oidc-issuer.ts:7 comments still say loopback |
| C23 | [ADR 0029: no required approval, no machine account](../orcid-mock-plan/.context/plans/production/cards/C23.md) | - | worker-light | network | claude-worker | done | C19 | 187 | r1 one reviewer: 4 medium, 6 low fixed; manager verified | 2026-12-03T00:34-08:00 | 4h | merged #187 into main (412b33d) |
| C24 | [Gate admits staging from main only](../orcid-mock-plan/.context/plans/production/cards/C24.md) | - | worker-light | network | claude-worker | done | C23 | 189 | r1 panel 2: nothing blocking; helper collapsed, comments, 2 staging fixtures; manager verified | 2026-12-03T00:56-08:00 | 4h | merged #189 into main (d091fea); staging redeploy from main dispatched |
| C25 | Deploy-time BASELINE_JSON and ./worker export | - | worker-hard | network | claude-worker | done | - | 223 | r1 1 Important, 6 Suggestions fixed; r2 delta: all confirmed, 1 Minor (put-code exhaustion hang) | 2026-12-25T15:44 | 1.5d | merged 6d538b07ec44c81cef6fc18d96056472aea7099d |
| A5.11 | Pinned Bun to 1.5.0, all parts together | - | worker | network | claude-worker | done | A5.10 | 228 | r1 code+security+tests+comments: 0 Important, 3 Suggestions, all accepted | 2026-12-25T16:21 | 4h | merged ff732b3869c706431e4b5d661943ff1bf000345b |

## Questions

| ID | Step | Question | Options | Default | Needed by | State | Answer |
|---|---|---|---|---|---|---|---|
| Q7 | CP2 | Who is the hosted service for, and how do they create a tenant (D11)? | CI and previews: POST /tenants with a GitHub Actions OIDC token, no public page (Recommended) / the same plus a Turnstile page / a Turnstile page only | none | 2027-01-08 | answered | CI via OIDC: POST /tenants with a GitHub Actions OIDC token, per-repository quota, admin-token renewal to a max lifetime; no public page (owner, 2026-12-01) (owner, 2026-12-01T00:02-08:00) |
| Q8 | CP2 | Which hostname serves the hosted mode (D12)? | A dedicated registrable domain outside nemar.org (Recommended) / the workers.dev address only | none | 2027-01-08 | answered | A dedicated registrable domain outside nemar.org (owner, 2026-12-01) (owner, 2026-12-01T00:02-08:00) |
| Q9 | CP2 | Which Cloudflare account and plan host it? | Dedicated account on Workers Paid with a billing alert and the kill switches (Recommended) / dedicated account on Free / NEMAR's existing account | none | 2027-01-08 | answered | Neither dedicated option: the existing organization Cloudflare account that hosts NEMAR and other projects; no second account (owner, 2026-12-01) (owner, 2026-12-01T00:02-08:00) |
| Q10 | CP2 | Who approves the hosted service's policy text? | You, from C4's draft (Recommended) / NEMAR institutional review as well | none | 2027-01-08 | answered | The owner approves, from C4's draft (owner, 2026-12-01) (owner, 2026-12-01T00:02-08:00) |
| Q15 | C1 | Is the shared lab Cloudflare account (Q9) on Workers Paid? Yes or no only | Yes, Workers Paid / No, Free plan (lead re-plans path 4) | none | 2026-12-08T00:00 | answered | Yes, Workers Paid (owner, 2026-12-01) (owner, 2026-12-01T01:04-08:00) |
| QA | C6 | Deploy credentials for the hosted Workers on the shared account? | Per-Worker tokens, you create each Worker once (Recommended) / Account-wide Workers Scripts Edit / A dedicated account | none | 2026-12-08T00:00 | answered | Per-Worker account-owned tokens; the owner creates each hosted Worker once (owner, 2026-12-01) (owner, 2026-12-01T06:30-08:00) |
| QB | C6 | Do you hold the account roles to create per-Worker tokens and Workers (Super Admin or API Token Provisioning, plus Workers Admin)? | Yes (Recommended) / No, someone else runs C6 steps 1, 2, 5 / No, use a dedicated account | none | 2026-12-08T00:00 | answered | Yes, the owner holds the roles to create per-Worker tokens and Workers (owner, 2026-12-01) (owner, 2026-12-01T06:30-08:00) |
| QC1 | C5 | When are the two hosted GitHub environments created? | Now, empty, reviewer, policies, admin bypass off (Recommended) / In C6 as planned | none | 2026-12-08T00:00 | answered | Now: the owner creates hosted-staging and hosted-production empty, with a required reviewer, policies, admin bypass off (owner, 2026-12-01) (owner, 2026-12-01T10:41-08:00) |
| QC2 | C5 | Which GitHub identity do the agents use for this repository? | Keep the admin credential plus a manager rule never to approve deployments, push v* tags, or write environments, rulesets or variables; a machine account before 1.2.0 (Recommended) / A machine account with the write role now / Keep as is | none | 2026-12-08T00:00 | answered | Admin credential plus a standing manager rule (no deployment approvals, no v* tag pushes, no environment/ruleset/variable writes); a write-role machine account before 1.2.0 (owner, 2026-12-01) (owner, 2026-12-01T10:41-08:00) |
| QC3 | C5 | Which tag may the hosted production deploy take? | Only the highest stable tag; a rollback is a new patch release (Recommended) / Any plain tag on main | none | 2026-12-08T00:00 | answered | Production deploys only the highest stable tag; a rollback is a new patch release (owner, 2026-12-01) (owner, 2026-12-01T10:41-08:00) |
| QH1 | C4 | Who may create hosted tenants? | Listed owners only, added on request, nemarOrg at launch (Recommended) / Any repository with per-owner caps, a deny list and reserved capacity / As built, lockout documented | none | 2026-12-08T00:00 | answered | Listed owners only: an allowlist of GitHub owners, nemarOrg at launch, others added on request by GitHub issue; per-owner caps and a reserved probe pool (owner, 2026-12-01) (owner, 2026-12-01T11:40-08:00) |
| QH2 | C4 | How does hosted sign-in redirect to a non-loopback host? | A script-free interstitial showing the target (Recommended) / Only loopback and .test redirect URIs on the hosted service / Unchanged, documented | none | 2026-12-08T00:00 | answered | A script-free interstitial for non-loopback redirect targets; loopback, .localhost and .test redirect directly (owner, 2026-12-01) (owner, 2026-12-01T11:40-08:00) |
| Q10b | C4 | Do you approve the hosted policy text in C4's PR #154 (SECURITY.md Policy, served at /policy)? | Approve as written / Approve with changes (say which) | none | 2026-12-08T00:00 | answered | Approved as written (owner, 2026-12-01) (owner, 2026-12-01T11:52-08:00) |
| QP1 | C10 | Approve the added /policy words: a few places are kept for the service's own uptime probe? | Approve (Recommended) / Drop the words / Reword | Approve (Recommended) | 2026-12-02T18:00 | answered | Approve: keep the added /policy words on the probe's reserved places (owner, 2026-12-01T16:19-08:00) |
| QP2 | C12 | Name the per-owner caps on /policy: Creation has caps for each owner (20 live tenants and 60 creations a UTC day) and for the service as a whole? | Approve (Recommended) / Leave as is / Reword | Approve (Recommended) | 2026-12-02T18:00 | answered | Approve: /policy names per-owner caps (20 live, 60 creations a UTC day); lands in C12 (owner, 2026-12-01T16:46-08:00) |
| QP3 | C12 | Spell out UTC on /policy: 60 creations a Coordinated Universal Time (UTC) day? | Spell it out (Recommended) / Keep UTC | Spell it out (Recommended) | 2026-12-02T18:00 | answered | Spell it out: 60 creations a Coordinated Universal Time (UTC) day, on /policy and SECURITY.md (owner, 2026-12-01T18:19-08:00) |
| QCP5 | C9 | Confirm CP5's security go: no open Critical, High or Medium finding; C14 fixes one Low; C9 waits for the write-role machine account? | Confirm the go (Recommended) / Hold | Confirm the go (Recommended) | 2026-12-03T18:00 | answered | Confirm the go: no open Critical/High/Medium; C14 fixes one Low; C9 waits for the machine account (owner, 2026-12-01T18:46-08:00) |
| QI1 | C15 | Owner's Infisical instance? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Self-hosted; address not yet given (owner, 2026-12-02T09:37-08:00) |
| QI2 | C15 | Project and environment names? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Existing NEMAR project with default dev and prod environments (owner, 2026-12-02T09:37-08:00) |
| QI3 | C15 | Who creates the two identities? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Owner: one OIDC identity already connected to the app; reuse proposed (owner, 2026-12-02T09:37-08:00) |
| QI4 | C15 | Who may read the hosted secrets? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Owner plus NEMAR project admins (owner, 2026-12-02T09:37-08:00) |
| QI5 | C15 | Actions policy allows the Infisical action? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Yes: org and repo allow all actions (API) (owner, 2026-12-02T09:37-08:00) |
| QI1b | C15 | May the Infisical address appear in the workflow? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Yes, plain text in the workflow (owner) (owner, 2026-12-02T09:46-08:00) |
| QI1c | C15 | Can GitHub-hosted runners reach the instance, OIDC on? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Yes: public status 200, OIDC login route live (manager check) (owner, 2026-12-02T09:46-08:00) |
| QI2b | C15 | Staging to dev, production to prod, two folders? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Yes: deploy and worker folders under /orcid-mock-hosted (owner) (owner, 2026-12-02T09:46-08:00) |
| QI3b | C15 | Create two new dedicated identities? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Yes, two new identities; manager may create them in Chrome (owner) (owner, 2026-12-02T09:46-08:00) |
| QI8 | C15 | Default emergency stop? | As answered / Other | As answered | 2026-12-03T18:00 | answered | Zone firewall block rule, after the environment's SERVING_ENABLED=false (owner) (owner, 2026-12-02T09:46-08:00) |
| QI9 | C6 | Delete or narrow the org-Admin Infisical machine identity before a deploy token is stored? | Delete it (Recommended) / Narrow it and rotate / Keep it | Delete it (Recommended) | 2026-12-03T18:00 | answered | Delete the org-Admin machine identity before a deploy token is stored (owner, 2026-12-02T09:54-08:00) |
| QI10 | C6 | With no Infisical audit log, keep the one-year token lifetime? | Keep one year (Recommended) / Back to 90 days / Upgrade Infisical | Keep one year (Recommended) | 2026-12-03T18:00 | answered | Keep the one-year lifetime; Cloudflare audit log reviewed at each rotation (owner, 2026-12-02T09:54-08:00) |
| QI11 | C6 | Two new Infisical projects, one per hosted environment, holding only its deploy token and account id? | Yes, two deploy projects (Recommended) / Upgrade to Enterprise / Back to GitHub secrets | Yes, two deploy projects (Recommended) | 2026-12-03T18:00 | answered | Yes: two deploy projects, one per hosted environment; Worker keys stay in the NEMAR project (owner, 2026-12-02T11:31-08:00) |
| Q16 | C18 | Which hosted deploys should run without your approval? | Production only, on its release tag (Recommended) / Both / Keep both approvals | Production only, on its release tag (Recommended) | 2026-12-04T18:00 | answered | Both: staging and production deploy without the owner's approval (owner, 2026-12-02T17:09-08:00) |
| OQ1 | C18 | Stop a staging job reading production's token before staging loses its reviewer? | Two identities and two projects (Recommended) / Production token back in a GitHub environment secret / Keep staging's reviewer | Two identities and two projects (Recommended) | 2026-12-04T18:00 | answered | Keep one Infisical project and identity; accept that staging can read production's token (owner, 2026-12-02T17:27-08:00) |
| OQ2 | C18 | Where does the person's check move? | Default-deny CODEOWNERS with code-owner review (Recommended) / One required approval on every PR into main | Default-deny CODEOWNERS with code-owner review (Recommended) | 2026-12-04T18:00 | answered | One required approval on every PR into main (owner, 2026-12-02T17:27-08:00) |
| OQ3 | C18 | The two apps with administration write on all repositories? | Exclude this repo from one, drop admin from the other (Recommended) / Keep them as a residual | Exclude this repo from one, drop admin from the other (Recommended) | 2026-12-04T18:00 | answered | Keep both apps; record the residual (owner, 2026-12-02T17:27-08:00) |
| QL1 | C8 | Add a static landing page at / of the hosted service before 1.2.0? (today / answers 404; the lead would write a new card) | Yes, small static page in 1.2.0 / Yes, but after 1.2.0 / No | Yes, small static page in 1.2.0 | 2026-12-05T09:00 | answered | Yes, small static page in 1.2.0 (owner, 2026-12-02T23:05-08:00) |
| Q-TAG | C9 | Tag v1.2.0 now? It publishes to npm, PyPI and ghcr with no further approval, accepts ADR 0031, and starts the production deploy of the hosted service, which waits for a reviewer | yes, tag it and keep the reviewer for this first deploy (Recommended) / yes, and the owner removes the reviewers first / not yet | none | - | answered | yes, tag it (owner, 2026-12-25T20:28-08:00) |

## Proposals

| ID | Time | Proposal | Why | State |
|---|---|---|---|---|

## Agents

| Agent | Role | Slot | Model | Step | Started | State |
|---|---|---|---|---|---|---|
| rev-P0 | reviewer | claude-worker | opus medium | P0 | 14:46 | done |
| rev-P0-r2 | reviewer |  | opus medium | P0 | 15:10 | done |
| impl-A1.1 | implementer | claude-worker | opus xhigh | A1.1 | 15:50 | done |
| impl-B1 | implementer | claude-opus | opus xhigh | B1 | 15:50 | done |
| rev-B1 | reviewer |  | opus medium | B1 | 16:25 | done |
| rev-B1-r2 | reviewer |  | opus medium | B1 | 16:45 | done |
| impl-B3 | implementer | claude-worker | opus xhigh | B3 | 19:15 | done |
| impl-A1.4 | implementer | claude-worker | opus xhigh | A1.4 | 19:15 | done |
| rev-A1.1-code | reviewer |  | opus medium | A1.1 | 19:25 | done |
| rev-A1.1-tests | reviewer |  | opus medium | A1.1 | 19:25 | done |
| rev-A1.1-r2 | reviewer |  | opus medium | A1.1 | 19:55 | done |
| impl-A1.2 | implementer | claude-worker | haiku max | A1.2 | 20:30 | done |
| rev-B3-code | reviewer |  | opus medium | B3 | 20:00 | done |
| rev-B3-tests | reviewer |  | opus medium | B3 | 20:00 | done |
| rev-B3-types | reviewer |  | opus medium | B3 | 20:00 | done |
| rev-A1.4-code | reviewer |  | opus medium | A1.4 | 20:30 | done |
| rev-A1.4-tests | reviewer |  | opus medium | A1.4 | 20:30 | done |
| rev-A1.4-errors | reviewer |  | opus medium | A1.4 | 20:30 | done |
| rev-A1.2 | reviewer |  | opus medium | A1.2 | 20:40 | done |
| impl-A4.1 | implementer | claude-worker | opus xhigh | A4.1 | 20:45 | done |
| impl-A1.3 | implementer | claude-worker | opus medium | A1.3 | 21:00 | done |
| rev-A1.3 | reviewer |  | opus medium | A1.3 | 21:10 | done |
| rev-A1.4-r2 | reviewer |  | opus medium | A1.4 | 21:20 | done |
| impl-B2.1 | implementer | claude-worker | opus xhigh | B2.1 | 23:10 | done |
| impl-B3.1 | implementer | claude-worker | opus medium | B3.1 | 23:10 | done |
| rev-A4.1-code | reviewer |  | opus medium | A4.1 | 00:06 | done |
| rev-A4.1-sec | reviewer |  | opus medium | A4.1 | 00:06 | done |
| rev-B3.1 | reviewer |  | opus medium | B3.1 | 00:06 | done |
| rev-B2.1-code | reviewer |  | opus medium | B2.1 | 00:06 | done |
| rev-B2.1-tests | reviewer |  | opus medium | B2.1 | 00:06 | done |
| rev-B2.1-sec | reviewer |  | opus medium | B2.1 | 00:06 | done |
| impl-B2.2 | implementer | claude-worker | opus medium | B2.2 | 00:40 | done |
| impl-A3.1 | implementer | claude-worker | haiku max | A3.1 | 00:50 | done |
| impl-B2.2-r | implementer | claude-worker | opus medium | B2.2 | 00:50 | done |
| rev-A3.1 | reviewer |  | opus medium | A3.1 | 01:00 | done |
| rev-B2.2-code | reviewer |  | opus medium | B2.2 | 01:05 | done |
| rev-B2.2-tests | reviewer |  | opus medium | B2.2 | 01:05 | done |
| impl-a1-5 | implementer | claude-worker |  | A1.5 | 2026-11-29T17:15-08:00 | done |
| rev-a1-5-code | reviewer | - |  | A1.5 | 2026-11-29T17:22-08:00 | done |
| rev-a1-5-docs | reviewer | - |  | A1.5 | 2026-11-29T17:22-08:00 | done |
| rev-a1-5-r2 | reviewer | - |  | A1.5 | - | done |
| a51-worker | implementer | claude-worker | Opus medium | A5.1 | 2026-11-30T06:52 | done |
| a51-review | reviewer | - | Opus medium | A5.1 | 2026-11-30T07:00 | done |
| b4-worker | implementer | claude-worker | Opus xhigh | B4 | 2026-11-30T08:25 | done |
| b4-review-code | reviewer | - | Opus medium | B4 | 2026-11-30T07:36 | done |
| b4-review-tests | reviewer | - | Opus medium | B4 | 2026-11-30T07:36 | done |
| b4-review-errors | reviewer | - | Opus medium | B4 | 2026-11-30T07:36 | done |
| a24-worker | implementer | claude-worker | Opus medium | A2.4 | 2026-11-30T08:25 | done |
| a24-review | reviewer | - | Opus medium | A2.4 | 2026-11-30T07:55 | done |
| b4-review-r2 | reviewer | - | Opus medium | B4 | 2026-11-30T08:30 | done |
| a24-review-fix | reviewer | - | Opus medium | A2.4 | 2026-11-30T08:32 | done |
| a42-worker | implementer | claude-worker | Haiku max | A4.2 | 2026-11-30T08:39 | done |
| a42-review | reviewer | - | Opus medium | A4.2 | 2026-11-30T08:48 | done |
| impl-A5-10 | implementer | claude-worker | Opus medium | A5.10 | 2026-12-25T15:44 | done |
| impl-baseline | implementer | claude-worker | Opus xhigh | C25 | 2026-12-25T15:44 | done |
| impl-A5-11 | implementer | claude-worker | Opus medium | A5.11 | 2026-12-25T16:21 | done |
| impl-C8 | implementer | claude-worker | Opus medium | C8 | 2026-12-25T17:10 | done |
