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
| Last tick | 2026-12-01T16:47-08:00 |
| Next tick | 2026-12-01T17:47-08:00 |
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
| Agents today | 100 | 74 | daily | owner raised to 100 for 2026-12-01 (in session, 13:5x); standing daily limit 60 |
| Agents this wave | 15 | 0 | wave | template default; no named waves in this plan (D13); applies only if a checkpoint names one |
| Advisor consults | 10 | 3 | never | whole plan; lead tier, or Fable on the plan's frontier triggers (section 0.6); each also spends Agents today |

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
| C6 | [Owner: Cloudflare, two environments, keys, DNS](../orcid-mock-plan/.context/plans/production/cards/C6.md) | - | - | owner | - | owner | C5 | - | - | 2026-12-01T11:24 | - | owner: card C6 (Workers, Custom Domains, per-Worker tokens, secrets, namespace-id check); environments already exist |
| C7 | [Epic C final PR: seam review](../orcid-mock-plan/.context/plans/production/cards/C7.md) | - | reviewer | network | - | todo | C4, C6, C10, C11, C12, C13 | - | - | - | 3h | issue #144 |
| C8 | [Release cut 1.2.0](../orcid-mock-plan/.context/plans/production/cards/C8.md) | - | worker-light | network | - | todo | C7, A5.7, A5.9 | - | - | - | 2h | issue #145 |
| C9 | [Owner: tag v1.2.0, production deploy](../orcid-mock-plan/.context/plans/production/cards/C9.md) | - | - | owner | - | todo | C8 | - | - | - | - | issue #146 |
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
| C12 | [A tenant deletes itself](../orcid-mock-plan/.context/plans/production/cards/C12.md) | - | worker-light | network | - | active | C10 | - | - | 2026-12-01T16:47-08:00 | 4h | fix round 1 sent (QP3, storage-failure tombstone, probe retry, 5 tests, ADR 0015, RELEASING, README); then manager verifies and merges |
| C13 | [Hosted hardening](../orcid-mock-plan/.context/plans/production/cards/C13.md) | - | worker | network | - | review | C10, C11 | - | - | 2026-12-01T16:47-08:00 | 4h | r1 fix first (Medium auth: repo/org var fallback enforceable in gate); lead re-ruling lead-c13b, then fix round |
| A5.9 | [Dependency round](../orcid-mock-plan/.context/plans/production/cards/A5.9.md) | - | worker-light | network | claude-worker | done | - | 161 | r1 merge, 4 follow-ups | 2026-12-01T11:55 | 2h | merged a8e523e (#161) |

## Questions

| ID | Step | Question | Options | Default | Needed by | State | Answer |
|---|---|---|---|---|---|---|---|
| Q0 | P0 | Approve the plan as written: budgets (30 agents/day, 10 advisor consults), parity (no Sonnet; Fable only on 0.6 triggers), merge authority (section 0.4)? | Approve as written (Recommended) / Approve with changes you state / Not yet | none | 2026-11-30T17:00 | closed | Approve as written (owner, 2026-11-28T14:42-08:00) |
| Q1 | A2.1 | Does the npm organization nemarorg exist under your control? | It exists, proceed (Recommended) / Create the free org nemarorg on npmjs.com now / Rename the scope before anything is public | none | 2026-12-01T17:00 | closed | We have it on ../nemar-cli, the same org will make this (the npm account behind nemar-cli owns the packages; A2.1 confirms the @nemarorg scope) (owner, 2026-11-28T14:42-08:00) |
| Q2 | A3.2 | How are the two npm packages first created at rc.1 (plan D5)? | By hand: bun publish with interactive 2FA, no token kept (Recommended) / By hand with a 7-day bypass token, deleted after / By hand with the npm CLI (npm login, npm publish --otp) | none | 2026-12-01T17:00 | closed | I make oidc for it (owner configures npm trusted publishing; OIDC from rc.1 if npm allows it before the package exists, else a minimal hand creation) (owner, 2026-11-28T14:42-08:00) |
| Q3 | A4.1 | May the Release workflow's npm job use the npm CLI (publish, dist-tag), the one exception to Bun-only (ADR 0010)? | Yes, with trusted publishing (Recommended) / Stage-only tokens: npm stage publish plus your 2FA per release / Wait for bun OIDC (automated npm releases stop ~January 2027) | none | 2026-12-02T17:00 | closed | Yes: npm CLI with trusted publishing in the release npm job (ADR 0010) (owner, 2026-11-28T14:42-08:00) |
| Q4 | B1 | Where do paths 3 and 4 run, and does Epic B start now (plan D2, D7)? | Cloudflare, start now: own branch, Track A first, nothing on main before v1.0.0 (Recommended) / Cloudflare, hold Epic B until v1.0.0 / A container on NEMAR infrastructure (lead re-plans) | none | 2026-11-30T17:00 | closed | Cloudflare, Epic B starts now, nothing on main before v1.0.0; NEMAR infra if CPU time is high (revisit at CP2) (owner, 2026-11-28T14:42-08:00) |
| Q5 | A5.1 | What does 1.0.0 promise about change (plan D15)? | README Versioning names the public surface; additive changes and fidelity fixes are minors in release notes; latest minor gets security fixes (Recommended) / Same, but response-changing fidelity fixes are majors / No written policy | none | 2026-12-07T17:00 | closed | Minor for fixes (README Versioning; additive and fidelity fixes are minors; latest minor gets security fixes) (owner, 2026-11-28T14:42-08:00) |
| Q11 | - | A4.1: may ADR 0010's npm exception also cover installing npm 11.21.3 (exact, immutable) in the release npm job, since no Node 24 release yet bundles npm 11.21 (needed to move dist-tags under trusted publishing)? | Accept exact npm 11.21.3 (Recommended) / Bundled npm, owner moves next by hand / Wait for a Node 24 bundling npm 11.21 | none | 2026-12-01 | closed | Accept exact npm 11.21.3 (owner, 2026-11-28T22:53-08:00) |
| Q12 | - | On which day do you add the two npm trusted publishers? | On rc.2's tag day, in A4.3 (Recommended) / On rc.1's day; A4.3 re-adds them if rc.2 is over 2 days later / On rc.1's day with rc.2 tagged within 2 days | none | 2026-12-03T17:00 | closed | On rc.2's tag day, in A4.3 (owner, 2026-11-29T17:16-08:00) |
| Q13 | A2.4 | What does your sandbox client-credentials reply put in orcid? Run the Q13 command (plan section 6) in your own terminal and report its one line. | null / the client id / iD: 0009-... / another string / error | none | 2026-12-01 | closed | another string (not printed) (owner, 2026-11-30T07:43-08:00) |
| Q14 | A2.4 | Run the q13b command (lead-a24-1) in your own terminal and report its one line. | the empty string / the four letters null / facts line / error | none | 2026-12-01 | closed | withdrawn: lead-a24-2 replaced lead-a24-1, no owner action |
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

## Proposals

| ID | Time | Proposal | Why | State |
|---|---|---|---|---|
| P1 | 2026-11-28T19:13-08:00 | lead: tell workers to keep scratch files in a scratchpad subdirectory named after their card (shared scratchpad collided between A1.1 and B1) | A1.1 worker patch note 2026-11-28 | accepted |
| P-auto | 2026-11-30 | owner asks that the release approval become automatic once the workflow is proven | each tag waits hours on a manual approval; changing the release environment's reviewers is a repository setting and a plan decision (runbook section 9), so it goes to the lead and owner after rc.2 | accepted |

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
