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
| Plan | .context/plans/production/plan.md |
| Repo | nemarOrg/orcid-mock |
| Integration branch | main for Track A; feature/issue-N-epic-worker (Epic B); feature/issue-N-epic-hosted (Epic C) |
| Manager id | - |
| State | paused |
| Cadence | 30m with workers running, 60m waiting on people |
| Last tick | - |
| Next tick | - |
| Stop when | every step done, or all remaining work waits on the owner |
| Created | 2026-11-28T13:21-08:00 |

## Parity

| Tier | Claude | Codex | Copilot | Notes |
|---|---|---|---|---|
| worker-light | Haiku max | gpt-6-luna max | cost-efficient coding model | clear, repeatable cards from a full brief: pin bumps, release cuts (owner routing: Haiku max) |
| worker | Opus medium | gpt-6-luna max | balanced coding model | routine implementation and documentation (owner routing: Opus medium); no Sonnet anywhere |
| worker-hard | Opus xhigh | gpt-6.1-terra xhigh | balanced reasoning model | security, authorization, storage, the release pipeline (owner routing: Opus xhigh for hard tasks) |
| lead | Opus xhigh | gpt-6.2-sol xhigh | strong reasoning model | planning, design records, outline cards at checkpoints, first-level advice (owner routing: Opus xhigh) |
| frontier | Fable | gpt-6.2-astra xhigh | strongest model | Fable only on plan section 0.6 triggers: lead tier cannot decide, an item looped three times, the CP2 and CP4 anticipation passes |
| reviewer | Opus medium | gpt-6-luna max | balanced coding model | project:pr-review-toolkit reviewers and seam reviews; Claude only here, so a fresh context stands in for a different family |

## Slots

| Slot | Platform | Tiers | Max | Can | Notes |
|---|---|---|---|---|---|
| claude-worker | Claude | worker-light, worker, worker-hard, reviewer | 3 | gui, browser, network | no local Docker: Docker gates are proven by CI; GUI or computer use only with the owner's announced consent |
| claude-opus | Claude | lead | 1 | gui, browser, network | lead-tier cards (B1, C1, C4); one at a time |
| codex | Codex | worker-light, worker, worker-hard, lead | 0 | | owner opens this slot; never computer use or visible runs |

## Budget

| Item | Limit | Used | Resets | Notes |
|---|---|---|---|---|
| Agents today | 30 | 0 | daily | proposed for owner approval (template 40); about 4 steps x 6 agents + a seam or advisor; below the agent-fanout hard cap of 40 |
| Agents this wave | 15 | 0 | wave | template default; no named waves in this plan (D13); applies only if a checkpoint names one |
| Advisor consults | 4 | 0 | never | whole plan; lead tier, or Fable on the plan's frontier triggers (section 0.6) |

## Waves

| Wave | Goal | Agents | State | Exit gate |
|---|---|---|---|---|

## Steps

