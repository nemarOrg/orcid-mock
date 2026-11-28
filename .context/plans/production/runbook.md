# Runbook: the manager's tick for the production track

For the manager of the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)), run with the `project:manager-loop` skill.
Terms used throughout: pull request (PR), continuous integration (CI), Architecture Decision Record (ADR).
Follow it literally; when it does not cover what you see, record that on the board, ask the owner, and stop that thread of work.
Paths below are absolute; `PACK` is `/Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production`, `BOARD` is `PACK/board.md`, `MB` is `/opt/homebrew/bin/python3 /Users/yahya/.claude/plugins/cache/research-skills/project/0.15.1/skills/manager-loop/scripts/manager_board.py`, and the repository is `nemarOrg/orcid-mock`.
Use that interpreter: the first `python3` on `PATH` is the system's 3.9, and the helper needs 3.10 or later (it fails with `zip() takes no keyword arguments`).

## 1. What to read

- Every tick: `MB status BOARD`, and only the events it points to.
- The first tick of a session, once: this runbook, [`queue.md`](queue.md), [`checkpoints.md`](checkpoints.md), [`risks.md`](risks.md), and section 0 of the plan.
- Never: the whole log, whole CI logs (read the failing step), or evidence larger than you need.

## 2. Tools (Claude Code)

| Need | Tool |
|---|---|
| Dispatch a worker | Agent tool, `run_in_background: true`, `subagent_type: general-purpose`, the card's tier mapped through Parity: worker-light `model: haiku, effort: max`; worker `model: opus, effort: medium`; worker-hard `model: opus, effort: xhigh`; lead `model: opus, effort: xhigh`; reviewer `model: opus, effort: medium`. The owner's global instructions set these efforts, which is why they are passed explicitly. |
| A fix round to a live worker | SendMessage to the same agent; otherwise a fresh agent with the continuation line, the PR number, and the decided findings |
| A review | the `project:pr-review-toolkit` skill (its reviewers run at reviewer tier); lens `seam` for B6, C7, and A5.2 |
| An advisor | Agent tool, read-only brief from the skill's `references/escalation.md`; lead tier, or `model: fable` only on a frontier trigger of plan section 0.6 |
| Ask the owner | `MB ask` first, then AskUserQuestion (at most four questions a call, two to four options each, one recommended) if the owner is in the session, else plain text |
| Reach the owner away from the terminal | PushNotification, at most one per event class per day |
| Wake | ScheduleWakeup: 1800 seconds while a worker runs, 3600 while everything waits on people; `stop: true` when the board is `done` or `paused` |
| Wait for CI | `gh pr checks N --repo nemarOrg/orcid-mock --watch --fail-fast` in the background, checked at 30 minutes; never an unbounded poll |

Every worker's prompt is, in this order: [`cards/README.md`](cards/README.md), the card file verbatim, then a "Live facts" block (below).

## 3. Bookkeeping the manager does itself

Internal repository bookkeeping, not product code and not outward:

- **Issues.** At the first tick ever, create the Epic A issue and one sub-issue per Track A step, and link #17 as A6's sub-issue.
  Create Epic B's issue and its sub-issues when B1 first becomes ready, and Epic C's at CP4.
  ```bash
  gh issue create --repo nemarOrg/orcid-mock --title "Epic: 1.0.0 release and adoption" --label enhancement --body "Production plan Track A: .context/plans/production/plan.md (section 4). Single-phase PRs to main; no epic branch."
  N=$(gh issue create --repo nemarOrg/orcid-mock --title "A1.1: Security bumps and admin-guard regression tests" --label enhancement --body "Part of #EPIC. Card: .context/plans/production/cards/A1.1.md" | grep -o '[0-9]*$')
  gh sub-issue add EPIC --sub-issue-number "$N" --repo nemarOrg/orcid-mock
  ```
  Use only existing labels (`enhancement`, `dependencies`, `documentation`); issue and PR bodies keep each paragraph on one line.
  Record each issue number in the step's Next cell until the PR exists (for example `issue #40`).
