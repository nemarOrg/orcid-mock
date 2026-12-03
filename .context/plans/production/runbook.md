# Runbook: the manager's tick for the production track

For the manager of the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)), run with the `project:manager-loop` skill.
Terms used throughout: pull request (PR), continuous integration (CI), Architecture Decision Record (ADR), OpenID Connect (OIDC), Python Package Index (PyPI).
Follow it literally; when it does not cover what you see, record that on the board, ask the owner, and stop that thread of work.

Names used below:

| Name | Value |
|---|---|
| `PACKROOT` | `/Users/yahya/Documents/git/nemar/orcid-mock-plan` (branch `docs/production-plan`; only you commit here) |
| `PACK` | `PACKROOT/.context/plans/production` |
| `BOARDROOT` | `/Users/yahya/Documents/git/nemar/orcid-mock-board` (orphan branch `production-board`; only you commit here) |
| `BOARD` | `BOARDROOT/board.md` (its log is `BOARDROOT/board-log.md`) |
| `LEADROOT` | `/Users/yahya/Documents/git/nemar/orcid-mock-lead` (the lead's worktree, created per lead call) |
| `WT` | `/Users/yahya/Documents/git/nemar/orcid-mock-worktrees` (one worktree per step) |
| `MB` | `/opt/homebrew/bin/python3 /Users/yahya/.claude/plugins/cache/research-skills/project/0.15.1/skills/manager-loop/scripts/manager_board.py` |
| repository | `nemarOrg/orcid-mock` |

Use that interpreter for `MB`: the first `python3` on `PATH` is the system's 3.9, and the helper needs 3.10 or later (it fails with `zip() takes no keyword arguments`).
Run every `git` command with `git -C` on one of the paths above; never in `/Users/yahya/Documents/git/nemar/orcid-mock`, the owner's checkout.

## 1. What to read

- Every tick: `MB status BOARD`, and only the events it points to.
- The first tick of a session, once: this runbook, [`queue.md`](queue.md), [`checkpoints.md`](checkpoints.md), [`risks.md`](risks.md), and section 0 of the plan.
- Never: the whole log, whole CI logs (read the failing step), or evidence larger than you need.

## 2. Tools (Claude Code)

| Need | Tool |
|---|---|
| Dispatch a worker | Agent tool, `run_in_background: true`, `subagent_type: general-purpose`, the card's tier mapped through Parity: worker-light `model: haiku, effort: max`; worker `model: opus, effort: medium`; worker-hard `model: opus, effort: xhigh`; lead `model: opus, effort: xhigh`; reviewer `model: opus, effort: medium`. The owner's global instructions set these efforts, which is why they are passed explicitly. The prompt is `PACK/cards/README.md`, then `PACK/cards/ID.md` verbatim, then the live facts (section 4). |
| A fix round to a live worker | SendMessage to the same agent; otherwise a fresh agent with the continuation line, the PR number, and the decided findings |
| A review | the `project:pr-review-toolkit` skill; its reviewers run at reviewer tier, spend Agents today, and take no slot; lenses as the diff calls for (P0 and checkpoint PRs: `code` and `comments`, one reviewer); lens `seam` for A5.2, B6, C7 |
| Reach the lead | "Reach the lead" below |
| An advisor | Agent tool, read-only brief from the skill's `references/escalation.md`; lead tier, or `model: fable` only on a frontier trigger of plan section 0.6; `MB spend BOARD "Advisor consults"` and `MB spend BOARD "Agents today"` first |
| Ask the owner | `MB ask` first, then AskUserQuestion (at most four questions a call, two to four options each, one recommended) if the owner is in the session, else plain text |
| Reach the owner away from the terminal | PushNotification, at most one per event class per day |
| Wake | ScheduleWakeup: 1800 seconds while a worker runs, 3600 while everything waits on people; `stop: true` when the board is `done` or `paused` |
| Wait for CI | `gh pr checks N --repo nemarOrg/orcid-mock --watch --fail-fast` in the background, checked at 30 minutes; never an unbounded poll |

### Reach the lead

The lead decides design, writes and corrects cards, completes outline cards, and owns contested verdicts; you never do.
Call it whenever this runbook or a checkpoint says "the lead":

1. `MB spend BOARD "Agents today"`.
2. Create its worktree on a fresh branch off the pack (`EVENT` is a short slug such as `cp1`, `a5-2-fix`, `cps`):
   ```bash
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree add /Users/yahya/Documents/git/nemar/orcid-mock-lead -b docs/production-plan-lead-EVENT docs/production-plan
   ```
3. Agent tool, `model: opus, effort: xhigh`, with this brief (under 600 words):
   ```text
   You are the lead of the orcid-mock production track.
   Event: <what happened, with step ids, PR numbers, and run ids>.
   Read: <evidence paths and commands>, /Users/yahya/Documents/git/nemar/orcid-mock-lead/.context/plans/production/plan.md (section 3), and the cards named here: <paths>.
   Decide: <the exact question>.
   Work only in /Users/yahya/Documents/git/nemar/orcid-mock-lead, on branch docs/production-plan-lead-EVENT; edit only files under .context/plans/production/ (cards, risks, checkpoints, queue, plan); never the board, never product code; commit atomically with no AI attribution.
   Every card you complete or write must pass: /opt/homebrew/bin/python3 /Users/yahya/.claude/plugins/cache/research-skills/project/0.15.1/skills/manager-loop/scripts/manager_board.py card <card paths>.
   Reply with: the commit hash, one line per decision, the card paths you changed or added (with each new step's id, tier, Depends, and timebox), and any owner question with options and a recommendation.
   ```
4. Merge its branch and clean up:
   ```bash
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan merge --no-ff docs/production-plan-lead-EVENT -m "docs: merge lead decision EVENT"
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree remove /Users/yahya/Documents/git/nemar/orcid-mock-lead
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan branch -d docs/production-plan-lead-EVENT
   ```
5. `MB decide "lead EVENT: <one line per decision> (commit <hash>)" --by lead`; run `MB card` on every card it named; add each new step it named with `MB set BOARD Steps ID --new ...`, and add a fix card's id to the Depends of the step it unblocks.
6. One lead call at a time; a second event waits for the first merge.

## 3. Bookkeeping the manager does itself

Internal repository bookkeeping, not product code and not outward.
Issue and PR bodies keep each paragraph on one line; use only existing labels (`enhancement`, `dependencies`, `documentation`).

- **Issues.** Epic A's once P0 is merged, Epic B's when B1 first becomes ready, Epic C's at CP4; one sub-issue per step of that epic or track, owner steps included; #17 is A6's sub-issue.

  | Epic | Title | Epic branch | Epic worktree |
  |---|---|---|---|
  | A | `Epic: 1.0.0 release and adoption` | none (Track A uses `main`) | none |
  | B | `Epic: self-hosted Worker (path 3), 1.1.0` | `feature/issue-EPIC-epic-worker` | `WT/epic-worker` |
  | C | `Epic: hosted service (path 4), 1.2.0` | `feature/issue-EPIC-epic-hosted` | `WT/epic-hosted` |

  ```bash
  EPIC=$(gh issue create --repo nemarOrg/orcid-mock --title "TITLE" --label enhancement --body "Production plan, .context/plans/production/plan.md, section 4." | grep -o '[0-9]*$')
  N=$(gh issue create --repo nemarOrg/orcid-mock --title "ID: STEP TITLE" --label enhancement --body "Part of #$EPIC. Card: .context/plans/production/cards/ID.md" | grep -o '[0-9]*$')
  gh sub-issue add "$EPIC" --sub-issue-number "$N" --repo nemarOrg/orcid-mock
  ```
  Record each issue number in the step's Next cell until the PR exists (for example `issue #40`).
- **Epic branches** (once per epic, from `main` as it is: Epic B at B1, Epic C at CP4, after B6 merged):
  ```bash
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan fetch origin
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree add /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG -b feature/issue-EPIC-epic-SLUG origin/main
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG push -u origin feature/issue-EPIC-epic-SLUG
  ```
  `SLUG` is `worker` (Epic B) or `hosted` (Epic C).
- **Step worktrees.** Take the card's `Branch:` and `Worktree:` fields verbatim, with `N` (the step's issue) and `EPIC` substituted; the base is the card's `Base:` (`main`, or the epic branch):
  ```bash
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree list | grep -q "WORKTREE" && echo EXISTS
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree add WORKTREE -b BRANCH origin/BASE
  ```
  An existing worktree means the step was started (section 5, step 5).
  After the step merges: `git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree remove WORKTREE` and `git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan branch -D BRANCH` (a squash merge leaves the branch unmerged in git's eyes).
- **Epic sync.** After every merge into `main` while an epic branch exists, and before opening an epic's final PR:
  ```bash
  E=/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG
  git -C "$E" fetch origin && git -C "$E" merge --ff-only origin/feature/issue-EPIC-epic-SLUG
  git -C "$E" merge --no-ff origin/main -m "chore: merge main into the epic branch"
  (cd "$E" && bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run test) && git -C "$E" push
  ```
  The `--ff-only` line takes in the phase PRs merged on GitHub since the last sync; if it fails, the local epic branch holds a commit that `origin` lacks: stop and call the lead.
  On a merge conflict whose conflicted paths are all under `.context/decisions/` (the ADR index, or an ADR's status line), run `E="$E" zsh /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-adr-index.sh`.
  If it prints `ADR-OK`, run `git -C "$E" add -u .context/decisions && git -C "$E" commit --no-edit`, then the gates and push line above, and log the lines it prints.
  The lead decided that these cases need no sync card: index entries on 2026-11-28 (sync-1), and amendment notes on 2026-11-29 (sync-2), when A4.1 on `main` and B1 on the epic branch both amended ADR 0005.
  The script checks each side against the merge base and refuses everything except three shapes: main adding whole index entries for ADR numbers the epic branch lacks; main adding ADR numbers to an index entry's "(amended by ...)" ending, where the epic branch changed that entry only by adding to the same ending; and both sides appending "amended by" notes for different ADRs to one ADR's status line, where the rest of that ADR merges without a conflict.
  It writes each merged ending and status line in ADR order (for example "(amended by ADR 0008, ADR 0010, and ADR 0011)"), and it writes nothing when it prints `STOP`.
  On a merge conflict in any path outside `.context/decisions/`, first run `E="$E" zsh /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-scope-rename.sh`.
  It resolves only paths that `main` changed by the npm renames and nothing else (A1.5's scope `@nemar-org`, then A1.7's unscoped names, applied in order; each path becomes the epic branch's version with the same renames), stages them, and refuses the merge if any other tracked path outside `.context/decisions/` and the pack still names `@nemarorg` or `@nemar-org`.
  If it prints `SCOPE-OK` and names paths still conflicted, run `merge-adr-index.sh` as above; if it prints `SCOPE-OK` and none, commit with `git -C "$E" commit --no-edit`; then the gates and push line above, and log the lines it prints.
  The lead decided on 2026-11-29 (scope) that this needs no sync card: a trial of A1.5's change merged into the epic branch at `f44b82b` on a scratch clone conflicted only in `clients/node/README.md` (three rows of the import table, two of which B2.2 changed) and in the ADR index and the status lines of ADRs 0005 and 0008, and the two scripts resolved all of it.
  On 2026-11-30 (unscoped) the lead extended both scripts to A1.7 (`merge-adr-index.sh` now also takes main marking an index entry "(superseded by ADR NNNN)" for an entry it adds, where the epic branch left the marked entry alone) and tested them the same way: A1.7's change merged into the epic branch at `e7db472` conflicted only in `clients/node/README.md`, the ADR index, and the status lines of ADRs 0005 and 0008, both scripts printed their OK line, and the epic's gates passed (1032 tests); the PR #114 reviewer repeated the merge on the epic's `03cdd1a` (merge base `d13a969`): the same conflicts, both OK lines, and the same four grep lines; the gates were not rerun.
  The epic sync that first takes in A1.7, and every later one until B6, clean or resolved, also runs `git -C "$E" grep -c -e '@nemarorg' -e 'nemarorg-orcid-mock' -e '@nemar-org' -e 'nemar-org-orcid-mock' HEAD -- . ':!.context/plans/production/' ':!.context/decisions/0017-npm-scope.md' ':!.context/decisions/0018-unscoped-npm-names.md'` before pushing, which must print only the four lines of A1.7's acceptance (ADRs 0005, 0008, and 0010 with `:2`, the ADR index with `:1`); any other line is a lead call, and the merge is not pushed.
  If `merge-scope-rename.sh` prints `STOP` (it writes nothing), run `E="$E" zsh /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-main-deletions.sh`.
  It resolves only hunks where `main` deleted lines that the epic branch kept unchanged at the start or end of lines of its own (the result is the epic branch's own lines without them), keeps every change that merged cleanly, stages what it resolves, and leaves `.context/decisions/` to `merge-adr-index.sh`; then continue as after `SCOPE-OK`.
  The lead added it on 2026-11-30 (ruling lead-rel-1), when the sync that takes in `v1.0.0` (`28fc04f`) conflicted in README.md, where #128 deleted the prerelease paragraph right above the epic's "Upgrading to 1.1.0" section, and in the ADR index (ADR 0021 against ADRs 0011 to 0014); on a scratch clone of the epic branch at `dbf01ac`, `merge-scope-rename.sh` printed `STOP`, `merge-main-deletions.sh` printed `DELETIONS-OK` (one hunk, three lines), and `merge-adr-index.sh` printed `ADR-OK`, which left no conflict.
  On any other conflict, or a `STOP` line: `git -C "$E" merge --abort`, set the in-flight epic step's Next to `epic sync conflict`, and call the lead for a sync card.
  On red gates after the merge, clean or resolved by the script: `git -C "$E" reset --hard origin/feature/issue-EPIC-epic-SLUG` (it drops only your unpushed merge), treat it as a red gate on the epic branch, and call the advisor; never push a red merge.
- **Epic final PR** (B6, C7), after the epic sync and before dispatching the seam reviewer:
  ```bash
  gh pr create --repo nemarOrg/orcid-mock --base main --head feature/issue-EPIC-epic-SLUG \
    --title "Epic B: self-hosted Worker (path 3)" \
    --body "Closes #EPIC. Closes #N1. Closes #N2. Phases merged into the epic branch: #P1, #P2. Seam review: pending."
  ```
  List a `Closes #` for every phase sub-issue: a `Closes` line in a PR merged into a non-default branch closes nothing, so this PR closes them all. For Epic C the title is `Epic C: hosted service (path 4)`.
- **The pack PR and checkpoint PRs** from `docs/production-plan` (P0 at the first tick, then one per checkpoint):
  `git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan merge --no-ff origin/main -m "chore: merge main into the pack branch"`, `git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan push -u origin docs/production-plan`, then `gh pr create --repo nemarOrg/orcid-mock --base main --head docs/production-plan --title "docs: production plan pack" --body "..."` (later titles: `docs: production plan at CPn`).
  Never `[skip ci]`; required checks run as on any PR.
- **Read-only workflow dispatches.** You may dispatch `conformance.yml` (`job=sandbox` or `job=services-smoke`) and `release.yml` with `dry-run=true`; they publish nothing.
- **Superseded Dependabot PRs.** Close with a comment naming the superseding PR (section 8, "After A1.3 merges").

## 4. Live facts added at dispatch

Copied from the world at dispatch time, never from an earlier prompt:

```text
Live facts (manager, <time>):
- Step issue: #N; epic issue: #EPIC (or "none: Track A has no epic branch"); base branch: <main or the epic branch>
- Worktree: <absolute path>, created from <base> at <sha>
- Branch: <branch name>
- Open PRs that touch this card's files: <list or none>
- Board decisions since the card was written that bear on it: <ids or none>
- Owner answers that bear on it: <question ids and answers, or none>
```

## 5. First tick of a session

1. **Board in place.** If `BOARD` does not exist (the first tick ever), move the board out of the pack:
   ```bash
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan worktree add --orphan -b production-board /Users/yahya/Documents/git/nemar/orcid-mock-board
   cp /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/board.md /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/board-log.md /Users/yahya/Documents/git/nemar/orcid-mock-board/
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-board add board.md board-log.md
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-board commit -m "docs: board, moved from the plan pack"
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan rm .context/plans/production/board.md .context/plans/production/board-log.md
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan commit -m "docs: move the board to production-board"
   git -C /Users/yahya/Documents/git/nemar/orcid-mock-board push -u origin production-board
   ```
   If `BOARD` exists but `git -C /Users/yahya/Documents/git/nemar/orcid-mock-board ls-remote --heads origin production-board` prints nothing, run only that last `push` line: `AGENTS.md` points readers to this branch, so it must exist on `origin` (decision D14).
   Then `MB check BOARD`; it must print `board OK`.
2. **Approval.** If the board log's Decisions have no row by the owner approving the plan (question Q0 closed with "approve"), ask the now batch (Q0 to Q5, plan section 6) in at most two AskUserQuestion calls, record answers with `MB answer` and `MB decide --by owner`, and stop this tick if Q0 is not "approve". Nothing is dispatched before it.
3. `date`, then `MB tick BOARD --manager mba-claude-opus --state running --next 30m`.
   If the tick is refused because another manager holds the lease, schedule one wake at the expiry it prints and do nothing else.
4. **The pack on `main`.** The pack PR is #69 (opened 2026-11-28). After step 1's commit, push `docs/production-plan` (`git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan push origin docs/production-plan`, never a force push) so the PR no longer carries the board, and only then dispatch P0's reviewer like any step. If #69 was merged before that push, the board files reached `main`; the first checkpoint PR then removes them, and nothing else changes.
5. **Reconcile:** for each step in `active` or `review`, read its PR (`gh pr view N --repo nemarOrg/orcid-mock --json state,headRefOid,baseRefName,mergedAt`) and its worktree (`git -C WORKTREE status`, `git -C WORKTREE log --oneline -10`).
   The PR and the worktree are right; correct the board and log the correction.
   A step with no live worker is dispatched again with these two lines first:
   ```text
   This card was started earlier.
   Continue from the worktree: run `git status` and `git log --oneline -10` first.
   ```
6. Once P0 is merged, create the Epic A issues (section 3) if they do not exist.

## 6. The tick

Exactly the skill's tick ("The tick", steps 1 to 9), with these project rules:

- **Order of handling:** owner answers, worker reports, reviews, failed checks or gates, merge conflicts, timeboxes and silent workers, dates and questions due, a checkpoint due.
- **Filling slots:** take the dispatch plan from `MB status BOARD`; for each placed step run `MB card PACK/cards/ID.md` (it must pass), `MB spend BOARD "Agents today"`, create the issue and worktree if missing, dispatch, then `MB set BOARD Steps ID State=active Slot=SLOT` and `MB set BOARD Agents NAME Role=implementer Slot=SLOT Model=MODEL Step=ID Started=TIME State=running --new`.
  Review panels and lead calls take no slot; they spend Agents today.
- **Owner steps:** a step whose Needs include `owner` is never dispatched.
  When `status` lists it as ready but unplaced ("no slot takes this tier and these needs"), set it `owner` with Next naming the card, send one notification with the card path and its first command, and wait.
  Its timebox only re-notifies the owner, at most once a day; it never goes to the advisor.
  When the owner reports, run the card's Acceptance commands yourself where they are read-only, and set the step `done` only if each prints what it says.
- **Outline steps:** never dispatched; `card` refuses them.
  A2.3 is completed by the lead when the first real sandbox run fails (CP-S; completed on 2026-11-30); A6 at CP2; C1 to C6 and C9 at CP4.
  When A2.2 is `done` and A2.3 is still `outline`, set A2.3 `dropped` and log it; the plan authorizes exactly that change (moot: A2.3 was completed at CP-S).
- **Gates on answers:** these steps go to `todo` only when the named condition holds; any other answer goes to the lead, who corrects the card first.
  On 2026-11-28 the owner answered Q0 to Q5 (board log, Decisions), which met the gates of A3.1, A4.1, A5.1, and B1; they start `todo`, and only A4.2's CP1 gate remains (met 2026-11-30).

  | Step | Unblocked when |
  |---|---|
  | A3.1 | Q1 and Q2 are closed (met: Q1 "the account behind nemar-cli", Q2 "OIDC"; A3.2's card is the minimal hand creation, path H, after A2.1's answer of 2026-11-29) |
  | A4.1 | Q3 is closed "yes" (met) |
  | A4.2 | the board log has the lead's decision row for CP1 |
  | A2.4 | Q13 is answered (the line its command prints becomes the live fact `ORCID_VALUE`), or 2026-12-01 has passed with no answer (then `ORCID_VALUE` is `unknown`, and A2.4 starts with its observe round) |
  | C1 | Q15 is closed "Workers Paid" (asked at CP4 on 2026-12-01; any other answer goes to the lead, who re-plans path 4, ADR 0015 and risk R17) |
  | C15 | QI1b, QI1c, QI2b, QI3b, and QI8 are closed (all answered on 2026-12-02; QI1b's literal address accepted in lead-inf-3); QI6's retention and QI7's counts gate C6, step 3, not C15 |
  | C6, step 3 | QI9 and QI10 are answered and done (ruling lead-inf-4): met on 2026-12-02, the Admin identity kept as a residual and the tokens at one year (the lead's ruling lead-inf-5 of 2026-12-02); and the owner's decision of 2026-12-02 of one deploy project, which superseded QI11's two (ruling lead-inf-8), and of one identity (ruling lead-inf-9): met |
  | C16 | QI11 is answered "two deploy projects" (ruling lead-inf-7): met, and C16 merged (#170); C17 replaces its layout with the owner's one deploy project (ruling lead-inf-8) |
  | C18 | Q16 is answered (met: "Both", 2026-12-02, with OQ1 to OQ3 after advisor consult 5; ruling lead-ad-2) |
  | C19, steps 3 to 5 | C7 has merged (met; done 2026-12-03; steps 1 and 2 dropped by QM1) |
  | A5.1 | Q5 is closed with the recommended option (met: "minor for fixes") |
  | B1 | Q4 is closed "Cloudflare, start now" (met; its CPU-time revisit trigger is read at CP2) |

  Q6 (sandbox fallback) is asked on 2026-12-08 only if the sandbox client is still not registered (A2.2's first Acceptance command does not print both secret names; a registered client whose run fails is CP-S, not Q6); an answer other than the recommended goes to the lead, who edits A2.2's acceptance before A2.2 can be `done`.
  Q7 to Q10 are asked at CP2 and settled into Epic C's cards at CP4.
  Only Q0 to Q5 are on the board from the start; record Q6 to Q10 with `MB ask` when you ask them, with the question, options, and needed-by date of plan section 6, `--default none`.
  Record Q15 with `MB ask` at CP4 (2026-12-01), with its question, options, and needed-by of plan section 6, `--default none`; its answer is a plan, never an account's name or id.
  Q13 has been on the board since 2026-11-30, needed by 2026-12-01; when it is answered, close it with the printed line, and send an answer other than `the client id` or `iD: 0009-0007-4764-972X` to the lead before A2.4 is dispatched.
  Q13 was answered on 2026-11-30 with `another string (not printed)`, and the lead's ruling lead-a24-2 sends A2.4 to its observe round only (`ORCID_VALUE` is that answer); after that round merges, send the lead the `T1 orcid:` line of the sandbox run, and dispatch the fix round only after the lead has added its branch to the card.
- **Merging:** only within plan section 0.4 (the owner's rule of 2026-11-28), after the skill's merge gate; Track A, release-cut, and phase PRs with `gh pr merge N --repo nemarOrg/orcid-mock --squash --delete-branch`; checkpoint PRs and an epic's final PR with `gh pr merge N --repo nemarOrg/orcid-mock --merge`.
  Release freeze: while A3.2, A4.3, A5.4, B8, or C9 is `owner`, merge nothing into `main` (phase PRs into an epic branch may still merge).
- **Write and wake:** `MB log` one line per event; commit the board in `BOARDROOT` (`git -C /Users/yahya/Documents/git/nemar/orcid-mock-board commit -am "docs: board, WHAT"`); push `production-board` at every checkpoint, CP-W included, after its first push in section 5, step 1 (`git -C /Users/yahya/Documents/git/nemar/orcid-mock-board push -u origin production-board`; no workflow runs on it; never a force push); then `MB tick BOARD --next 30m` (or `60m`) and ScheduleWakeup.

## 7. Event handlers

| Event | Action |
|---|---|
| A worker report arrives | Verify by observation (the skill's five checks, in order: head and base, diff inside Scope with `gh pr diff N --name-only`, the card's Acceptance run by you on the final head where it runs locally, a revert check or failing-first test per fix, deviations triaged); send back on any failure, inside the round. Then start the review while CI runs; `MB set BOARD Steps ID State=review PR=N`. |
| A review returns | Every finding gets fix, reject (one-sentence reason in the PR), or issue (code the PR did not touch); at most two rounds per `review-convergence.md`; one reviewer for docs-only PRs and PRs under 50 changed lines, a panel of up to three otherwise. When it converges, `MB set BOARD Steps ID Review="r1 LENSES N fixed; r2 clean"`. |
| A seam review returns (A5.2, B6, C7) | Call the lead with the report: it reproduces every Critical finding and every `unmet` row and owns the verdict. All goals `met`: `MB set BOARD Steps ID Review="seam r1 met"`, then `done` (A5.2), or for B6 and C7 the merge gate and the merge below. Any `partial` or `unmet`: `MB set BOARD Steps ID State=blocked Next="lead fix card"`; the lead's fix cards become new steps this step depends on; after they merge, dispatch one delta seam review (`seam-review.md`, mode `delta`), at most once. |
| The merge gate passes | Merge if plan section 0.4 lets you; then `MB set BOARD Steps ID State=done`, close the agent, remove the worktree, and run the epic sync if an epic branch exists. A release cut (A3.1, A4.2, A5.3, B7, C8) is merged the same way, outside a release freeze, and set `done` with Next "merged as SHA; the owner tags in STEP"; the owner step that follows (A3.2, A4.3, A5.4, B8, C9) is set `owner` as soon as it is ready (section 6, "Owner steps"), in the same tick and before any other merge, which starts its freeze, and its notification says that its merge step is already done. An epic final PR (B6, C7) is merged with a regular merge once its seam review found every goal `met` and the merge gate passed; it ends that epic's sync. |
| A check fails because of the diff | Two fix attempts by the worker; then the advisor with the failing log. |
| A check fails without the diff (fails on the base, infrastructure, flaky) | `gh run rerun RUN --repo nemarOrg/orcid-mock --failed` once; then file an issue with the log and continue other steps. |
| A merge conflict | The branch's worker merges the base into the branch and reruns its gates; never a rebase, never a force-push. |
| A silent worker | Implementer 45 minutes without commits or messages, reviewer 20 minutes: nudge once, then redispatch with an inventory of its files and commits. |
| A step past its timebox | Note it in Next; past twice its timebox: the advisor (claude steps only; an owner step only re-notifies, once a day). |
| A Critical or High finding that touches authorization, or a failing authorization test (A1.1, B2.1, B4, C2, C4) | The advisor at lead tier before any fix, with the finding and the diff. |
| A PR changes an assertion under `conformance/` or loosens any test | The lead decides before merge; never on your authority (the project's fidelity rule). |
| A red gate on `main` or an epic branch | Stop merging into it; the advisor at lead tier. |
| An owner answer | Act on it, `MB decide "TEXT" --by owner`, set the question `closed`; if it contradicts a card, call the lead to correct the card before dispatch. |
| A merge or permission the host refuses | Do not retry or route around it; set the step `owner` and ask a question naming the exact command. |
| A new Dependabot alert graded high or critical | `MB propose` a security card the same tick, with the alert number; the lead writes it. |
| A new Dependabot PR | Leave it open; list it at the next weekly checkpoint. Never merge a lone `@types/bun`, `oven/bun`, or `packageManager` bump (the five-pin rule). |
| The scheduled sandbox run fails (Mondays) | Treat as a red gate on `main`: the advisor, and CP-S if A2.3 is still outline. |
| A checkpoint is due | [`checkpoints.md`](checkpoints.md); call the lead with the row's inputs; you run the anticipation pass, the batched questions, and the checkpoint PR. |

## 8. Step-specific checks

**Run lookup** (every gate that waits on a workflow run):
```bash
# A dispatched run: take its id from the URL that `gh workflow run` prints.
URL=$(gh workflow run WORKFLOW --repo nemarOrg/orcid-mock --ref REF -f KEY=VALUE 2>&1 | grep -oE 'https://github.com/[^ ]+/actions/runs/[0-9]+')
RUN=${URL##*/}
# If it printed none, pin the lookup to the commit and the event:
[ -n "$RUN" ] || RUN=$(gh run list --repo nemarOrg/orcid-mock --workflow WORKFLOW --event workflow_dispatch --commit SHA --limit 1 --json databaseId --jq '.[0].databaseId')
# A tag's Release run instead:
#   RUN=$(gh run list --repo nemarOrg/orcid-mock --workflow release.yml --branch vV --event push --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$RUN" --repo nemarOrg/orcid-mock --exit-status
```
`SHA` is the commit the dispatch ran on (`git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan rev-parse origin/REF` after a fetch); `gh run watch --exit-status` exits non-zero on a failed run.

**After A1.1 merges.** Within an hour, `gh api "repos/nemarOrg/orcid-mock/dependabot/alerts?state=open" --jq length` must print `0`; if not, call the lead (an alert the bump did not clear).

**After A1.5 merges.** Run the last Acceptance command of card A1.5 on `origin/main` (it must print only the three lines of ADRs 0005, 0008, and 0010), then the epic sync of section 3, which takes the rename in with `merge-scope-rename.sh` and `merge-adr-index.sh`; A3.2 becomes ready once A2.1 is `done` too.

**After A1.7 merges.** Run the last Acceptance command of card A1.7 on `origin/main` (it must print only its four lines), then the epic sync of section 3 with the same two scripts; A3.2 is then ready, and setting it `owner` starts rc.1's release freeze again.

**After A1.3 merges.** For each of the 19 Dependabot PRs open on 2026-11-28:
```bash
for n in 32 33 35 39 43 44 45 46 50 51 52 53 55 56 58 61 66 67 68; do
  printf '%s %s\n' "$n" "$(gh pr view "$n" --repo nemarOrg/orcid-mock --json state --jq .state)"
done
```
Close each still `OPEN` whose dependency `main` now has at or above the proposed version with `gh pr close N --repo nemarOrg/orcid-mock --comment "Superseded by #M (production plan A1), which moved this dependency to VERSION."`; call the lead about any other.

**Registry checks** (after each owner tag step; `V` is the version, `PYV` its Python spelling such as `1.0.0rc1`):
```bash
curl -s https://registry.npmjs.org/orcid-mock | jq -r '."dist-tags"'
curl -s https://registry.npmjs.org/orcid-mock-testing | jq -r '."dist-tags"'
curl -s "https://pypi.org/pypi/orcid-mock-testing/$PYV/json" | jq -r .info.version
TOKEN=$(curl -s "https://ghcr.io/token?scope=repository:nemarorg/orcid-mock:pull" | jq -r .token)
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json' "https://ghcr.io/v2/nemarorg/orcid-mock/manifests/$V"
```
Then the services smoke run through "Run lookup", with `WORKFLOW=conformance.yml`, `REF=main`, `-f job=services-smoke -f image=ghcr.io/nemarorg/orcid-mock:$V`.
Expected: npm's `next` (a prerelease) or both `latest` and `next` (a stable release) equal `V` on both packages, PyPI prints `PYV`, the manifest request prints `200` without credentials, and the smoke run's watch exits 0.

**After A2.2's owner report, and again after A2.3 merges and after each A2.4 round merges.** Dispatch the sandbox run through "Run lookup" (`WORKFLOW=conformance.yml`, `REF=main`, `-f job=sandbox`), then apply A2.2's Acceptance (after A2.4's observe round, its Acceptance instead: the `T1 orcid:` line becomes the live fact `ORCID_VALUE`); red means CP-S.

## 9. Never

The skill's "Never" list, and for this project:

- Push or move a tag, create or edit a GitHub Release, approve an environment deployment, or rerun a release job that waits on an environment.
  One exception, standing since the owner's direction of 2026-11-30 ("please push the tag, this is your purview"), on which you pushed `v1.0.0-rc.1` at `a2cbcd5`, and which overrides the skill's "Never" item on outward actions for this case only:
  when the owner, in the session, asks you to type the tag step of A4.3 (step 3) or A5.4 (step 2), or of a later release card that names this exception, you type that step exactly as written.
  It was to lapse once you worked through a write-role machine account (C19, step 1); the owner's decision QM1 of 2026-12-03 dropped that account, so it stands.
  After the step's own `pull --ff-only` and before its `git tag`, both checks run in `/Users/yahya/Documents/git/nemar/orcid-mock`: `git -C /Users/yahya/Documents/git/nemar/orcid-mock ls-remote --tags origin refs/tags/vV` prints nothing, and `jq -r .version /Users/yahya/Documents/git/nemar/orcid-mock/package.json` prints `V`, as the card writes it; if either does not, stop and tell the owner.
  You never move, delete, or push again a tag that exists.
  Since the owner's decision of 2026-11-30 (plan decision D19), the `release` environment has no required reviewer, so a pushed `v*.*.*` tag publishes at once: the owner's ask in the session is that release's only approval; an environment approval that remains (the hosted deploy's, Epic C) stays the owner's.
  A second exception, standing since the owner's decision of 2026-11-30 (board log, Decisions), for A5.4 and each later release card that names it: you apply release notes you drafted with `gh release edit vV --repo nemarOrg/orcid-mock --notes-file FILE`; you create no release, and change nothing else in one.
- Run `npm publish`, `npm dist-tag`, `bun publish`, `uv publish`, `wrangler deploy`, `wrangler secret`, or `wrangler delete`, or change repository, organization, environment, secret, variable, ruleset, or package-visibility settings.
  One exception, the owner's decision of 2026-11-30, which overrides the skill's "Never" item on outward actions for this case only: in A3.2's hand publish, and only when the owner asks for it in the session, you type step 4's web route (`npm login --auth-type=web`, the two `script -q /dev/null npm publish ... --auth-type=web` commands, or step 4's Linux form, `npm logout`) while the owner signs in and approves two-factor authentication in the owner's own browser;
  you run `npm logout` in the same session as soon as the publishes return, never run `npm token`, never read, print, or copy `~/.npmrc` (it holds the session token until the logout), and never handle a token or a one-time code, so the `--otp` fallback is the owner's to type.
  The same route, standing since the owner's decision of 2026-11-30 (board log, Decisions), for A5.4 and each later release card that names it: you type `npm login --auth-type=web`, `script -q /dev/null npm deprecate NAME@VERSION "MESSAGE" --auth-type=web`, and `npm logout` while the owner approves in the owner's own browser, under the same rules (no token handled, `~/.npmrc` never read, `npm logout` at once).
  A second exception, standing since the owner's decision of 2026-11-30 ("You can drive all of those for me", "Yes, and future deploys too", "please update the rules, you can certainly deploy"; board log, Decisions), which overrides the skill's "Never" item on outward actions for this case only:
  for B5 and for each later Cloudflare card that names this exception, you run `wrangler login` (the owner approves it in the browser), `wrangler deploy`, `wrangler secret put`, and `wrangler delete`, on the Cloudflare account the owner chose (board log), and the card's owner-run host steps are yours.
  A secret's value is generated into a file in your scratchpad created with mode 0600 (`umask 077` first), fed to `wrangler secret put` on standard input, and sent in a request header read from a 0600 file (`curl -H @FILE`); it is never printed, never an argument, and never read back, and the file is deleted when the card ends.
  npm settings, npm and GitHub environment approvals, and any tag beyond the first exception stay the owner's.
- Flip a hosted kill switch: since C13 the switches are each hosted environment's variables (`CREATION_ENABLED`, `SERVING_ENABLED`), which only the owner writes, so in an incident you ask the owner to set the variable; you may then dispatch `deploy-hosted.yml`, which waits for the owner's approval while the environment has a required reviewer and runs without one after C9 (production) and C19 (staging) remove them (the lead's rulings lead-c13-1 of 2026-12-01 and lead-ad-2 of 2026-12-02); no exception applies.
- Use the admin credential's power over protections (the owner's answer QC2 of 2026-12-01, ruling lead-c5-2): never call the `pending_deployments` endpoint or otherwise approve or reject a deployment; never push a `v*` tag except under the tag exception above; never create or change an environment, a ruleset, or a repository or environment variable or secret; until a write-role machine account replaces the admin credential (C19, step 1), which CP5 made a condition of C9 (the lead's ruling lead-cp5-1 of 2026-12-01), these rules are the only thing that keeps the hosted environments' admin bypass off in practice.
  The owner's decision QM1 of 2026-12-03 dropped the machine account and CP5's condition, so you keep the admin credential and these rules stay in force for good.
- Merge a PR in another repository or a Dependabot PR; merge any PR before its `project:pr-review-toolkit` review has converged, every finding is addressed, and every check is green on its final head (the owner's rule of 2026-11-28, plan section 0.4); merge anything into `main` during a release freeze.
- Use `[skip ci]` in any commit.
- Dispatch the frontier tier except on a trigger in plan section 0.6.
- Stop a server by name or pattern (`pkill -f`, `killall`): parallel worktrees run their own servers (`.memory/pkill-by-pattern-kills-other-worktrees.md`); stop only a process id you started.
- Read, print, or paste a secret, token, or `.env` value.
- Write an email address, an account id, or any other personal detail into the pack, the board, or the board log: `docs/production-plan` and `production-board` are public branches (the lead's ruling lead-b6-1, after an account email reached the board log on 2026-11-30); write "the account the owner chose (board log)" or a role instead.
- Edit the plan, a card, a gate, Parity, Slots, or a Budget limit; the lead edits pack files in its own worktree, the owner edits Parity, Slots, and limits.

## 10. Stop and hand off

Stop when every step is `done` or `dropped`, or when everything left waits on the owner:
`MB tick BOARD --state done` (or `paused`), one notification naming what waits, and ScheduleWakeup with `stop: true`.
Handing over to another manager: `MB tick BOARD --state paused` first; the new one uses `--take-over` only for a manager confirmed stopped, with the reason in `--note`.
