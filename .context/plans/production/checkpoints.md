# Checkpoints

Scheduled lead reviews for the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
At each one, the manager calls the lead (Opus at `xhigh`) as runbook section 2 ("Reach the lead") says, with the row's inputs; the lead reads only what the row lists, completes the outline cards that are due, updates [`risks.md`](risks.md), writes a note of at most one page, and returns a commit that the manager merges into `docs/production-plan`.
The manager then opens one checkpoint pull request (PR) from `docs/production-plan` into `main` (runbook section 3) and merges it with a regular merge after a one-reviewer review, outside any release freeze; it pushes the board branch `production-board` as a backup.
The manager runs the anticipation pass (how will the owner, reviewers, and users react to the current state, and what will they ask next), a budget and capacity projection, and the batched owner questions; the parity question waits for a mismatch.

## 0. Frontier use at checkpoints

The anticipation pass at CP2 and CP4 may use one Fable consult each (plan section 0.6, trigger 3), spent from the Advisor consults budget, with the brief format of the skill's `references/escalation.md`.
Every other checkpoint uses the lead tier.

## Schedule

| Checkpoint | Trigger | The lead reads | Outputs |
|---|---|---|---|
| CP0 pack review | before the first tick | this pack | Done on 2026-11-28: an executability and a design reviewer; every finding dispositioned in the plan's Appendix A; `card` on every non-outline card and `check` on the board pass. What remains is the owner's answer to Q0 and step P0 (the pack on `main`), both handled by the manager's first tick. |
| CP-S sandbox failure | the first real sandbox run fails (A2.2's acceptance, or a Monday run) | the failing run's failing cases only (`gh run view RUN --repo nemarOrg/orcid-mock --log-failed`), `conformance/conformance.test.ts`, `conformance/shapes.ts`, the decision records those cases cite | A2.3 completed with one entry per failing case (what the sandbox answered, what the mock answered, which one changes and why); risk R5 updated. |
| CP-W weekly | each Monday after the 05:23 UTC sandbox run, first on 2026-11-30 | `MB status`, the Monday sandbox run's conclusion, Dependabot PRs opened in the past week (`gh pr list --repo nemarOrg/orcid-mock --author app/dependabot`), risks whose date falls in the coming week | The manager's five-line digest (what merged, the critical-path item and its date, idle capacity, budget used, decisions waiting); the lead decides whether new Dependabot PRs become a batched card (honoring the five-pin Bun rule); risk dates read on time. No checkpoint PR unless the lead changed a pack file. |
| CP1 rc.1 public | A3.2 is `done` | A3.2's report (which Q2 path the owner used), the rc.1 Release run's summary, risks R1, R3, R4, R10, and `https://docs.npmjs.com/trusted-publishers` again | A4.3's card re-checked against npm's current documentation (any change is a card edit); the lead's `decide` row "CP1 done", which unblocks A4.2; dates in plan section 5 adjusted; the checkpoint PR. |
| CP2 `v1.0.0` public | A5.4 is `done` | A5.2's seam report, A5.4's checks, Epic B's board rows, nemar-cli's `AGENTS.md`, its testing rules, and the files #17 names | A6 completed in nemar-cli's terms; the anticipation pass (Fable allowed); questions Q7 to Q10 asked now, so the answers are in by CP4; risks R13, R17, R18 reread; the checkpoint PR. |
| CP4 Epic B on `main` | B6 is `done` (in parallel with the `1.1.0` release, B7 and B8) | B6's seam report, B5's outputs, the owner's answers to Q7 to Q10, Architecture Decision Records 0011 to 0014, the Cloudflare pages ADR 0011 cites | C1 to C6 and C9 completed (their gates fixed, no longer provisional); C7 and C8 re-read against the completed cards, and `card` re-run on both; the manager then creates Epic C's issue, sub-issues, and branch from `main` (runbook section 3); the anticipation pass (Fable allowed); the checkpoint PR. |
| CP5 security go or no-go | C4 is `done` | C4's audit report and its fix cards' state | A recorded go (no open Critical or High finding) or fix cards whose ids the manager adds to C7's Depends; `card` re-run on C7 and C8; the owner confirms the go with `decide ... --by owner` before C9 becomes ready. |
| CP6 closeout | C9 is `done` | the board, the board log's Decisions, the final seam report (C7) | The board set `done`; the final board and log copied into the pack for the record; proposals for what follows (the rest of MVP2 in `.context/plan.md`: member-API writes, Extensible Markup Language (XML), webhooks, rate-limit emulation, key rotation), each as a `propose` row, none dispatched; the last checkpoint PR. |
