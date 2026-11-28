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
| Manager id | - |
| State | paused |
| Cadence | 30m with workers running, 60m waiting on people |
| Last tick | - |
| Next tick | - |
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
| Agents today | 30 | 0 | daily | proposed for owner approval (template 40); about 4 steps x 6 agents + a lead call, seam, or advisor; below the agent-fanout hard cap of 40 |
| Agents this wave | 15 | 0 | wave | template default; no named waves in this plan (D13); applies only if a checkpoint names one |
| Advisor consults | 10 | 0 | never | whole plan; lead tier, or Fable on the plan's frontier triggers (section 0.6); each also spends Agents today |

## Waves

| Wave | Goal | Agents | State | Exit gate |
|---|---|---|---|---|

## Steps

| ID | Title | Wave | Tier | Needs | Slot | State | Depends | PR | Review | Started | Timebox | Next |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P0 | [Pack PR: review, owner merges](../orcid-mock-plan/.context/plans/production/cards/P0.md) | - | reviewer | network | - | todo | - | - | - | - | 2h | first tick: board moved, Q0 approved, pack PR opened (runbook 5); owner merges (regular) |
| A1.1 | [Security bumps and admin-guard tests](../orcid-mock-plan/.context/plans/production/cards/A1.1.md) | - | worker-hard | network | - | todo | P0 | - | - | - | 1d | Track A, base main |
| A1.2 | [Bun five pins and Actions pins](../orcid-mock-plan/.context/plans/production/cards/A1.2.md) | - | worker-light | network | - | todo | A1.1 | - | - | - | 4h | after A1.1 (shared lockfiles) |
| A4.1 | [Trusted publishing for npm (ADR 0010)](../orcid-mock-plan/.context/plans/production/cards/A4.1.md) | - | worker-hard | network | - | blocked | A1.2 | - | - | - | 1d | gate: Q3 yes (runbook 6); lands before rc.1 |
| A1.3 | [Tool bumps](../orcid-mock-plan/.context/plans/production/cards/A1.3.md) | - | worker | network | - | todo | A1.2 | - | - | - | 1d | off the release path; then close superseded Dependabot PRs (runbook 8) |
| A2.1 | [Owner: npm org, PyPI publisher, public packages](../orcid-mock-plan/.context/plans/production/cards/A2.1.md) | - | - | owner | - | todo | - | - | - | - | 1d | owner: card A2.1; Q1; no npm token stored |
| A2.2 | [Owner: sandbox client and a green sandbox run](../orcid-mock-plan/.context/plans/production/cards/A2.2.md) | - | - | owner | - | todo | - | - | - | - | 1d | owner: card A2.2; manager dispatches the run after the report |
| A2.3 | [Sandbox conformance fixes](../orcid-mock-plan/.context/plans/production/cards/A2.3.md) | - | worker-hard | network | - | outline | - | - | - | - | - | outline: lead completes at CP-S; dropped if A2.2 goes green |
| A3.1 | [Release cut 1.0.0-rc.1](../orcid-mock-plan/.context/plans/production/cards/A3.1.md) | - | worker-light | network | - | blocked | A4.1 | - | - | - | 2h | gate: Q1 and Q2 (runbook 6); owner merges in A3.2 |
| A3.2 | [Owner: merge, publish npm by hand, tag rc.1](../orcid-mock-plan/.context/plans/production/cards/A3.2.md) | - | - | owner | - | todo | A3.1, A2.1 | - | - | - | 1d | owner: card A3.2 (Q2 path); release freeze; then registry checks |
| A4.2 | [Release cut 1.0.0-rc.2](../orcid-mock-plan/.context/plans/production/cards/A4.2.md) | - | worker-light | network | - | blocked | A3.2 | - | - | - | 2h | gate: lead's CP1 decision row (runbook 6); owner merges in A4.3 |
| A4.3 | [Owner: trusted publishers, tag rc.2, lock publishing](../orcid-mock-plan/.context/plans/production/cards/A4.3.md) | - | - | owner | - | todo | A4.2 | - | - | - | 1d | owner: card A4.3, all on one day (2-day npm window); release freeze |
| A5.1 | [README: paths, Versioning; supported versions](../orcid-mock-plan/.context/plans/production/cards/A5.1.md) | - | worker | network | - | blocked | A3.2 | - | - | - | 4h | gate: Q5 (runbook 6) |
| A5.2 | [Seam review of Track A](../orcid-mock-plan/.context/plans/production/cards/A5.2.md) | - | reviewer | network | - | todo | A4.3, A5.1, A2.2, A1.3 | - | - | - | 3h | lens seam over 15ea4b4..main; lead confirms the verdict |
| A5.3 | [Release cut 1.0.0](../orcid-mock-plan/.context/plans/production/cards/A5.3.md) | - | worker-light | network | - | todo | A5.2 | - | - | - | 2h | owner merges in A5.4 |
| A5.4 | [Owner: tag v1.0.0, post-release checks](../orcid-mock-plan/.context/plans/production/cards/A5.4.md) | - | - | owner | - | todo | A5.3 | - | - | - | 1d | owner: card A5.4; release freeze; then CP2 |
| A6 | [Adopt orcid-mock in nemar-cli (#17)](../orcid-mock-plan/.context/plans/production/cards/A6.md) | - | worker | network | - | outline | A5.4 | - | - | - | - | outline: lead completes at CP2; owner merges in nemar-cli |
| B1 | [Design records ADRs 0011 to 0014](../orcid-mock-plan/.context/plans/production/cards/B1.md) | - | lead | network | - | blocked | P0 | - | - | - | 1d | gate: Q4 Cloudflare, start now (runbook 6); creates Epic B issue and branch |
| B2.1 | [Admin token and gate, baseline, body cap, cookie](../orcid-mock-plan/.context/plans/production/cards/B2.1.md) | - | worker-hard | network | - | todo | B1 | - | - | - | 2d | may run beside B3 |
| B3 | [Versioned Durable Object store, contract in workerd](../orcid-mock-plan/.context/plans/production/cards/B3.md) | - | worker-hard | network | - | todo | B1 | - | - | - | 2d | may run beside B2.1 |
| B2.2 | [Helpers and conformance send the token](../orcid-mock-plan/.context/plans/production/cards/B2.2.md) | - | worker | network | - | todo | B2.1 | - | - | - | 1d | after B2.1 |
| B4 | [Self-hosted Worker entry](../orcid-mock-plan/.context/plans/production/cards/B4.md) | - | worker-hard | network | - | todo | B2.2, B3, A5.1 | - | - | - | 2d | after B2.2, B3, and A5.1 (epic sync brings A5.1 in) |
| B5 | [Owner: scratch Cloudflare deploy (wrangler@4)](../orcid-mock-plan/.context/plans/production/cards/B5.md) | - | - | owner | - | todo | B4 | - | - | - | 1d | owner: card B5 |
| B6 | [Epic B final PR: seam review](../orcid-mock-plan/.context/plans/production/cards/B6.md) | - | reviewer | network | - | todo | B5, A5.4 | - | - | - | 3h | manager syncs and opens the final PR first; owner merges (regular); then CP4 |
| B7 | [Release cut 1.1.0](../orcid-mock-plan/.context/plans/production/cards/B7.md) | - | worker-light | network | - | todo | B6 | - | - | - | 2h | owner merges in B8 |
| B8 | [Owner: tag v1.1.0, release notes, verify](../orcid-mock-plan/.context/plans/production/cards/B8.md) | - | - | owner | - | todo | B7 | - | - | - | 1d | owner: card B8; release freeze |
| C1 | [Hosted policy ADR 0015](../orcid-mock-plan/.context/plans/production/cards/C1.md) | - | lead | network | - | outline | B6 | - | - | - | - | outline: lead completes at CP4 |
| C2 | [Tenant router, creation, renewal, TTL, operations](../orcid-mock-plan/.context/plans/production/cards/C2.md) | - | worker-hard | network | - | outline | C1 | - | - | - | - | outline: lead completes at CP4 |
| C3 | [Creation page and quota](../orcid-mock-plan/.context/plans/production/cards/C3.md) | - | worker | network | - | outline | C2 | - | - | - | - | outline: lead completes at CP4 |
| C5 | [Deploy workflows, staging, probe](../orcid-mock-plan/.context/plans/production/cards/C5.md) | - | worker-hard | network | - | outline | C2 | - | - | - | - | outline: lead completes at CP4 |
| C4 | [Security review, threat model, policy](../orcid-mock-plan/.context/plans/production/cards/C4.md) | - | lead | network | - | outline | C3, C5 | - | - | - | - | outline: lead completes at CP4; CP5 go or no-go |
| C6 | [Owner: Cloudflare, two environments, keys, DNS](../orcid-mock-plan/.context/plans/production/cards/C6.md) | - | - | owner | - | outline | C5 | - | - | - | - | outline: lead completes at CP4 |
| C7 | [Epic C final PR: seam review](../orcid-mock-plan/.context/plans/production/cards/C7.md) | - | reviewer | network | - | todo | C4, C6 | - | - | - | 3h | CP4 and CP5 add fix cards to Depends; owner merges (regular) |
| C8 | [Release cut 1.2.0](../orcid-mock-plan/.context/plans/production/cards/C8.md) | - | worker-light | network | - | todo | C7 | - | - | - | 2h | owner merges in C9; the tag starts the production deploy |
| C9 | [Owner: tag v1.2.0, production deploy](../orcid-mock-plan/.context/plans/production/cards/C9.md) | - | - | owner | - | outline | C8 | - | - | - | - | outline: lead completes at CP4; needs CP5 go |

## Questions

| ID | Step | Question | Options | Default | Needed by | State | Answer |
|---|---|---|---|---|---|---|---|
| Q0 | P0 | Approve the plan as written: budgets (30 agents/day, 10 advisor consults), parity (no Sonnet; Fable only on 0.6 triggers), merge authority (section 0.4)? | Approve as written (Recommended) / Approve with changes you state / Not yet | none | 2026-11-30T17:00 | open |  |
| Q1 | A2.1 | Does the npm organization nemarorg exist under your control? | It exists, proceed (Recommended) / Create the free org nemarorg on npmjs.com now / Rename the scope before anything is public | none | 2026-12-01T17:00 | open |  |
| Q2 | A3.2 | How are the two npm packages first created at rc.1 (plan D5)? | By hand: bun publish with interactive 2FA, no token kept (Recommended) / By hand with a 7-day bypass token, deleted after / By hand with the npm CLI (npm login, npm publish --otp) | none | 2026-12-01T17:00 | open |  |
| Q3 | A4.1 | May the Release workflow's npm job use the npm CLI (publish, dist-tag), the one exception to Bun-only (ADR 0010)? | Yes, with trusted publishing (Recommended) / Stage-only tokens: npm stage publish plus your 2FA per release / Wait for bun OIDC (automated npm releases stop ~January 2027) | none | 2026-12-02T17:00 | open |  |
| Q4 | B1 | Where do paths 3 and 4 run, and does Epic B start now (plan D2, D7)? | Cloudflare, start now: own branch, Track A first, nothing on main before v1.0.0 (Recommended) / Cloudflare, hold Epic B until v1.0.0 / A container on NEMAR infrastructure (lead re-plans) | none | 2026-11-30T17:00 | open |  |
| Q5 | A5.1 | What does 1.0.0 promise about change (plan D15)? | README Versioning names the public surface; additive changes and fidelity fixes are minors in release notes; latest minor gets security fixes (Recommended) / Same, but response-changing fidelity fixes are majors / No written policy | none | 2026-12-07T17:00 | open |  |

## Proposals

| ID | Time | Proposal | Why | State |
|---|---|---|---|---|

## Agents

| Agent | Role | Slot | Model | Step | Started | State |
|---|---|---|---|---|---|---|