- **Epic branches and worktrees.** Worktrees live under `/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/`.
  ```bash
  git -C /Users/yahya/Documents/git/nemar/orcid-mock fetch origin
  # Epic B, once, when B1 first becomes ready:
  git -C /Users/yahya/Documents/git/nemar/orcid-mock worktree add /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-worker -b feature/issue-EPIC-epic-worker origin/main
  git -C /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-worker push -u origin feature/issue-EPIC-epic-worker
  # A Track A step (base main):
  git -C /Users/yahya/Documents/git/nemar/orcid-mock worktree add /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/SLUG -b feature/issue-N-SLUG origin/main
  # An epic phase (base the epic branch):
  git -C /Users/yahya/Documents/git/nemar/orcid-mock worktree add /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/SLUG -b feature/issue-N-phaseX-SLUG origin/feature/issue-EPIC-epic-worker
  ```
  `SLUG` is the card's worktree directory name.
  Check `git worktree list | grep -q SLUG` first; an existing worktree means the step was started (section 5).
  After a merge, remove the worktree and delete the local branch (`git worktree remove`, `git branch -d`).
- **Epic sync.** After a Track A merge that touches `package.json`, a lockfile, `clients/`, or `.github/workflows/`, and before opening an epic's final PR, bring the epic branch up to date:
  ```bash
  cd /Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-worker
  git fetch origin && git merge --no-ff origin/main -m "chore: merge main into the epic branch"
  bun install --frozen-lockfile && bun run lint && bun run typecheck && bun run test && git push
  ```
  On a conflict, `git merge --abort`, set the in-flight epic step's Next to `epic sync conflict`, and ask the lead for a sync card; never resolve a conflict yourself.
- **Read-only workflow dispatches.** You may dispatch `conformance.yml` (`job=sandbox` or `job=services-smoke`) and `release.yml` with `dry-run=true`; they publish nothing.
- **Superseded Dependabot PRs.** Close with a comment naming the superseding PR (section 8, "After A1.3 merges").

## 4. Live facts added at dispatch

Copied from the world at dispatch time, never from an earlier prompt:

```text
Live facts (manager, <time>):
- Step issue: #N; epic issue: #M (or "none: Track A has no epic branch"); base branch: <main or the epic branch>
- Worktree: <absolute path>, created from <base> at <sha>
- Branch: <branch name>
- Open PRs that touch this card's files: <list or none>
- Board decisions since the card was written that bear on it: <ids or none>
```

## 5. First tick of a session

1. `date`, then `MB tick BOARD --manager mba-claude-opus --state running --next 30m`.
   If the tick is refused because another manager holds the lease, schedule one wake at the expiry it prints and do nothing else.
2. Reconcile: for each step in `active` or `review`, read its PR (`gh pr view N --repo nemarOrg/orcid-mock --json state,headRefOid,baseRefName,mergedAt`) and its worktree (`git -C WORKTREE status`, `git -C WORKTREE log --oneline -10`).
   The PR and the worktree are right; correct the board and log the correction.
   A step with no live worker is dispatched again with these two lines first:
   ```text
   This card was started earlier.
   Continue from the worktree: run `git status` and `git log --oneline -10` first.
   ```
3. The first tick ever also: creates the Epic A issues (section 3), and asks the open questions Q1 to Q7 that the board already records, in at most two AskUserQuestion calls.

## 6. The tick

Exactly the skill's tick ("The tick", steps 1 to 9), with these project rules:

- **Order of handling:** owner answers, worker reports, reviews, failed checks or gates, merge conflicts, timeboxes and silent workers, dates and questions due, a checkpoint due.
- **Filling slots:** take the dispatch plan from `MB status BOARD`; for each placed step run `MB card PACK/cards/ID.md` (it must pass), `MB spend BOARD "Agents today"`, create the issue and worktree if missing, dispatch, then `MB set BOARD Steps ID State=active Slot=SLOT` and `MB set BOARD Agents NAME Role=implementer Slot=SLOT Model=MODEL Step=ID Started=TIME State=running --new`.
- **Owner steps:** a step whose Needs include `owner` is never dispatched.
  When `status` lists it as ready but unplaced ("no slot takes this tier and these needs"), set it `owner` with Next naming the card, send one notification with the card path and its first command, and wait.
  When the owner reports, run the card's Acceptance commands yourself where they are read-only, and set the step `done` only if each prints what it says.
