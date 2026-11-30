# Checkpoints

Scheduled lead reviews for the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
At each one, the manager calls the lead (Opus at `xhigh`) as runbook section 2 ("Reach the lead") says, with the row's inputs; the lead reads only what the row lists, completes the outline cards that are due, updates [`risks.md`](risks.md), writes a note of at most one page, and returns a commit that the manager merges into `docs/production-plan`.
The manager then opens one checkpoint pull request (PR) from `docs/production-plan` into `main` (runbook section 3) and merges it with a regular merge after a one-reviewer review, outside any release freeze.
At every checkpoint, CP-W included and whether or not a checkpoint PR opens, the manager pushes the board branch `production-board` to `origin` (runbook section 6), which keeps a backup and the copy that `AGENTS.md` points readers to.
The manager runs the anticipation pass (how will the owner, reviewers, and users react to the current state, and what will they ask next), a budget and capacity projection, and the batched owner questions; the parity question waits for a mismatch.

## 0. Frontier use at checkpoints

The anticipation pass at CP2 and CP4 may use one Fable consult each (plan section 0.6, trigger 3), spent from the Advisor consults budget, with the brief format of the skill's `references/escalation.md`.
Every other checkpoint uses the lead tier.

## Schedule

| Checkpoint | Trigger | The lead reads | Outputs |
|---|---|---|---|
| CP0 pack review | before the first tick | this pack | Done on 2026-11-28: an executability and a design reviewer; every finding dispositioned in the plan's Appendix A; `card` on every non-outline card and `check` on the board pass. The owner approved the plan (Q0) on 2026-11-28, and the manager's first tick started step P0 (the pack on `main`, PR #69). |
| CP-S sandbox failure | the first real sandbox run fails (A2.2's acceptance, or a Monday run) | the failing run's failing cases only (`gh run view RUN --repo nemarOrg/orcid-mock --log-failed`), `conformance/conformance.test.ts`, `conformance/shapes.ts`, the decision records those cases cite | A2.3 completed with one entry per failing case (what the sandbox answered, what the mock answered, which one changes and why); risk R5 updated. Done on 2026-11-30 for run 46390274230, whose only failure was T1: A2.3 completed (`card` passes), ADR 0019 assigned to it, A4.2 made to wait for it, and R5 read bad until the run after A2.3 merges. |
| CP-W weekly | each Monday after the 05:23 Coordinated Universal Time (UTC) sandbox run, first on 2026-11-30 | `MB status`, the Monday sandbox run's conclusion, Dependabot PRs opened in the past week (`gh pr list --repo nemarOrg/orcid-mock --author app/dependabot`), the open Dependabot alerts (`gh api "repos/nemarOrg/orcid-mock/dependabot/alerts?state=open" --jq length`, any grade), risks whose date falls in the coming week | The manager's five-line digest (what merged, the critical-path item and its date, idle capacity, budget used, decisions waiting); the lead decides whether new Dependabot PRs become a batched card (honoring the five-pin Bun rule); risk dates read on time. No checkpoint PR unless the lead changed a pack file. |
| CP1 rc.1 public | A3.2 is `done` | A3.2's report (the hand route used, and whether the trusted publishers were added on rc.1's day), the rc.1 Release run's summary, risks R1, R2 (closed by A1.7), R24, R3, R4, R10, and R23, and `https://docs.npmjs.com/trusted-publishers` again | A4.3's card re-checked against npm's current documentation (any change is a card edit); the lead's `decide` row "CP1 done", which unblocks A4.2; dates in plan section 5 adjusted; the checkpoint PR. |
| CP2 `v1.0.0` public | A5.4 is `done` | A5.2's seam report, A5.4's checks, Epic B's board rows, B5's CPU time per request (if B5 is done; else CP2's CPU item waits for it), Cloudflare's Workers pricing page that day, nemar-cli's `AGENTS.md`, its testing rules, and the files #17 names | A6 completed in nemar-cli's terms; the CPU-time revisit trigger of plan decision D7 read (median CPU time per request against 10 ms, projected monthly cost against the Workers Paid budget), with a `decide` row either way, and on a bad reading an owner question to re-plan the hosted mode on infrastructure of the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) (risk R20); the anticipation pass (Fable allowed); questions Q7 to Q10 asked now, so the answers are in by CP4; risks R13, R17, R18, R20 reread, and R22 read from the `v1.0.0` Release run's `next` move; the checkpoint PR. |
| CP4 Epic B on `main` | B6 is `done` (in parallel with the `1.1.0` release, B7 and B8) | B6's seam report, B5's outputs, the owner's answers to Q7 to Q10, Architecture Decision Records (ADRs) 0011 to 0014 and 0016 (the fixture limits that the hosted policy's own limits sit below), the Cloudflare pages ADR 0011 cites | C1 to C6 and C9 completed (their gates fixed, no longer provisional); C7 and C8 re-read against the completed cards, and `card` re-run on both; the manager then creates Epic C's issue, sub-issues, and branch from `main` (runbook section 3); the anticipation pass (Fable allowed); the checkpoint PR. |
| CP5 security go or no-go | C4 is `done` | C4's audit report and its fix cards' state | A recorded go (no open Critical or High finding) or fix cards whose ids the manager adds to C7's Depends; `card` re-run on C7 and C8; the owner confirms the go with `decide ... --by owner` before C9 becomes ready. |
| CP6 closeout | C9 is `done` | the board, the board log's Decisions, the final seam report (C7) | The board set `done`; the final board and log copied into the pack for the record; proposals for what follows (the rest of the second minimum viable product (MVP2) in `.context/plan.md`: member-API writes, Extensible Markup Language (XML), webhooks, rate-limit emulation, key rotation), each as a `propose` row, none dispatched; the last checkpoint PR. |

