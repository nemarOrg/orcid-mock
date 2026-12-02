# Queue: slots and collisions

For the manager of the production track of orcid-mock, the mock of the Open Researcher and Contributor ID (ORCID) service ([`plan.md`](plan.md)).
The board's Steps table carries the same order, and `status` dispatches the first ready step that fits a free slot; the "after" rules below are encoded as `Depends` on the board, so `status` enforces them.
This plan names no wave (plan decision D13).
Review panels and lead calls take no slot; they spend Agents today (runbook section 6).

## Slots

| Slot | Takes | Cards in priority order, with the entry condition |
|---|---|---|
| `claude-worker` (Claude Code, at most 3 at once; tiers worker-light, worker, worker-hard, reviewer) | P0, then Track A, then Epic B, then Epic C | P0 (pack pull request open); A1.1 (P0 done); A1.4 (P0 done); A1.5 (A4.1 done; the owner's scope answer of 2026-11-29); A1.7 (A1.5 done; the owner's choice of unscoped names of 2026-11-30); A1.2 (A1.1 done); A4.1 (A1.2 done, Q3 "yes"); A1.3 (A1.2 done); A1.6 (A4.1 done; it may run during a release freeze, and merges only outside one); A3.1 (A4.1 and A1.4 done, Q1 and Q2 closed); A4.2 (A3.2, A1.6, A2.3, and A2.4 done, CP1 decided); A5.1 (A3.2 done, Q5 closed); A5.2 (A4.3, A5.1, A2.2, A1.3 done); A5.5 (A5.2 done, ruling lead-a52-1); A5.6 (A5.4 done, ruling lead-rel-2); A5.3 (A5.2 and A5.5 done, and A5.5's delta seam review `met`); B2.1 (B1 and A1.4 done, and the epic sync after A1.4 merged); B3 (B1 done); B3.1 (B3 done); B2.2 (B2.1 done); B4 (B2.2, B3, B3.1, A5.1 done); B6 (B5, A5.4 done; its merge also waits for B6.1 and the delta seam review); B6.1 (B6's verdict, ruling lead-b6-1); B7 (B6 done); A2.3 (completed at CP-S); A2.4 (Q13 answered, or 2026-12-01 passed); A6 (completed at CP2 on 2026-12-01; its PR goes to nemar-cli's `dev`, and the owner merges it); A5.7 (none; before C8); A5.8 (none); C2, C3, C5 (completed at CP4 on 2026-12-01; C2 after C1, C3 and C5 after C2); C7 (C4, C6 done); C8 (C7 done) |
| `claude-opus` (Claude Code, at most 1; tier lead) | design and review cards at lead tier | B1 (P0 done, Q4 "Cloudflare, start now"); C1 (completed at CP4 on 2026-12-01; held until Q15 is answered Workers Paid); C10 (C3 and C5 done); C11 (C2 done); C12 (C10 done); C13 (C10 and C11 done); C14 (C12 done; from CP5); C15 (C14 done; QI1b, QI1c, QI2b, QI3b, and QI6 to QI8 answered; consult 4 applied in lead-inf-2); A5.9 (none; before C8); A5.10 (none, not before 2026-12-05; before C8); C4 (completed at CP4) |
| `codex` (closed, at most 0) | nothing until the owner opens it | none |
| owner (no slot; `Needs=owner`) | outward actions | A2.1, A2.2 (none); A3.2 (A3.1, A2.1, A1.5, A1.7 done); A4.3 (A4.2 done); A5.4 (A5.3 done); B5 (B4 done); B8 (B7 done); C6, C9 (completed at CP4) |

The owner answered Q4 "Cloudflare, start now" on 2026-11-28, so B1 runs on the lead slot as soon as P0 merges, while Track A fills the worker slots.

## Collisions

Every pair of steps that could touch the same files, with the rule.

| Pair | Shared | Rule |
|---|---|---|
| P0, A4.1 | `AGENTS.md`, `.context/plan.md` (P0 adds the pointer and notes; A4.1 edits the Bun-only line and open question 5) | A4.1 after P0 (Depends through A1.1 and A1.2) |
| P0, B1 | `.context/plan.md` (B1 edits open question 4 and the "Hosted service" bullet of the second minimum viable product (MVP2)) | B1 after P0 (Depends) |
| A4.1, B1 | `.context/plan.md` (open questions 5 and 4) | different branches; the epic sync brings A4.1's change into the epic branch, and B1's change reaches `main` with B6 |
| A1.1, A1.2, A1.3 | `package.json`, `bun.lock`, `clients/python/uv.lock`, `clients/node` manifests | A1.2 after A1.1; A1.3 after A1.2 (Depends) |
| A1.4, A1.1 to A1.3 | none expected (A1.4 owns `src/fixtures/`, the client upsert in `src/routes/admin.ts`, `fixtures/users.schema.json`, `tests/fixture-limits.test.ts`, Architecture Decision Record (ADR) 0016; the others own manifests, lockfiles, Biome configurations, and their own tests) | may run together; the second to merge takes `main` in and reruns its gates |
| A1.4, A4.1 | `.context/decisions/README.md` (each adds an index line) | may run together; the second to merge takes `main` in and resolves the index |
| A1.4, A5.1 | `README.md` (A1.4 one sentence each in "The users file" and "The admin API"; A5.1 the top sections and Versioning) | A5.1 after A1.4 (through A3.1 and A3.2) |
| A1.4, B1, B2.1 | `.context/decisions/README.md` (B1's index lines), `src/routes/admin.ts`, `src/fixtures/load.ts` (B2.1's baseline upload uses it), the README's admin API section | B2.1 after A1.4 (Depends), through the epic sync, which also resolves B1's index lines against A1.4's |
| A1.2, A4.1 | `.github/workflows/release.yml` (A1.2's `uses:` lines) | A4.1 after A1.2 (Depends) |
| A1.5, A5.1 | `README.md` (A1.5 renames the packages; A5.1 adds the top sections and Versioning), ADR 0010's status line (moved from A5.1 to A1.5) | A5.1 after A1.5 (through A3.2) |
| A1.5, A1.6 | `.github/workflows/release.yml` (A1.5 the tarball names and package names in the `server-dist`, `node-dist`, and `npm` jobs; A1.6 the `uses:` and Node lines) | A1.5 merged first (`275c8ad`), so A1.6 starts from a `main` that has it; neither merges during a release freeze |
| A1.6, A4.2 | none expected (A1.6 owns pin lines in `ci.yml` and `release.yml`; A4.2 the three `version` fields and `clients/python/uv.lock`) | A4.2 after A1.6 (Depends), so rc.2's tag run is the first to execute `docker/login-action` v4.8.0, and A4.2's dry run checks the new Node 24 pin again |
| A1.7, A1.6 | `.github/workflows/release.yml` (A1.7 the tarball and package names in the `server-dist`, `node-dist`, and `npm` jobs; A1.6 the `uses:` and Node lines, on other lines) | A1.6 merged first (PR #112, `d13a969`, 2026-11-30), so A1.7 starts from a `main` that has it; neither merges during a release freeze |
| A1.7, A5.1 | `README.md` (A1.7 renames the packages; A5.1 adds the top sections and Versioning) | A5.1 after A1.7 (through A3.2) |
| A1.7, Epic B | `clients/node/README.md` (the import-table rows that B2.2 changed), the ADR index, the status lines of ADRs 0005 and 0008 | different branches; the next epic sync takes A1.7 in with the extended `merge-scope-rename.sh`, then `merge-adr-index.sh` (runbook section 3; the lead's trial of 2026-11-30 resolved all of it); any other conflict gets a lead-written sync card |
| A1.5, Epic B | `clients/node/README.md` (three import-table rows, two of which B2.2 changed), `README.md`, the ADR index, the status lines of ADRs 0005 and 0008 | different branches; the next epic sync takes A1.5 in with `merge-scope-rename.sh`, then `merge-adr-index.sh` (runbook section 3); any other conflict gets a lead-written sync card |
| A1.3, A4.1 | none expected (A1.3 owns manifests, lockfiles, Biome configuration; A4.1 owns the release workflow and documents) | may run together |
| A1.3, A5.1 | `clients/node/src/client.ts` (A1.3 only for a mechanical diagnostic fix; A5.1 the Bun version in its header comment) | the second to merge takes `main` in and reruns its gates |
| A1.3, A3.1 | `package.json` (devDependencies against `version`), `clients/python/uv.lock` | may run together; the second to merge takes `main` in and reruns its gates; nothing merges into `main` during the release freeze |
| A3.1, A4.2, A5.3, B7, C8 | the three `version` fields and `clients/python/uv.lock` | serial by Depends; each is one commit |
| A4.1, A5.1 | `README.md` (A4.1 the Contributing sentence, A5.1 the top sections and Versioning) | serial in practice (A5.1 after A3.2, which is after A4.1); if both are open, the second to merge takes `main` in and reruns its gate |
| A2.3, A5.1 | `README.md` (A2.3: the three token replies shown, the key-order paragraph after the round trip, the `client_credentials` row, the sentence on `id_token`'s place, bullets in "OAuth: where ORCID is undocumented or unobserved", and the Conformance table's `T` row; A5.1: the top sections and Versioning) | the second to merge takes `main` in and reruns its gate |
| A2.3, B4 | `tests/oidc.test.ts` (A2.3: the `id_token` key-order test; B4: the long-nonce case), `README.md` (A2.3: the sections above; B4: the Worker section and Versioning), and the ADR index (A2.3: ADR 0019's new entry; B4: the ending of ADR 0004's line); A2.3 alone changes `src/oauth/token-response.ts`, `src/oauth/token.ts`, `conformance/shapes.ts`, and the token tests | different branches; the epic sync brings A2.3 into the epic branch (`merge-adr-index.sh` for the index), and B4 takes the epic branch in and reruns its gates; any other conflict gets a lead-written sync card |
| A2.4, A5.1 | `README.md` (A2.4: the `client_credentials` row, one bullet under "OAuth: where ORCID is undocumented or unobserved", and the Conformance table's `T` row; A5.1: the top sections and Versioning) | the second to merge takes `main` in and reruns its gate; Epic B touches none of A2.4's other files, and the epic sync takes ADR 0020's index entry in with `merge-adr-index.sh` |
| A5.1, B4 | `README.md` ("Which way to run it" path 3 row, Versioning), `SECURITY.md` | B4 after A5.1 (Depends), with the epic sync in between |
| Track A, Epic B | `package.json`, lockfiles, `.github/workflows/`, `README.md`, `SECURITY.md` | different branches; the epic sync after every merge into `main` (runbook section 3); a conflict gets a lead-written sync card |
| B1, B2.1 to B4 | `.context/decisions/` | B2.1 and B3 after B1 (Depends); later steps cite the ADRs, never edit them, except the edits a card's Scope names (B2.1: one sentence of ADR 0014 on the token's characters and an empty token file; B3: the tolerant-read sentence of ADR 0012; B4, after B2.1 and B3: a paragraph of ADR 0012, the status line of ADR 0004, the endings of the index lines of ADRs 0003 and 0004, and one sentence of ADR 0014 on the Worker's body cap) |
| B2.1, B3 | none expected: B2.1 owns the admin routes, the admin gate, configuration, session, and its tests; B3 owns `src/store/durable-object.ts` and its tests | may run together; a card that needs the other's files stops (both cards say so) |
| B2.1, B3.1 | none expected: B3.1 owns `deleteUser` and `#insertToken` of `src/store/memory.ts`, two cases of `tests/helpers/store-contract.ts`, and a comment in `src/store/durable-object.ts`; B2.1 touches none of them | may run together; a card that needs the other's files stops (both cards say so) |
| B2.1, B2.2 | `README.md` (admin section and helpers section) | B2.2 after B2.1 (Depends) |
| B2.2, B4 | `README.md`, `SECURITY.md` | B4 after B2.2 (Depends) |
| B2.1, B4 | `src/bootstrap.ts`, `SECURITY.md` (B2.1 the threat model, B4 its Worker clause and a self-hosted section), ADR 0014 (one sentence each) | B4 after B2.1 (Depends through B2.2) |
| B3, B4 | `tests/worker.test.ts` patterns, `src/store/durable-object.ts` (B4 constructs it) | B4 after B3 (Depends) |
| B3.1, B4 | `src/store/durable-object.ts` (B3.1 one comment; B4 reads it to construct the store) | B4 after B3.1 (Depends) |
| B4, any card that records a memory | `.memory/INDEX.md` (B4 rechecks `miniflare5-dispatchfetch-under-bun`) | the second to merge takes its base in and keeps both index rows |
| C2, C3, C5 | `wrangler.hosted.toml`, `src/hosted.ts` and `src/hosted/` (path 3's `wrangler.toml` and `src/worker.ts` are untouched) | C3 and C5 after C2 (Depends); C3 and C5 may run together, and the second to merge takes the epic branch in and reruns its gates |
| C3, C4, C5 | `SECURITY.md`'s hosted section, the policy page (C4), the workflows (C5) | C4 after C3 and C5 (Depends); C4's fix cards join C7's Depends |
| C10, C11, C12, C4 | `src/hosted/`, `SECURITY.md`'s hosted section, the policy text, `.github/workflows/probe-hosted.yml` (C10, C12) | C12 after C10 (Depends); C11 may run beside C10, and the second to merge takes the epic branch in and reruns its gates; C4's draft PR takes each in before its delta security review |