- **Outline steps:** never dispatched; `card` refuses them.
  A2.3 is completed by the lead when the first real sandbox run fails (CP-S); A6 at CP2; C1 to C6 and C9 at CP4.
  When A2.2 is `done` and A2.3 is still `outline`, set A2.3 `dropped` and log it; the plan authorizes exactly that change.
- **Question gates:** these steps start `blocked` on the board and go to `todo` only when their questions are `closed` with the answer named here; any other answer goes to the lead, who corrects the card first.

  | Step | Questions and the answer that unblocks it |
  |---|---|
  | A3.1 | Q1 "it exists" or "created" and Q2 "rc.1 through the token path" |
  | A4.1 | Q3 "yes" |
  | B1 | Q4 "Cloudflare" and Q5 "yes" (with Q5 "hold", B1 goes to `todo` when A5.4 is `done`) |

  C1's questions (Q8 to Q11) are settled at CP4, when the lead completes the card.
- **Merging:** only within plan section 0.4, after the skill's merge gate; Track A and phase PRs with `gh pr merge N --repo nemarOrg/orcid-mock --squash --delete-branch`.
- **Write and wake:** `MB log` one line per event; commit the board locally in this worktree (`git -C /Users/yahya/Documents/git/nemar/orcid-mock-plan commit -m "docs: board, WHAT" -- .context/plans/production/board.md .context/plans/production/board-log.md`); push only at checkpoints; then `MB tick BOARD --next 30m` (or `60m`) and ScheduleWakeup.

## 7. Event handlers