## Carried items

Notes the lead left for a named checkpoint; the lead reads each at that checkpoint and then deletes it here.

- **CP2, the manual pins.**
  Read at CP-W on 2026-11-30: three pins that `RELEASING.md` ("What stays manual") bumps by hand trail their upstream releases, and A1.6 leaves them out:
  uv 0.12.15 in every `setup-uv` step (0.13.9 of 2026-11-17 is past the cooldown, and a uv 0.13 rewrites `clients/python/uv.lock`'s `revision` line from 3 to 5),
  zizmor 1.30.1 in `ci.yml` and `.github/zizmor.yml` (1.33.1 of 2026-11-22, which may report new findings), and BuildKit v0.33.0 in `ci.yml` and `release.yml` (v0.35.1 of 2026-11-19).
  They stay through `1.0.0`, because each can change a lockfile or add findings on the release path, and none is part of the public surface.
  At CP2 the lead reads their current releases again (and binfmt's and Alpine's) and writes one card for them, off the release path, which merges after `v1.0.0` and before B7's release cut.
- **CP-W, 2027-01-04.**
  Three memories recorded on Bun 1.4.2 come due on 2027-01-02 (`bun-byte-bodies-get-octet-stream`, `coverage-ignores-child-processes`, `playwright-runner-and-ts-packages`, A1.2's patch note): the lead assigns their recheck on the pinned Bun to the next card that touches their surface, or to a batched card.
  The fourth, `miniflare5-dispatchfetch-under-bun` (due 2026-12-02), is B4's; B4 waits on A5.1, so it starts after that date, and the lead decided at CP-W on 2026-11-30 that the recheck stays B4's, because no card touches Wrangler or Miniflare before it.
- **CP4, for C1.**
  ADR 0016 (A1.4) says the hosted mode may set fixture limits lower than its own, recorded in ADR 0015, so ADR 0015 names them (A1.4's patch note); the hosted entry's body cap is at most path 3's 2 MiB (B4, plan decision D10), because A1.4 measured about 94 MB of memory to parse an 8 MiB users file and a Worker isolate has 128 MB.
  C1 is an outline, so this lands in its card when the lead completes it.
- **CP6, for the closeout proposals.**
  Biome 2.6 formats Markdown by default; A1.3 (PR #101) turned that off in `biome.json` (`"markdown": { "formatter": { "enabled": false } }`), because `biome ci` would otherwise fail on 51 Markdown files (a blank line before each list, padded tables, code blocks re-indented inside lists) across `README.md`, the helpers' READMEs, and this pack.
  The lead's decision of 2026-11-28 (sync-1): it stays off for the whole production track, because adopting it rewrites 51 files while two epic branches and this pack are open, and padded tables turn every later table edit into a whole-table diff and a merge conflict; it is a reversible tool setting, so no ADR records it now.
  At CP6 the lead weighs adopting it as a `propose` row: one PR when no epic or pack branch is open, `.memory/README.md` excluded (a verbatim template copy that `update-rules` compares), semantic line breaks checked to survive, and `MB check` and `MB card` rerun on the formatted pack; adopting or rejecting it for good is then an ADR.
