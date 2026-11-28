# Checkpoints

Scheduled lead reviews for the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
At each one, the lead (Opus at `xhigh`) reads only what its row lists, completes the outline cards that are due, updates [`risks.md`](risks.md), and opens one docs pull request (PR) from `docs/production-plan` into `main` with a note of at most one page and the board as it stands (plan decision D14); the manager merges it with a regular merge after a one-reviewer review.
The manager runs the anticipation pass (how will the owner, reviewers, and users react to the current state, and what will they ask next), a budget and capacity projection, and the batched owner questions; the parity question waits for a mismatch.

## 0. Frontier use at checkpoints

The anticipation pass at CP2 and CP4 may use one Fable consult each (plan section 0.6, trigger 3), spent from the Advisor consults budget, with the brief format of the skill's `references/escalation.md`.
Every other checkpoint uses the lead tier.

## Schedule

| Checkpoint | Trigger | The lead reads | Outputs |
|---|---|---|---|
| CP0 pack review | before the first tick | this pack | Three fresh reviewers: executability (Opus at `medium`: could a literal manager run this?), design (Opus at `xhigh`: is the approach sound and the scope right?), and a user-facing domain reviewer (Opus at `medium`: reading the README and the plan as someone who wants to point a staging system at the mock, will each path work?). Every finding gets a disposition in Appendix A of the plan; then `card` on every non-outline card, `check` on the board, and the owner's approval of the plan, its budgets, its parity, and its merge authority. |
| CP-S sandbox failure | the first real sandbox run fails (A2.2's acceptance, or a Monday run) | the failing run's failing cases only (`gh run view RUN --log-failed`), `conformance/conformance.test.ts`, `conformance/shapes.ts`, the decision records those cases cite | A2.3 completed with one entry per failing case (what the sandbox answered, what the mock answered, which one changes and why); risk R5 updated. |
| CP-W weekly | each Monday after the 05:23 UTC sandbox run, first on 2026-11-30 | `MB status`, the Monday sandbox run's conclusion, Dependabot PRs opened in the past week (`gh pr list --repo nemarOrg/orcid-mock --author app/dependabot`), risks whose date falls in the coming week | The manager's five-line digest (what merged, the critical-path item and its date, idle capacity, budget used, decisions waiting); the lead decides whether new Dependabot PRs become a batched card (honoring the five-pin Bun rule); risk dates read on time. |
| CP1 rc.1 public | A3.2 is `done` | A3.2's report, the rc.1 Release run's summary, risks R1, R2, R4, R10, and `https://docs.npmjs.com/trusted-publishers` again | A4.1 re-checked against npm's current documentation (any change becomes a card edit before dispatch); dates in plan section 5 adjusted; the docs PR. |
| CP2 `v1.0.0` public | A5.4 is `done` | A5.2's seam report, A5.4's checks, Epic B's board rows, nemar-cli's `AGENTS.md`, its testing rules, and the files #17 names | A6 completed in nemar-cli's terms; the anticipation pass (Fable allowed); questions Q8 to Q11 asked now, so the answers are in by CP4; risks R6, R9, R13 reread; the docs PR. |
| CP4 `v1.1.0` public | B8 is `done` | B6's seam report, B5's outputs, the owner's answers to Q8 to Q11, Architecture Decision Records 0011 to 0014, the Cloudflare pages ADR 0011 cites | C1 to C6 and C9 completed (their gates fixed, no longer provisional); the manager then creates Epic C's issue, sub-issues, and branch (runbook section 3); the anticipation pass (Fable allowed); the docs PR. |
| CP5 security go or no-go | C4 is `done` | C4's audit report and its fix cards' state | A recorded go (no open Critical or High finding) or a list of fix cards that must merge before C7; the owner confirms the go with `decide ... --by owner` before C9 is ready. |
| CP6 closeout | C9 is `done` | the board, the board log's Decisions, the final seam report (C7) | The board set `done`; proposals for what follows (the rest of MVP2 in `.context/plan.md`: member-API writes, Extensible Markup Language (XML), webhooks, rate-limit emulation, key rotation), each as a `propose` row, none dispatched; the last docs PR. |