| Event | Action |
|---|---|
| A worker report arrives | Verify by observation (the skill's five checks, in order: head and base, diff inside Scope with `gh pr diff N --name-only`, the card's Acceptance run by you on the final head where it runs locally, a revert check or failing-first test per fix, deviations triaged); send back on any failure, inside the round. Then start the review while CI runs; `MB set BOARD Steps ID State=review PR=N`. |
| A review returns | Every finding gets fix, reject (one-sentence reason in the PR), or issue (code the PR did not touch); at most two rounds per `review-convergence.md`; one reviewer for docs-only PRs and PRs under 50 changed lines, a panel of up to three otherwise. When it converges, `MB set BOARD Steps ID Review="r1 LENSES N fixed; r2 clean"`. |
| The merge gate passes | Merge if plan section 0.4 lets you; then `MB set BOARD Steps ID State=done`, close the agent, remove the worktree. A release cut (A3.1, A4.2, A5.3, B7, C8) is not merged by you: set it `done` with Next "PR #N ready; the owner merges it in STEP", because the owner step that follows (A3.2, A4.3, A5.4, B8, C9) merges it as its first action. An epic final PR (B6, C7) goes to `State=owner` with Next "owner merges #N with a regular merge" and one notification, and is set `done` only after `gh pr view N --repo nemarOrg/orcid-mock --json mergedAt` shows the merge. |
| A check fails because of the diff | Two fix attempts by the worker; then the advisor with the failing log. |
| A check fails without the diff (fails on the base, infrastructure, flaky) | `gh run rerun RUN --repo nemarOrg/orcid-mock --failed` once; then file an issue with the log and continue other steps. |
| A merge conflict | The branch's worker merges the base into the branch and reruns its gates; never a rebase, never a force-push. |
| A silent worker | Implementer 45 minutes without commits or messages, reviewer 20 minutes: nudge once, then redispatch with an inventory of its files and commits. |
| A step past its timebox | Note it in Next; past twice its timebox: the advisor. |
| A security or authorization invariant is in play (A1.1, A4.1, B2.1, B4, C2, C4 findings) | The advisor at lead tier before any fix, with the finding and the diff. |
| A PR changes an assertion under `conformance/` or loosens any test | The lead decides before merge; never on your authority (the project's fidelity rule). |
| A red gate on `main` or an epic branch | Stop merging into it; the advisor at lead tier. |
| An owner answer | Act on it, `MB decide "TEXT" --by owner`, set the question `closed`; if it contradicts a card, ask the lead to correct the card before dispatch. |
| A merge or permission the host refuses | Do not retry or route around it; set the step `owner` and ask a question naming the exact command. |
| A new Dependabot alert graded high or critical | `MB propose` a security card the same tick, with the alert number; the lead writes it. |
| A new Dependabot PR | Leave it open; list it at the next weekly checkpoint. Never merge a lone `@types/bun`, `oven/bun`, or `packageManager` bump (the five-pin rule). |
| The scheduled sandbox run fails (Mondays) | Treat as a red gate on `main`: the advisor, and CP-S if A2.3 is still outline. |
| A checkpoint is due | [`checkpoints.md`](checkpoints.md); the lead completes the cards it lists; you run the anticipation pass and the batched questions. |

## 8. Step-specific checks

**After A1.1 merges.** Within an hour, `gh api "repos/nemarOrg/orcid-mock/dependabot/alerts?state=open" --jq length` must print `0`; if not, ask the lead (an alert the bump did not clear).

**After A1.3 merges.** For each of the 19 Dependabot PRs open on 2026-11-28:
```bash
for n in 32 33 35 39 43 44 45 46 50 51 52 53 55 56 58 61 66 67 68; do
  printf '%s %s\n' "$n" "$(gh pr view "$n" --repo nemarOrg/orcid-mock --json state --jq .state)"
done
```
Close each still `OPEN` whose dependency `main` now has at or above the proposed version with `gh pr close N --repo nemarOrg/orcid-mock --comment "Superseded by #M (production plan A1), which moved this dependency to VERSION."`; ask the lead about any other.

**Registry checks** (after each owner tag step; `V` is the version, `PYV` its Python spelling such as `1.0.0rc1`):
```bash
curl -s https://registry.npmjs.org/@nemarorg%2forcid-mock | jq -r '."dist-tags"'
curl -s https://registry.npmjs.org/@nemarorg%2forcid-mock-testing | jq -r '."dist-tags"'
curl -s "https://pypi.org/pypi/orcid-mock-testing/$PYV/json" | jq -r .info.version
TOKEN=$(curl -s "https://ghcr.io/token?scope=repository:nemarorg/orcid-mock:pull" | jq -r .token)
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" \
  -H 'Accept: application/vnd.oci.image.index.v1+json' "https://ghcr.io/v2/nemarorg/orcid-mock/manifests/$V"
gh workflow run conformance.yml --repo nemarOrg/orcid-mock -f job=services-smoke -f image="ghcr.io/nemarorg/orcid-mock:$V"
```
Expected: the npm `next` tag (a prerelease) or `latest` (a stable release) equals `V` on both packages, PyPI prints `PYV`, the manifest request prints `200` without credentials, and the services smoke run concludes `success`.

**After A2.2's owner report.** Dispatch the sandbox run, find its id with `gh run list --repo nemarOrg/orcid-mock --workflow conformance.yml --limit 1 --json databaseId --jq '.[0].databaseId'`, and apply A2.2's Acceptance; red means CP-S.

## 9. Never

The skill's "Never" list, and for this project:

- Push or move a tag, create or edit a GitHub Release, approve an environment deployment, or rerun a release job that waits on an environment.
- Run `npm publish`, `bun publish`, `uv publish`, `wrangler deploy`, `wrangler secret`, or `wrangler delete`, or change repository, organization, environment, secret, variable, ruleset, or package-visibility settings.
- Merge a release cut, an epic final PR, a PR from an epic branch into `main`, or a PR in another repository.
- Dispatch the frontier tier except on a trigger in plan section 0.6.
- Stop a server by name or pattern (`pkill -f`, `killall`): parallel worktrees run their own servers (`.memory/pkill-by-pattern-kills-other-worktrees.md`); stop only a process id you started.
- Read, print, or paste a secret, token, or `.env` value.
- Edit the plan, a card, a gate, Parity, Slots, or a Budget limit; the lead edits cards, the owner edits Parity, Slots, and limits.

## 10. Stop and hand off

Stop when every step is `done` or `dropped`, or when everything left waits on the owner:
`MB tick BOARD --state done` (or `paused`), one notification naming what waits, and ScheduleWakeup with `stop: true`.
Handing over to another manager: `MB tick BOARD --state paused` first; the new one uses `--take-over` only for a manager confirmed stopped, with the reason in `--note`.
