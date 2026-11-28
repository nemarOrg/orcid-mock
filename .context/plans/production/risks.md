# Risks

Pre-registered for the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
Each risk has what is observed, the date by which it is read, what happens if it reads bad, and who decides.
A decision date is not a deadline for the work: it is the day on which nobody may keep hoping.
The manager reads each on its date (a checkpoint row lists the ones due); the lead updates this file at checkpoints.

| ID | Risk | Observation | Read by | If it reads bad | Decides |
|---|---|---|---|---|---|
| R1 | npm removes token publishing (targeted "around January 2027") before trusted publishing works | `1.0.0-rc.2` is on npm with `dist.attestations` (A4.3's acceptance) | 2026-12-19 | Fall back to stage-only tokens with `npm stage publish` and the owner's two-factor approval per release (the first alternative in Architecture Decision Record (ADR) 0010), as a lead-written card the same day | owner |
| R2 | The npm organization `nemarorg` is missing or not the owner's | Q1's answer | 2026-12-01 | Rename the scope in every manifest, the README, and the Action before anything is public; the lead re-plans A3.1 | owner |
| R3 | npm no longer issues new tokens that bypass two-factor authentication, so rc.1 cannot use the token path | A2.1, step 2 | 2026-12-03 | Q2 asked again: stage-only token with `npm stage publish` (needs A4.1's npm command line before rc.1), or a placeholder published by hand to enable trusted publishing from rc.1 | owner |
| R4 | A typo in the Python Package Index (PyPI) pending publisher surfaces only when the `pypi` job runs, after the image and npm are public | the rc.1 Release run's `pypi` job | the day of A3.2 | Correct the publisher on pypi.org and rerun the failed job; rc.1 absorbs it, which is why release candidates exist | owner |
| R5 | The mock differs from ORCID's sandbox | the first real sandbox run (A2.2) | 2026-12-10 | CP-S: A2.3 fixes the mock or the assertion; `1.0.0` waits; never a weakened check | lead, then owner for dates |
| R6 | The sandbox client cannot be registered | A2.2's report | 2026-12-10 | Q7: keep the full run as the gate and let `1.0.0` slip (recommended), or accept an anonymous-only run | owner |
| R7 | A Hono advisory's middleware skip reaches the admin guard | A1.1's revert check and new tests | 2026-12-02 | Treat as a security defect: the advisor before any fix; nothing has been published, so no user is exposed | lead (advisor) |
| R8 | Miniflare 4.20260730.0 cannot run or persist SQLite-backed Durable Objects under Bun (Miniflare 5 already fails under Bun) | B1's verification, then B3 and B4 | 2026-12-09 | The advisor; options are a test harness under `wrangler dev`, waiting for Miniflare 5, or Node for that one test; the lead decides with the owner if a tool exception is needed | lead, owner for a tool exception |
| R9 | Cloudflare's Free plan does not cover SQLite-backed Durable Objects at the needed limits | B1's verified pricing and limits | 2026-12-05 | Q10 brought forward: Workers Paid (5 US dollars a month) or a smaller hosted scope | owner |
| R10 | Owner-only steps stall the critical path | A2.1 done, and rc.1 tagged | 2026-12-03 and 2026-12-05 | Dates in plan section 5 move; the manager keeps Epic B running; one reminder per step per day, never more | owner |
| R11 | The Bun bump in A1.2 changes behavior | A1.2's gates | the day of A1.2 | Keep the previous five-pin version that passes, still all five together; the lead decides | lead |
| R12 | The tool bumps in A1.3 need more than mechanical fixes | A1.3's stop condition (about 150 changed non-test lines) | the day of A1.3 | The lead splits the card per tool | lead |
| R13 | The hosted service under a hostname of the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) reads as an ORCID impersonation or a phishing aid, or sits inside the NEMAR backend's `*.nemar.org` Cross-Origin Resource Sharing (CORS) allowance | C4's security review, Q8's answer | 2027-01-08 (CP4) and C4's report | A dedicated domain, the banner, a strict Content Security Policy, no ORCID branding; no production deploy until C4 is clean | owner |
| R14 | Epic B drifts from `main` while Track A moves dependencies | the epic sync after each dependency pull request (runbook section 3) | each Track A dependency merge | A lead-written sync card; Epic B's final pull request waits | lead |
| R15 | `macos-15-intel` ends in August 2027, so the darwin x64 binary can no longer be executed in continuous integration (CI) | GitHub's runner-images announcement | 2027-06-01 | Follow `RELEASING.md`: remove the matrix entry, add `orcid-mock-darwin-x64` to `UNEXECUTED`, amend ADR 0005 | lead |
| R16 | The main branch ruleset's "extra approval for unattributed changes" blocks a merge the manager may make | the first manager merge to `main` (A1.1) | the day of A1.1 | The refused merge goes to the owner as a question (runbook, "A merge or permission the host refuses") | owner |
