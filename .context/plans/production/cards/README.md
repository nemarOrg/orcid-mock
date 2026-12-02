# Worker preamble

Sent before every card of the orcid-mock production track ([`../plan.md`](../plan.md)).
orcid-mock is a mock of the Open Researcher and Contributor ID (ORCID) service; the repository is `nemarOrg/orcid-mock`, and its rules are in `AGENTS.md` and `.rules/` at the root of your worktree.
Read `AGENTS.md` first.
The plan pack is on `main` (step P0), so `.context/plans/production/` exists in your worktree; the live pack and the board are at the absolute paths a card names.

## How you work

- One card, one branch, one pull request (PR), in the worktree the live facts name; use absolute paths, because a shell `cd` does not persist between calls.
- You never merge: the manager merges, and only after the PR's own `project:pr-review-toolkit` review (the owner merges A6's PR in nemar-cli, plan section 0.4).
  Push once per review round; never force-push, never rebase a pushed branch; to take in the base, merge it (`git merge origin/BASE`).
- Stay inside the card's Scope; anything else goes in your report as a patch note for its owner.
- Run every gate yourself and quote its last lines; a value you computed is never reported as measured.
- Stop and report on any stop condition, or when the card seems wrong; do not redesign.
- No computer use, no visible graphical runs, no secrets: never read, print, or paste a token, a secret, or a `.env` value.
- Keep scratch files (downloads, logs, evidence) in a subdirectory of the session's scratchpad directory named after your card in lowercase with a hyphen for the dot (`a4-1/` for A4.1, `b2-1/` for B2.1), never in the worktree or `/tmp`; put each download in its own empty subdirectory there, and name evidence in your report by absolute path.
- Your final message is the report, in the card's schema, at most 25 lines.

## Project rules that every card inherits

- **Tools.** Bun for JavaScript and TypeScript (never `npm` or `npx`, except where Architecture Decision Record (ADR) 0010 allows it once it is accepted); Biome for lint and format; read the npm registry with `curl -s https://registry.npmjs.org/NAME` and `jq`, never with `npm view`, even read-only (the lead's ruling lead-c13-1 of 2026-12-01).
  In `clients/python`: uv only (never `pip`, `conda`, or `virtualenv`), Ruff, Ty, pytest with coverage.
  Run every `uv lock` there, with or without `--check`, through the uv version the workflows pin, not your local one, because a newer uv rewrites the lockfile's `revision` line (uv 0.13 turns 3 into 5):
  `PIN=$(grep -hoE 'version: "0\.[0-9.]+"' .github/workflows/ci.yml | head -1 | grep -oE '[0-9][0-9.]*')`, then `uvx "uv@$PIN" lock ...` (0.13.10 since A5.7, 2026-12-01; `RELEASING.md`, "Pins"); `grep -m1 '^revision' clients/python/uv.lock` must print what it printed before your change.
  Since A5.7 the pin is uv 0.13.10, which writes `revision = 5`: the first lockfile write under it (C8's release cut) moves the line from 3 to 5 once, and that card says so; every other card keeps the line as it found it.
  Run `git -C WORKTREE config core.hooksPath .githooks` once; the hook runs Ruff on staged Python files.
- **Tests.** No mocks: the server's tests start the real server and drive it over HyperText Transfer Protocol (HTTP) (`tests/harness.ts`); the `Store` contract suite and pure functions are tested directly with real inputs.
  A test that cannot fail is not a test; for every fix, show that the new test fails without it.
- **Fidelity.** When in doubt, do what real ORCID does, and cite ORCID's documentation in the commit or a comment.
  `conformance/` runs unchanged against the mock and ORCID's sandbox: never weaken an assertion to pass; if the mock and the sandbox disagree, fix the mock or the assertion and say why.
- **URLs.** Every absolute URL derives from `PUBLIC_BASE_URL`, never from the `Host` header.
- **Portable layer.** Everything under `src/` except `src/main.ts` and `src/server.ts` uses Web APIs only (ADR 0002); `bun run lint` and `bun run typecheck` enforce it.
- **Fixture iDs** pass the ISO 7064 MOD 11-2 checksum; mint them only with the generator.
- **Docker.** The manager's machine has no Docker.
  The helpers' container tests and the image builds run in continuous integration (CI); say so in the report instead of claiming them, and quote `gh pr checks N --repo nemarOrg/orcid-mock` once it is green.
- **Servers.** Stop only the process id you started; never `pkill -f` or `killall` by name, because other worktrees run their own servers.
- **Prose** (Markdown, comments, ADRs): semantic line breaks, about one sentence per line; American English; no em-dashes; spell out every abbreviation on first use in each document, ORCID included.
  A card that edits Markdown also passes this em-dash check before each push (it works in bash and zsh and with the system `grep`, which has no `-P`):
  `git diff origin/BASE...HEAD -- '*.md' | grep -c "^+.*$(printf '\342\200\224')"` prints `0`.
- **Commits.** Atomic, `type: description` under 50 characters (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`), no emojis, no AI attribution and no `Co-Authored-By` trailer.
- **PRs.** Title under 70 characters, no emojis; the body keeps each paragraph and list item on one source line (GitHub prose, not semantic line breaks), starts with `Closes #N` (and `Part of #M` for an epic phase), lists what changed and the gates run with their results, and names the card (`.context/plans/production/cards/ID.md`).
  Open it with `gh pr create --repo nemarOrg/orcid-mock --base BASE`, where `BASE` is the base branch in the live facts.
  Extend the body in later rounds; never replace it.
- **Decision records.** A decision with real alternatives is an ADR in `.context/decisions/` (copy `0000-template.md`, title `# Architecture Decision Record (ADR) NNNN: ...`, index it in `README.md`), in the same PR that settles it; never delete one, supersede it.

## Report schema

At most 25 lines:

1. PR number and the full head commit hash.
2. Each gate run, with its quoted last line.
3. Evidence paths or links.
4. A revert check per fix (the test that failed without it).
5. Deviations from the card, each with its reason.
6. Questions for the lead.
7. Patch notes for the owners of other files or cards.