| ID | Title | Wave | Tier | Needs | Slot | State | Depends | PR | Review | Started | Timebox | Next |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A1.1 | [Security bumps and admin-guard tests](cards/A1.1.md) | - | worker-hard | network | - | todo | - | - | - | - | 1d | ready: first dispatch; Track A, base main |
| A1.2 | [Bun five pins and Actions pins](cards/A1.2.md) | - | worker-light | network | - | todo | A1.1 | - | - | - | 4h | after A1.1 (shared lockfiles) |
| A1.3 | [Tool bumps](cards/A1.3.md) | - | worker | network | - | todo | A1.2 | - | - | - | 1d | after A1.2; then close superseded Dependabot PRs (runbook 8) |
| A2.1 | [Owner: npm org, token, PyPI publisher, public packages](cards/A2.1.md) | - | - | owner | - | todo | - | - | - | - | 2d | owner: card A2.1; questions Q1, Q2 |
| A2.2 | [Owner: sandbox client and a green sandbox run](cards/A2.2.md) | - | - | owner | - | todo | - | - | - | - | 2d | owner: card A2.2; manager dispatches the run after the report |
| A2.3 | [Sandbox conformance fixes](cards/A2.3.md) | - | worker-hard | network | - | outline | - | - | - | - | - | outline: lead completes at CP-S; dropped if A2.2 goes green |
| A3.1 | [Release cut 1.0.0-rc.1](cards/A3.1.md) | - | worker-light | network | - | blocked | A1.3 | - | - | - | 2h | question gate: Q1 and Q2 (runbook 6); owner merges |
| A3.2 | [Owner: merge, tag v1.0.0-rc.1, image public](cards/A3.2.md) | - | - | owner | - | todo | A3.1, A2.1 | - | - | - | 1d | owner: card A3.2; then registry checks (runbook 8) |
| A4.1 | [Trusted publishing for npm (ADR 0010)](cards/A4.1.md) | - | worker-hard | network | - | blocked | A3.2 | - | - | - | 1d | question gate: Q3 (runbook 6) |
| A4.2 | [Release cut 1.0.0-rc.2](cards/A4.2.md) | - | worker-light | network | - | todo | A4.1 | - | - | - | 2h | owner merges |
| A4.3 | [Owner: trusted publishers, tag rc.2, delete token](cards/A4.3.md) | - | - | owner | - | todo | A4.2 | - | - | - | 1d | owner: card A4.3, all on one day (2-day npm window) |
| A5.1 | [README: which way to run it](cards/A5.1.md) | - | worker | network | - | todo | A3.2 | - | - | - | 4h | may run beside A4.1 (README collision rule) |
| A5.2 | [Seam review of Track A](cards/A5.2.md) | - | reviewer | network | - | todo | A4.3, A5.1, A2.2 | - | - | - | 3h | lens seam, mode epic over 15ea4b4..main |
| A5.3 | [Release cut 1.0.0](cards/A5.3.md) | - | worker-light | network | - | todo | A5.2 | - | - | - | 2h | owner merges |
| A5.4 | [Owner: tag v1.0.0, post-release checks](cards/A5.4.md) | - | - | owner | - | todo | A5.3 | - | - | - | 1d | owner: card A5.4; then CP2 |
| A6 | [Adopt orcid-mock in nemar-cli (#17)](cards/A6.md) | - | worker | network | - | outline | A5.4 | - | - | - | - | outline: lead completes at CP2; owner merges in nemar-cli |
| B1 | [Design records ADRs 0011 to 0014](cards/B1.md) | - | lead | network | - | blocked | - | - | - | - | 1d | question gate: Q4 and Q5 (runbook 6); creates Epic B issue and branch |
| B2.1 | [Admin token, baseline, body cap, cookie path](cards/B2.1.md) | - | worker-hard | network | - | todo | B1 | - | - | - | 2d | may run beside B3 |
| B3 | [Durable Object store, contract in workerd](cards/B3.md) | - | worker-hard | network | - | todo | B1 | - | - | - | 2d | may run beside B2.1 |
| B2.2 | [Helpers and conformance send the token](cards/B2.2.md) | - | worker | network | - | todo | B2.1 | - | - | - | 1d | after B2.1 |
| B4 | [Self-hosted Worker entry](cards/B4.md) | - | worker-hard | network | - | todo | B2.2, B3 | - | - | - | 2d | after B2.2 and B3 |
| B5 | [Owner: scratch Cloudflare deploy](cards/B5.md) | - | - | owner | - | todo | B4 | - | - | - | 2d | owner: card B5 |
| B6 | [Epic B final PR: seam review](cards/B6.md) | - | reviewer | network | - | todo | B5, A5.4 | - | - | - | 3h | manager syncs and opens the final PR first; owner merges (regular merge) |
| B7 | [Release cut 1.1.0](cards/B7.md) | - | worker-light | network | - | todo | B6 | - | - | - | 2h | owner merges |
| B8 | [Owner: tag v1.1.0 and verify](cards/B8.md) | - | - | owner | - | todo | B7 | - | - | - | 1d | owner: card B8; then CP4 |
| C1 | [Hosted policy ADR 0015](cards/C1.md) | - | lead | network | - | outline | B8 | - | - | - | - | outline: lead completes at CP4 |
| C2 | [Tenant router, creation, TTL, limits](cards/C2.md) | - | worker-hard | network | - | outline | C1 | - | - | - | - | outline: lead completes at CP4 |
| C3 | [Creation page, Turnstile, rate limit](cards/C3.md) | - | worker | network | - | outline | C2 | - | - | - | - | outline: lead completes at CP4 |
| C4 | [Security review, threat model, policy](cards/C4.md) | - | lead | network | - | outline | C2 | - | - | - | - | outline: lead completes at CP4; CP5 go or no-go |
| C5 | [Deploy workflow, staging, probe](cards/C5.md) | - | worker-hard | network | - | outline | C2 | - | - | - | - | outline: lead completes at CP4 |
| C6 | [Owner: Cloudflare, hosted env, Turnstile, DNS](cards/C6.md) | - | - | owner | - | outline | C5 | - | - | - | - | outline: lead completes at CP4 |
| C7 | [Epic C final PR: seam review](cards/C7.md) | - | reviewer | network | - | todo | C3, C4, C6 | - | - | - | 3h | manager syncs and opens the final PR first; owner merges (regular merge) |
| C8 | [Release cut 1.2.0](cards/C8.md) | - | worker-light | network | - | todo | C7 | - | - | - | 2h | owner merges; the tag starts the hosted deploy |
| C9 | [Owner: tag v1.2.0, production deploy](cards/C9.md) | - | - | owner | - | outline | C8 | - | - | - | - | outline: lead completes at CP4 |

## Questions

| ID | Step | Question | Options | Default | Needed by | State | Answer |
|---|---|---|---|---|---|---|---|
| Q1 | A2.1 | Does the npm organization nemarorg exist under your control? | It exists, proceed (Recommended) / Create the free org nemarorg on npmjs.com now / Rename the scope before anything is public | none | 2026-12-01T17:00 | open |  |
| Q2 | A3.1 | How are the npm packages first created (plan D5)? | rc.1 via the token path with a 7-day token, then trusted publishing from rc.2 (Recommended) / Hand-publish a placeholder, trusted publishing from rc.1 / Tag 1.0.0 on the token, 1.0.1 on trusted publishing | none | 2026-12-01T17:00 | open |  |
| Q3 | A4.1 | May the Release workflow's npm job use the npm command line, the one exception to Bun-only (ADR 0010)? | Yes, npm publish of Bun-packed tarballs with trusted publishing (Recommended) / Stage-only tokens, npm stage publish, your 2FA per release / Wait for bun OIDC (blocks releases after January 2027) | none | 2026-12-05T17:00 | open |  |
| Q4 | B1 | Where do paths 3 and 4 run (open question 4, plan D7)? | Cloudflare Workers with SQLite-backed Durable Objects (Recommended) / A container on NEMAR infrastructure | none | 2026-12-01T17:00 | open |  |
| Q5 | B1 | Does Epic B start now on its epic branch, in parallel with Track A (plan D2)? | Yes, Track A first in priority, nothing to main before v1.0.0 (Recommended) / Hold Epic B until v1.0.0 is public | none | 2026-11-30T17:00 | open |  |
| Q6 | A3.2 | Who merges the release-cut PRs (A3.1, A4.2, A5.3, B7, C8)? | You merge each and tag it right away (Recommended) / The manager merges after the merge gate, you only tag | none | 2026-12-02T17:00 | open |  |
| Q7 | A2.2 | If the sandbox client cannot be registered by 2026-12-10, what gates 1.0.0? | Keep the full sandbox run as the gate; 1.0.0 slips (Recommended) / Accept an anonymous-only sandbox run (skips token and authenticated reads) | none | 2026-12-10T17:00 | open |  |
| Q8 | C1 | Which hostname serves the hosted mode (plan D12; NEMAR CORS allows *.nemar.org)? | A dedicated registrable domain (Recommended) / orcid-mock.nemar.org with CSP, banner, and excluded from the backend CORS allowance / The Worker's workers.dev address only | none | 2027-01-08T17:00 | open |  |
| Q9 | C6 | Which Cloudflare account hosts the hosted mode? | NEMAR's existing account, its own Worker and a scoped API token (Recommended) / A new account just for this service | none | 2027-01-08T17:00 | open |  |
| Q10 | C1 | Which Cloudflare plan at launch? | Free, with the CREATION_ENABLED kill switch and daily caps as the cost ceiling (Recommended) / Workers Paid (5 USD a month) from the start | none | 2027-01-08T17:00 | open |  |
| Q11 | C4 | Who approves the hosted policy text (best effort, fictional data only, deletion at TTL, abuse, contact)? | You, from C4's draft (Recommended) / NEMAR institutional review as well (adds lead time) | none | 2027-01-08T17:00 | open |  |

## Proposals

| ID | Time | Proposal | Why | State |
|---|---|---|---|---|

## Agents

| Agent | Role | Slot | Model | Step | Started | State |
|---|---|---|---|---|---|---|
