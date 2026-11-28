# Queue: slots and collisions

For the manager of the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
The board's Steps table carries the same order, and `status` dispatches the first ready step that fits a free slot; the "after" rules below are encoded as `Depends` on the board, so `status` enforces them.
This plan names no wave (plan decision D13).

## Slots

| Slot | Takes | Cards in priority order, with the entry condition |
|---|---|---|
| `claude-worker` (Claude Code, at most 3 at once; tiers worker-light, worker, worker-hard, reviewer) | Track A first, then Epic B, then Epic C | A1.1 (none); A1.2 (A1.1 done); A1.3 (A1.2 done); A3.1 (A1.3 done); A4.1 (A3.2 done); A4.2 (A4.1 done); A5.1 (A3.2 done); A5.2 (A4.3, A5.1, A2.2 done); A5.3 (A5.2 done); B2.1 (B1 done); B3 (B1 done); B2.2 (B2.1 done); B4 (B2.2, B3 done); B6 (B5, A5.4 done); B7 (B6 done); A2.3 (completed at CP-S); A6 (completed at CP2); C2, C3, C5 (completed at CP4); C7 (C3, C4, C6 done); C8 (C7 done) |
| `claude-opus` (Claude Code, at most 1; tier lead) | design and review work at lead tier | B1 (Q4 and Q5 answered); C1 (completed at CP4); C4 (completed at CP4) |
| `codex` (closed, at most 0) | nothing until the owner opens it | none |
| owner (no slot; `Needs=owner`) | outward actions | A2.1, A2.2 (none); A3.2 (A3.1, A2.1 done); A4.3 (A4.2 done); A5.4 (A5.3 done); B5 (B4 done); B8 (B7 done); C6, C9 (completed at CP4) |

With Q5 answered "yes", B1 runs on the lead slot from the first tick while Track A fills the worker slots; with Q5 answered "hold", the manager holds B1 until A5.4 is done (runbook section 6).

## Collisions

Every pair of steps that could touch the same files, with the rule.

| Pair | Shared | Rule |
|---|---|---|
| A1.1, A1.2, A1.3 | `package.json`, `bun.lock`, `clients/python/uv.lock`, `clients/node` manifests | A1.2 after A1.1; A1.3 after A1.2 (Depends) |
| A1.2, A1.3 | `clients/node/package.json`, `clients/node/bun.lock` | A1.3 after A1.2 (Depends) |
| A1.2, A4.1 | `.github/workflows/release.yml` (A1.2's `uses:` lines) | A4.1 after A1.2 (Depends through A3.2) |
| A3.1, A4.2, A5.3, B7, C8 | the three `version` fields and `clients/python/uv.lock` | serial by Depends; each is one commit |
| A4.1, A5.1 | `README.md` (A4.1 the Contributing sentence, A5.1 the top sections) | may run together; the second to merge takes `main` in and reruns its gate |
| A2.3, A5.1 | `README.md` ("where ORCID is undocumented or unobserved" tables, if A2.3 changes them) | the second to merge takes `main` in and reruns its gate |
| Track A, Epic B | `package.json`, lockfiles, `.github/workflows/`, `README.md`, `SECURITY.md` | different branches; the manager's epic sync merges `main` into the epic branch (runbook section 3); a conflict gets a lead-written sync card |
| B1, B2.1 to B4 | `.context/decisions/` | B2.1 and B3 after B1 (Depends); later steps cite the Architecture Decision Records, never edit them |
| B2.1, B3 | none expected: B2.1 owns the admin routes, configuration, session, and its tests; B3 owns `src/store/durable-object.ts` and its tests | may run together; a card that needs the other's files stops (both cards say so) |
| B2.1, B2.2 | `README.md` (admin section and helpers section) | B2.2 after B2.1 (Depends) |
| B2.2, B4 | `README.md`, `SECURITY.md` | B4 after B2.2 (Depends) |
| B2.1, B4 | `src/bootstrap.ts`, `SECURITY.md` | B4 after B2.1 (Depends through B2.2) |
| B3, B4 | `tests/worker.test.ts` patterns, `src/store/durable-object.ts` (B4 constructs it) | B4 after B3 (Depends) |
| C2, C3, C5 | `wrangler.toml`, the hosted entry | fixed at CP4; C3 and C5 after C2 (Depends) |
| C3, C4 | `SECURITY.md`, the README's hosted section, the policy page | fixed at CP4 |
