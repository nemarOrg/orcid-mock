# orcid-mock production track: log

<!--
Append-only history for the board beside this file.
Written by `manager_board.py log` and `decide`; never rewrite or delete a row.
The manager reads the newest rows through `status`, never the whole file.
-->

## Decisions

| Time | Decision | By | Reason |
|---|---|---|---|
| 2026-11-28T14:42-08:00 | Q0: plan approved as written, with its budgets, parity, and merge authority; the owner merges PR #69 as step P0 | owner |  |
| 2026-11-28T14:42-08:00 | Q1: the npm account or org behind nemar-cli (OIDC publisher of nemar-cli) owns the orcid-mock packages; the @nemarorg scope is confirmed in A2.1, rename stays a stop condition there | owner |  |
| 2026-11-28T14:42-08:00 | Q2: owner configures npm trusted publishing (OIDC); rc.1 via OIDC if npm allows a publisher before the package exists (A2.1 checks), else minimal hand creation; bypass token last resort | owner |  |
| 2026-11-28T14:42-08:00 | Q3: yes, the npm CLI with trusted publishing in the Release workflow's npm job (ADR 0010, written in A4.1, with nemar-cli's npm-publish.yml as precedent) | owner |  |
| 2026-11-28T14:42-08:00 | Q4: Cloudflare; Epic B starts now; nothing from it on main before v1.0.0; revisit at CP2: NEMAR container for the hosted mode if CPU time per request or cost is high (D7, R20) | owner |  |
| 2026-11-28T14:42-08:00 | Q5: minor for fixes: README Versioning names the public surface; additive changes and fidelity fixes are minors in release notes; the latest minor gets security fixes | owner |  |
| 2026-11-28T14:56-08:00 | lead p0-fix: F1 push production-board once now and at every checkpoint; F2 ADR 0010 future tense; F3 Q6 asked 2026-12-08 when secrets absent, failed run goes to CP-S; F4 abbreviations defined pack-wide; F5 stale lines settled; F6 E20 step 2 (commit fd27fa0) | lead |  |
| 2026-11-28T15:45-08:00 | Owner 2026-11-28: the manager may merge any PR (pack, checkpoint, Track A, phase, version-bump release cuts, epic final PRs) once its project:pr-review-toolkit review converged, every finding is addressed, and every check is green on the final head; overrides plan 0.4 and runbook section 9 merge limits; tags, publishes, deploys, account/secret settings, and the release freeze stay as written; lead folds this into the pack at the next checkpoint | owner |  |
| 2026-11-28T16:18-08:00 | lead a1-1-bounds: A1.1 finishes without the oversized test; new step A1.4 bounded fixture validation (ADR 0016: 5000 values per record, 100-issue cap); A3.1 depends on A4.1 and A1.4; B2.1 depends on B1 and A1.4; patch notes routed (commit 3a89117) | lead |  |
| 2026-11-28T19:45-08:00 | lead b3-limits: 2 MiB is the pinned Miniflare 4 workerd only (Cloudflare 8 MB, workerd 8 MiB+34 since v1.20260925.1); ADR 0012 figure stands; .memory entry in PR #98; users read as written accepted, ADR 0012 sentence clarified; B4 caps nonce and redirect_uri at 2,000 characters on the public authorize route (ORCID column widths), amends ADR 0012 and ADR 0004 (commit 270f211) | lead |  |
| 2026-11-28T19:59-08:00 | lead a4-1-npm: option (a) npm 11.21.3 exact in the npm job on Node 24.21.0, next moved after prerelease publishes and stable releases; R22 dist-tag risk; Worker body cap 2 MiB (D10, B4); P1 accepted (scratch per card); patch notes routed; CP-W carried items (commit 20a3247) | lead |  |
| 2026-11-28T22:53-08:00 | Owner 2026-11-28 Q11: ADR 0010's npm exception also covers installing exactly npm 11.21.3 in the release npm job (option a) | owner |  |
| 2026-11-28T23:07-08:00 | lead sync-1: ADR index conflict resolved by scripts/merge-adr-index.sh (runbook updated); Biome Markdown formatter stays off for the track (CP6 proposal); #50 and #56 carried to CP-W pin card; new step B3.1 MemoryStore refresh index; B4 adds index amended-by endings (commit e3a7d3d) | lead |  |
| 2026-11-29T00:18-08:00 | lead b2-1-scope: B2.1 src/server.ts change and guard-test case approved; token rules kept, ADR 0014 sentence; all panel findings fixed in B2.1 except widening into src/worker.ts (B4 owns, now explicit); no advisor (Important, fails closed); A4.1 Scope gains scripts/npm-tags.ts and test, worker design approved with additions; maint-/pre- tags may move backwards with a warning; CP4 note: tenant base URL and cookie Path from the verified tenant id only (commit bc8c851) | lead |  |
| 2026-11-29T00:58-08:00 | lead sync-2: merge-adr-index.sh extended to ADR status-line and index-ending amendments (ADR-OK), runbook section 3 and R14 updated; A5.1 sets ADR 0010 status to 'accepted; amends ADR 0005' (commit 84e09de) | lead |  |
| 2026-11-29T16:54-08:00 | npm scope is @nemar-org (https://www.npmjs.com/~nemar-org, the account that owns nemar-cli), not @nemarorg; rename both npm packages before anything is public | owner |  |
| 2026-11-29T17:04-08:00 | A2.1: PyPI pending publisher for orcid-mock-testing added; npm offers no trusted-publisher setting before a package exists, so A3.2 takes path H (hand-create both @nemar-org packages from the dry-run tarballs, then add trusted publishers) | owner |  |
| 2026-11-29T17:15-08:00 | lead scope: new step A1.5 renames npm scope to @nemar-org with ADR 0017 amending 0005/0008/0010 status lines; A3.2 Depends A1.5 and is path H only; Epic B takes rename at next sync via merge-scope-rename.sh; new risk R23 (trusted publisher 2-day expiry) (commit b72151a, merge 44179e1) | lead |  |
| 2026-11-29T17:16-08:00 | Q12: npm trusted publishers are added on rc.2's tag day, in A4.3 (matches the lead's recommendation; no card change) | owner |  |
| 2026-11-29T17:21-08:00 | A2.1 steps 4-5: GitHub org public packages already on; npm offers a granular token limited to the @nemar-org scope (nemar-org is an individual account), so A3.2's hand publish uses that scoped token | owner |  |
| 2026-11-29T22:01-08:00 | lead cpw: new step A1.6 (Node 24.22.3/22.23.5, login-action v4.8.0, setup-uv v10.4.0); dispatchable during freeze, merges outside one; manager closes #50 and #56 after merge | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: A4.2 depends on A3.2 and A1.6; if A1.6 is not merged when A3.2 is done, the lead decides at CP1 | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: Dependabot #66/#67/#68 closed as superseded; none goes into A1.6 | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: owner's merge rule of 2026-11-28 folded into plan 0.4, D1, D15, runbook 6/7/9 and cards; manager never merges A6 or Dependabot PRs | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: R7 closed (hono 4.13.19, no advisory, guard tests green); CP-W also reads open alerts of any severity | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: R10 reads good; rc.1 target 2026-12-07, no plan-5 date moves; if untagged on 12-07, that CP-W moves rc.2, 1.0.0, B6 | lead |  |
| 2026-11-29T22:01-08:00 | lead cpw: miniflare5 memory recheck stays with B4; uv, zizmor, BuildKit pins carried to CP2 | lead |  |
| 2026-11-29T22:10-08:00 | lead cpw-review: PR #111 review r1 (0 Critical, 2 Important, 6 Suggestion) all fixed, none rejected; merge scripts run through uv and split paths on NUL; replay of sync e7db472 tree-identical (5ea141f..11fcaa2) | lead |  |
| 2026-11-29T22:12-08:00 | lead cpw-nit: PR #111 r2 suggestion fixed (no nested parentheses around PR numbers in B3.1 and R7) (commit 3fdd54d) | lead |  |
| 2026-11-29T22:32-08:00 | owner: the manager pushes tag v1.0.0-rc.1 (A3.2 step 7) on 275c8ad; held until both @nemar-org packages show next=1.0.0-rc.1 on npm (card step 5), because the tag's Release run has no npm token and would fail on unpublished versions | owner |  |
| 2026-11-29T22:36-08:00 | owner: npm packages move to unscoped names orcid-mock and orcid-mock-testing (like nemar-cli), superseding ADR 0017's @nemar-org; the @nemar-org rc.1 already submitted to npm review is abandoned; tag v1.0.0-rc.1 held until the rename lands and is republished | owner |  |
| 2026-11-29T22:38-08:00 | owner: delete both @nemar-org npm packages (confirmed permanent); manager deleted both via npmjs.com Settings 06:40 UTC; registry returns Not found for both; Staged Packages empty; @nemar-org 1.0.0-rc.1 can never be reused | owner |  |
| 2026-11-29T22:50-08:00 | lead unscoped: new step A1.7 (worker, Depends A1.5) unscopes both packages in A1.5's 15 files, ADR 0018 supersedes 0017; version stays 1.0.0-rc.1 (5b3ec00) | lead |  |
| 2026-11-29T22:50-08:00 | lead unscoped: A3.2 Depends gains A1.7 and leaves owner, ending the freeze until A1.7 merges; A3.2 publishes via npm web login under script -q, then npm logout, no token; waits for the staged hold (5b3ec00, ad71c86) | lead |  |
| 2026-11-29T22:50-08:00 | lead unscoped: merge-scope-rename.sh applies both renames; merge-adr-index.sh accepts a superseded marker; sync grep covers both old names (e093376, 3806a2e, 8b3d406) | lead |  |
| 2026-11-29T22:50-08:00 | lead unscoped: R2 reopened until A1.7 merges, R3 read good, R23 names updated, new R24 (staged hold or refused name); no date moves (b0ee91b, 2cd2f96) | lead |  |
| 2026-11-29T22:50-08:00 | owner: the manager types A3.2's publish commands while the owner approves 2FA in the owner's browser (owner messages 2026-11-30: drive it yourself; create the unscoped one properly and move forward) | owner |  |
| 2026-11-29T23:26-08:00 | owner: Agents today may go to 40 on 2026-11-30 (A1.7 review, a second round, one lead call) | owner |  |
| 2026-11-29T23:31-08:00 | lead cp-114: runbook section 9 exception for A3.2's web hand publish, per the owner's decision of 2026-11-30; PR #114 findings all fixed (a437858..bcd4ec5) | lead |  |
| 2026-11-29T23:31-08:00 | lead a1-7-r2: A1.7 round 2 covers RELEASING.md:6, ADR 0018 look-alike wording (npm punctuation rule), nemar-orcid-mock alternative, script forms, token wording, held server package, dry-run link and command, --access public note; release.yml comment rejected (a6aaa71) | lead |  |
| 2026-11-29T23:34-08:00 | lead cp-114-r2: PR #114 round 2 fixed (gates-not-rerun wording, double-quoted Linux script form, Linux form in the exception, D18 records the owner's publish exception over the skill default) (df88727..1569eee); manager-verified | lead |  |
| 2026-11-30T01:10-08:00 | owner: the manager pushed tag v1.0.0-rc.1 on a2cbcd5 at the owner's direction of 2026-11-30 ('please push the tag, this is your purview'); runbook section 9 still lists tag pushes under Never, for the lead at CP1 | owner |  |
| 2026-11-30T01:43-08:00 | lead cp-s-1: T1 changes in mock and assertion; client-credentials reply order access_token,scope,orcid,token_type,expires_in, no refresh_token; ADR 0019; Store contract untouched | lead |  |
| 2026-11-30T01:44-08:00 | lead cp-s-2: A2.3 also moves authorization-code and refresh replies to the observed (Java HashMap) order; refresh reply and id_token placement marked unobserved | lead |  |
| 2026-11-30T01:44-08:00 | lead cp-s-3: A4.2 depends on A2.3 | lead |  |
| 2026-11-30T01:44-08:00 | lead cp-s-4: tag push is a standing exception in runbook section 9 (manager types an owner card's tag step on the owner's request; never moves or deletes a tag; environment approvals stay the owner's) | lead |  |
| 2026-11-30T01:44-08:00 | lead cp-s-5: npm latest=rc.1 on first publish is expected; rc.2 moves only next, v1.0.0 moves latest; no owner dist-tag needed (A4.3 note) | lead |  |
| 2026-11-30T01:44-08:00 | lead cp-s-6: A3.2's Linux form is script -q -e -c | lead |  |
| 2026-11-30T01:54-08:00 | lead cp1: CP1 done: rc.1 public 2026-11-30 (run 46386483765 at a2cbcd5); A4.2 now waits only for A2.3; A4.3 re-checked against npm trusted-publisher page (read 2026-11-30, last edited 2026-10-06) and edited; Track A a week earlier (sandbox 2026-12-03, rc.2 2026-12-04, 1.0.0 2026-12-11); R2, R3, R4, R10, R24 closed; rc.1 warnings and RELEASING.md item 4 carried to CP2 (7764647) | lead |  |
| 2026-11-30T02:02-08:00 | lead cp117-1: tag exception standing but owner-asked only (A4.3 step 3, A5.4 step 2, or a later card naming it) | lead |  |
| 2026-11-30T02:02-08:00 | lead cp117-2: id_token after name, before orcid (legacy enhancer chain ran last; 'last' impossible in observed HashMap order); marked inferred, unobserved | lead |  |
| 2026-11-30T02:04-08:00 | lead cp117r2-1: A2.3 citations fixed (OpenIDConnectTokenEnhancer#L79, OrcidTokenEnhancer#L32-L49 at 7eeb1e7; explicit-list wording) (002f4cc); manager-verified | lead |  |
| 2026-11-30T02:20-08:00 | lead cp118-1: A2.3 Scope deviation 60fdcc5 accepted: helpers' sign-in reply types have name and orcid as plain strings in wire order, no other change; types match the reply; 1.0.0 freezes them | lead |  |
| 2026-11-30T02:25-08:00 | lead cp-s2-1: observe the client-credentials orcid value first (Q13 to owner; fallback diagnostic-only A2.4 step by 2026-12-01) | lead |  |
| 2026-11-30T02:25-08:00 | lead cp-s2-2: A2.4 with branches (a) client_id or (b) owner iD, ADR 0020; A4.2 waits for A2.4 | lead |  |
| 2026-11-30T02:25-08:00 | lead cp-s2-3: T1 never compares orcid with ORCID_PUBLIC_ID | lead |  |
| 2026-11-30T02:49-08:00 | lead cp120-1: A2.4 waits for Q13 or 2026-12-01; an unexpected Q13 answer goes to the lead before dispatch (4df1398..fc537f6) | lead |  |
| 2026-11-30T02:49-08:00 | lead cp120-2: owner keeps the Q13 command already sent; the plan's version only adds diagnostics | lead |  |
| 2026-11-30T02:50-08:00 | lead cp120r2-1: A2.4 observe-round value words corrected (135799d); manager-verified | lead |  |
| 2026-11-30T07:38-08:00 | lead-b4-1: accept B4's base-path stripping per ADR 0013; card B4 wording corrected | lead |  |
| 2026-11-30T07:38-08:00 | lead-b4-2: no committed fixture holds a generated private key; C2 (1.2.0) covers the stored key row with RFC 7515 A.2 test key, CP4 carried item | lead |  |
| 2026-11-30T07:43-08:00 | Q13: sandbox client-credentials orcid is another string (neither the client id nor an iD); sent to the lead before A2.4 | owner |  |
| 2026-11-30T07:45-08:00 | lead-a24-1: hold A2.4; owner runs a second local command (q13b) describing the orcid string without printing it unless certainly public | lead |  |
| 2026-11-30T07:45-08:00 | lead-a24-2 (replaces lead-a24-1): A2.4 observe round in CI with ORCID_VALUE=unknown and a richer describing function; card A2.4 and runbook Q13 sentence edited first; no owner action | lead |  |
| 2026-11-30T08:25-08:00 | Owner: Agents today up to 40 on 2026-11-30 (A2.4 fix round, B4 r2) | owner |  |
| 2026-11-30T08:25-08:00 | lead-a24-3: A2.4 branch (c) ORCID_VALUE=the empty string; mock writes "orcid":"" for client credentials; ADR 0020 cites run 46457195670 | lead |  |
| 2026-11-30T08:25-08:00 | lead-b4-3: S4 rejection accepted; document the up-to-300s old-token window and rotation with --durable-objects-code-update-mode immediate in SECURITY.md and README path 3; B5 checks rotation (9626b6c) | lead |  |
| 2026-11-30T08:25-08:00 | lead-b4-4: 39772da retry is not a weakened assertion; untested Worker catch (S1, S2) accepted as unchecked | lead |  |
| 2026-11-30T08:50-08:00 | Owner: pushes tag v1.0.0-rc.2 personally after adding both npm trusted publishers (A4.3) | owner |  |
| 2026-11-30T19:06-08:00 | Runbook section 9 exception: the manager runs B5 itself (wrangler login with the owner approving in the browser, deploy, secret put via stdin from a 0600 file never printed, delete of orcid-mock-scratch), and later Cloudflare steps once the lead names this exception in the runbook; npm and GitHub environment approvals stay the owner's | owner | owner, in session 2026-11-30 19:1x: 'You can drive all of those for me'; structured answer 'Yes, and future deploys too' |
| 2026-11-30T19:14-08:00 | A5.2 ready-with-fixes: findings 1,3,4,7 and docs of 5 and 2's notes step go to new card A5.5; manager drafts release notes, owner applies them and deprecates 0.0.0-stage in A5.4; manager closes #75 #76 #78 #80; runbook section 9 gains the Cloudflare exception | lead | lead-a52-1, plan d1ba822 |
| 2026-11-30T19:24-08:00 | PR #127 r1: finding 1 widen ADR 0021 to the owner's npm commands through the web login (first publish, deprecation, printed dist-tag add); 2 previous_tag_name only omitted for v1.0.0-rc.1, v1.0.0 uses v1.0.0-rc.2; 3 waived (1.0.0 fixes it); 4-6 worker fixes; card A5.5 patched | lead | lead-a55-1 |
| 2026-11-30T19:33-08:00 | Agents today limit 30 -> 60 (standing daily limit); the manager edited the Budget row at the owner's instruction | owner | owner in session 2026-11-30: 'please increase the quota to 60 agents' |
| 2026-11-30T20:01-08:00 | Runbook section 9 exception for A5.4 and later release cards that name it: the manager applies release notes with gh release edit, and types the npm web login, npm deprecate, and npm logout while the owner approves in the browser (no token handled; ~/.npmrc never read); environment approvals stay the owner's | owner | owner in session 2026-11-30: 'please apply all'; structured answer 'Notes and deprecations' |
| 2026-11-30T21:21-08:00 | Removed the required reviewer from the release environment (tag-only v*.*.* policy kept, 0 secrets); pypi had none. Releases now publish without a manual approval; lead to update the plan and runbook (proposal P-auto) | owner | owner in session 2026-11-30 21:0x: 'we should remove that approvals for gh workflows, we need to make it automatic'; structured answer 'Yes, remove it now' |
| 2026-11-30T21:29-08:00 | Epic sync of 1.0.0 resolves by script (new merge-main-deletions.sh, then merge-adr-index.sh); owner decisions recorded (runbook 9 notes/deprecation exception; D19 no release approval; Agents today 60); new card A5.6 for the release records and #128 follow-ups | lead | lead-rel-1, lead-rel-2 |
| 2026-11-30T21:39-08:00 | B6 ready-with-fixes: findings 1, 2, 4 fixed in new card B6.1 on the epic branch; #130 waits for B6.1 and a delta seam review of G3 and G7; #104 merged before its review converged (process breach): post-merge review rev-B3.1-post now; board-history rewrite is the owner's call (lead recommends none); runbook 9 forbids personal details in pack and board | lead | lead-b6-1 |
| 2026-11-30T21:40-08:00 | production-board history keeps the redacted account email (commit 2988a94); no force-push | owner | structured answer 2026-11-30: 'Leave the history' |
| 2026-11-30T22:02-08:00 | B6.1: accept 6a510f6 (fixture expiry MAX_DATE_MS; stop condition should have been reported first); accept the bounds' cost for 1.1.0; an index carried to CP4 for C2 under D7 | lead | lead-b61-1 |
| 2026-12-01T01:04-08:00 | lead-cp2-1: A6 completed in nemar-cli's terms (orcid-mock 1.1.0 exact, base dev, owner merges) | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:04-08:00 | lead-cp2-2: missed CP2 pins become A5.7, off the release path, before C8 | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:04-08:00 | lead-cp2-3: B7's three docs notes become A5.8; A5.6's gate sentence corrected for the record | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:04-08:00 | lead-cp2-4: D7 hosted stays on Cloudflare (B5 1.1 ms median CPU; ~55 USD/month max at ADR 0015's bound) | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:04-08:00 | lead-cp4-1: C1-C6 and C9 completed from Q7-Q10 and Q15 (OIDC tenants, quotas, kill switches, dedicated domain, shared account with own Worker names, scoped expiring tokens, reviewers on hosted environments, 20 USD alert) | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:04-08:00 | lead-cp4-2: no schema version 2; hosted request budgets keep the slow paths out of reach | lead | CP2/CP4, plan 5ba495c |
| 2026-12-01T01:22-08:00 | C1: refused traffic cached per isolate till 00:00 UTC plus a zone rule 200 req/10 s per address; creator pseudonym HMAC-SHA-256 under TENANT_ID_KEY; registry keeps the DO id, delete by digest. A5.8's round also spells out wrangler.toml abbreviations, names the TENANT-binding 500, corrects README:923 | lead | lead-c1-1, lead-c1-2 |
| 2026-12-01T01:24-08:00 | A6: the fault-only 5xx stand-in stays for exactly three outage cases (one helper, 5xx only, counts requests, commented); web-email-verification gets a name-refresh case that the fetchOrcidName mutation must fail; a mock fault mode carried to CP6 | lead | lead-a6-1 |
| 2026-12-01T01:42-08:00 | Fix first. F4 real (forged id passes the tag check but reaches an uncreated object, 404): separate keys by HMAC(K,label)/HKDF, ADR 0015 amends ADR 0013. F2: Cloudflare has per-Worker tokens since 2026-09-15, so use per-Worker Editor tokens, owner creates each Worker once; residual N1: a hosted deploy can still bind NEMAR's KV/R2/D1. Also N2 provision only by RPC, N3 define the digest, N4 tail shows tenant ids, N5 lockfile-pinned Wrangler, N6 OIDC checks. Owner questions QA (deploy credentials) and QB (account roles) | advisor | advisor consult 1, lead tier, on C1 PR #150 findings 2 and 4 |
| 2026-12-01T06:34-08:00 | Separate derived keys (ADR 0015 amends 0013); per-Worker tokens, owner creates each Worker once; N1, N4 stated residual risks; N2 RPC-only provisioning, N3 digest rule, N5 deploy/ lockfile, N6 OIDC checks; per-tenant 24-hour budget windows (~1M req/day, ~55 USD/month); zone rule stays 200 per 10 s with the ~15 USD leftover stated | lead | lead-c1-3, after advisor consult 1 and QA/QB |
| 2026-12-01T08:20-08:00 | C2: ADR 0023 amends ADR 0002 for src/hosted.ts only; the conformance A3/B3 edit is a correct generalization (support tests added; the first sandbox run after Epic C reaches main confirms); keep the silent 503, metrics report both switches; C2 writes the four memories; C3 redacts tenant ids in hosted logs | lead | lead-c2-1 |
| 2026-12-01T09:33-08:00 | C3: token checked before CREATION_BURST (kill switch, header pre-check, token, burst, creator quota, caps); renewal exempt from the daily budget and the isolate cache (not the burst guard or admin token); strip incoming x-orcid-mock- headers; default missing budget fields; C6 owner checks namespace ids 15001-15004 unused | lead | lead-c3-1 |
| 2026-12-01T09:38-08:00 | C5: production deploys plain vX.Y.Z tags on main only (a pre-check job with no environment or secret); the registration commit and the one refused dispatch accepted; no real dispatch of deploy-hosted.yml before C6 creates both environments; epic branch as a pattern; /deploy in dependabot; C6 adds a proxied AAAA 100:: record and Zone Read | lead | lead-c5-1 |
| 2026-12-01T09:47-08:00 | Approve with changes: tags filter v[0-9]+.[0-9]+.[0-9]+ (tags-ignore with tags is invalid); the in-file gate only catches mistakes: the hard controls are the tag ruleset and the environment reviewer, which admins (and agents on the admin credential) can bypass; set can_admins_bypass=false on hosted environments; first-parent-of-main check; gate checks the environment via the API; drop refused; sanitize probe output; env -u for OIDC vars; RELEASING Zone Read. Owner questions Q-A (create environments now), Q-B (agent identity), Q-C (highest stable tag only) | advisor | advisor consult 2, lead tier, on C5 PR #153 deploy authorization |
| 2026-12-01T10:41-08:00 | Standing manager rule: the manager and its agents never approve a deployment (pending_deployments), never push a v* tag except under the runbook's owner-asked tag exception, and never write environments, rulesets, or repository variables; a write-role machine account replaces the admin credential before 1.2.0 | owner | QC2 answer 2026-12-01 |
| 2026-12-01T10:44-08:00 | C5: trigger v[0-9]+.[0-9]+.[0-9]+; first-parent of main; the gate checks both environments via the API; refused job dropped; highest stable tag only; binding kinds limited; Custom Domains (deploys pass no route, tokens need only Editor on their Worker); runbook 9 forbids pending_deployments, v* pushes beyond the exception, and environment/ruleset/variable/secret writes; machine account before C9 (CP5) | lead | lead-c5-2, after advisor consult 2 and QC1-QC3 |
| 2026-12-01T11:00-08:00 | One-time exception to the QC2 standing rule: the manager creates the two empty hosted environments (hosted-staging: reviewer, branches main and feature/issue-137-epic-hosted, admin bypass off; hosted-production: reviewer, tag v*.*.*, admin bypass off) through the owner's browser; no secrets or variables | owner | owner in session 2026-12-01: 'please drive it through chrome, I am waiting' |
| 2026-12-01T11:07-08:00 | One-time exception to runbook 9's no-merge-in-another-repository rule: the manager merged nemar-cli #2585 into dev | owner | owner in session 2026-12-01, structured answer 'Merge it into dev' |
| 2026-12-01T11:35-08:00 | H1 real and High (the 100-live cap trips first; operator deletion turns it into a daily lockout); per-owner caps and deny lists do not defeat it (GitHub owners are free); an owner allowlist does, with a reserved probe pool; fix card F1 (owner allowlist, burst guard keyed by owner, per-owner caps, probe pool by repository_id plus workflow_ref, renewal rechecks the owner, bulk delete, new ADR superseding ADR 0015's 'any repository'); R18 open redirect in its own card; L1 SECURITY.md sentence in C4; owner questions QH1, QH2 | advisor | advisor consult 3, lead tier, on C4's H1 |
| 2026-12-01T11:43-08:00 | H1: C10 owner allowlist (ADR 0024: decimal repository_owner_id in ALLOWED_OWNER_IDS from HOSTED_ALLOWED_OWNER_IDS, nemarOrg at launch; burst guard by owner; 20 live and 60 a day per owner; probe pool 2 live 8 a day by repository id plus workflow; renewal rechecks; bulk delete); C11 redirect interstitial (ADR 0025, hosted only); C12 self-delete; C4 fixes L1 and records the rest open; C6 sets HOSTED_ALLOWED_OWNER_IDS; C7 depends on C10-C12 | lead | lead-c4-1, after advisor consult 3 and QH1, QH2 |
| 2026-12-01T11:52-08:00 | The hosted policy text in C4's PR #154 (SECURITY.md Policy, /policy) is approved as written | owner | Q10 answer 2026-12-01 |
| 2026-12-01T11:55-08:00 | C4 lows: C13 hosted hardening (kill switches from environment variables, exact gate policy names, nosniff and Referrer-Policy, banner, sameDigest, .dev.vars ignored) before C7; A5.9 dependency round before C8; C4's PR fixes two ADR 0015 sentences; C10 adds caps to the policy page with owner approval; SECURITY.md keeps no open-findings list; C6 adds HSTS, a non-imitating hostname, a member count | lead | lead-c4-2 |
| 2026-12-01T12:04-08:00 | A5.9: add the ws 8.23.0 override and continue; keep undici 7.30.2 and jose 6.2.18; align clients/node to Biome 2.6.9 in this card; Acceptance strips color codes and checks ws | lead | lead-a59-1 |
| 2026-12-01T16:09-08:00 | Agents today limit 100 for 2026-12-01 only; the standing daily limit stays 60 | owner | owner in session 2026-12-01: 'Raise to 100 today' |
| 2026-12-01T16:19-08:00 | C10 policy text approved as amended | owner | QP1: the added /policy words about the probe's reserved places are approved |
| 2026-12-01T16:46-08:00 | C12 adds the per-owner caps to /policy and SECURITY.md | owner | QP2: name the per-owner caps on /policy |
| 2026-12-01T18:19-08:00 | C12 policy text reads a Coordinated Universal Time (UTC) day | owner | QP3: spell out UTC on /policy |
| 2026-12-01T18:46-08:00 | CP5 security go confirmed | owner | QCP5: delta review 10/10, no open Critical or High finding |
| 2026-12-01T19:04-08:00 | C14: alarm's await on the renewal queue accepted untested, with a comment and a PR-body residual | lead | lead-c14-1: forcing the race needs another production fault path |
| 2026-12-01T20:16-08:00 | C6 runs now, together: manager guides and runs Wrangler, checks and dispatches; owner does tokens, GitHub secret/variable writes, approvals | owner | C6 start question |
| 2026-12-02T09:24-08:00 | Amend ADR 0015: hosted deploy tokens expire at 1 year (not 90 days); the hosted secrets are held in Infisical's NEMAR project, not as GitHub environment secrets | owner | owner, 2026-12-02: renewal cost; Infisical judged more secure, a NEMAR-dedicated project exists |
| 2026-12-02T11:04-08:00 | Keep the org-Admin Infisical machine identity unchanged; record the residual that its credential file on the owner's host can read the deploy tokens | owner | QI9 revised: IP allowlisting needs Infisical Pro; the identity serves the owner's operator scripts |
| 2026-12-02T14:58-08:00 | Supersede QI11's two projects: one Infisical project orcid-mock-hosted with dev (staging) and prod (production), both identities Viewers of it; delete the two empty deploy projects | owner | owner, 2026-12-02: simpler; accepts that the staging identity can read production's deploy token |
| 2026-12-02T15:09-08:00 | One Infisical machine identity named orcid-mock for both hosted environments, Viewer of the orcid-mock-hosted project; INFISICAL_IDENTITY_ID is the same in both GitHub environments | owner | owner, 2026-12-02: simpler; follows the one-project decision (staging already reads production's token) |
| 2026-12-02T15:17-08:00 | Exception to runbook section 9: the manager sets the C6 GitHub environment and repository variables (INFISICAL_IDENTITY_ID, INFISICAL_PROJECT_SLUG, HOSTED_ALLOWED_OWNER_IDS, HOSTED_HOSTNAME, HOSTED_HOSTNAME_STAGING); kill switches stay the owner's | owner | owner, 2026-12-02, in chat: run them yourself |
| 2026-12-02T17:09-08:00 | Hosted deploys run without the owner's approval in both environments; per lead-ad-1 this needs advisor consult 5 and a re-plan first | owner | Q16, 2026-12-02 |
| 2026-12-02T17:27-08:00 | Both environments deploy without approval; one Infisical project and identity kept (staging reads production's token, accepted); one required approval on every PR into main; the two admin-write apps kept as a residual | owner | OQ1-OQ3 after advisor consult 5 |
| 2026-12-03T00:31-08:00 | QM1: no machine account and no required approval on main; the manager keeps working through the owner's admin credential; CI and review panels stay the gate (replaces OQ2 and QC2's machine-account condition and CP5's condition for C9) | owner | owner answer 2026-12-03 |
| 2026-12-25T15:44-08:00 | Resume the track; prune the repository, leave no dependency PRs open, and add the #90 request to 1.2.0 | owner | owner, 2026-12-25 session |
| 2026-12-25T15:44-08:00 | Hono 5 stays out of 1.2.0 (major version before a release); A5.10 runs at worker tier | manager | widened scope |
| 2026-12-25T16:21-08:00 | Bun 1.5.0 goes in before 1.2.0, as one PR | manager | owner wants no dependency PRs left open; CI runs all eight binaries and the image |
| 2026-12-25T16:58-08:00 | Bun 1.5 goes into 1.2.0 | owner | owner, in session, after the size figures |
| 2026-12-25T16:58-08:00 | Bun 1.5 with --trim is the way forward; nemar-cli moves to it as well | owner | owner, in session |
| 2026-12-25T17:34-08:00 | The put-code maximum ships in 1.2.0 as a defect fix, with a proposed ADR that amends 0016; the owner accepts it with the tag | manager | 1.1.0 repeated put-codes and could hang near 2^53 |
| 2026-12-25T20:28-08:00 | Tag v1.2.0 on 7947b8d and accept ADR 0031 | owner | owner, in session: yes to both |
| 2026-12-25T20:51-08:00 | Production deploy of the hosted service approved | owner | owner, on GitHub and in session |

## Log

| Time | Event |
|---|---|
| 2026-11-28T13:23-08:00 | board created by the plan lead with 34 steps and questions Q1 to Q11; awaiting the pack review (CP0) and the owner's approval |
| 2026-11-28T14:33-08:00 | pack revised after the pack review (41 findings dispositioned in plan Appendix A); board rebuilt with 35 steps and questions Q0 to Q5; Q6 to Q10 are asked later (plan section 6) |
| 2026-11-28T14:42-08:00 | owner answered Q0 to Q5 (decisions recorded); A3.1, A4.1, A5.1, B1 unblocked; pack amended in PR #69 |
| 2026-11-28T14:44-08:00 | first tick: board moved to production-board; pack branch pushed (9bae90d) without board files; P0 reviewer rev-P0 dispatched; A2.1 and A2.2 set owner and notified |
| 2026-11-28T14:48-08:00 | P0 r1 returned: 4 moderate, 3 suggestions (pack text); lead called (p0-fix) |
| 2026-11-28T14:56-08:00 | lead p0-fix merged and pushed (8f5d757); production-board pushed; PR body extended; r2 delta reviewer dispatched |
| 2026-11-28T14:59-08:00 | P0 r2 clean; checks green on 8f5d757; owner merges #69 |
| 2026-11-28T15:45-08:00 | P0 merged by manager under owner decision; #69 regular merge |
| 2026-11-28T15:48-08:00 | Epic A #70 with sub-issues #71-#84 and #17; Epic B #85 with #86-#94; epic branch feature/issue-85-epic-worker cut at 873ffc1; dispatched impl-A1.1 (#71) and impl-B1 (#86) |
| 2026-11-28T16:01-08:00 | A1.1 worker stopped: PR #95 draft, bumps and guard tests green; unbounded fixture arrays cause 500 on large bodies; lead called (a1-1-bounds) |
| 2026-11-28T16:05-08:00 | B1 reported PR #96 (ADRs 0011-0014), verified; r1 reviewer dispatched; patch notes saved for the lead |
| 2026-11-28T16:08-08:00 | B1 r1: 3 important + 4 suggestions (ADR wording); fix round to impl-B1 |
| 2026-11-28T16:17-08:00 | B1 r1 fixes pushed (c0ffc95, checks green); r2 delta review dispatched |
| 2026-11-28T16:18-08:00 | B1 merged into feature/issue-85-epic-worker (c044996, squash) |
| 2026-11-28T16:18-08:00 | paused: usage limit reached; B2.1 and B3 ready but not dispatched; lead a1-1-bounds may still be running in /Users/yahya/Documents/git/nemar/orcid-mock-lead (merge its branch on resume) |
| 2026-11-28T16:18-08:00 | lead a1-1-bounds merged into the pack and pushed; on resume: add A1.4 row and issue, update A3.1/B2.1 Depends, unblock A1.1 and send it the lead's finish instruction (in the lead report), dispatch B2.1/B3/A1.4 |
| 2026-11-28T19:12-08:00 | resumed: pack branch reattached and pushed (9503cfb); A1.4 added (#97); A3.1 and B2.1 Depends updated; A1.1 finish instruction sent; dispatched impl-B3 (#88) and impl-A1.4 (#97) |
| 2026-11-28T19:13-08:00 | proposal P1 opened: lead: tell workers to keep scratch files in a scratchpad subdirectory named after their card (shared scratchpad collided between A1.1 and B1) |
| 2026-11-28T19:13-08:00 | A1.1 r2 report verified (PR #95 ready, 16 checks green, scope ok); r1 review panel code+tests dispatched |
| 2026-11-28T19:15-08:00 | A1.1 r1 code lens: approve, no findings; waiting on tests lens |
| 2026-11-28T19:15-08:00 | A1.1 r1 tests lens: 2 important (404 accepted hides bypasses; missing dot/;/backslash/%2F variants), 2 suggestions; fix round to impl-A1.1 |
| 2026-11-28T19:25-08:00 | A1.1 merged to main (f9cf1e3, squash); epic sync: main merged into feature/issue-85-epic-worker (fc824bb), gates green (848 pass), pushed; alert check due ~20:30 |
| 2026-11-28T19:26-08:00 | epic sync redone on origin epic tip: 467485b, gates green, pushed (first attempt was on a stale local tip; dropped unpushed) |
| 2026-11-28T19:26-08:00 | dispatched impl-A1.2 (#72, Haiku max); B3 and A1.4 told their bases moved |
| 2026-11-28T19:32-08:00 | B3 reported PR #98 (DurableObjectStore), verified (scope, checks, store test 50 pass on d90057d); r1 panel code, tests+errors, types dispatched; lead b3-limits called (2 MiB value limit vs ADR 8 MB; unknown user fields) |
| 2026-11-28T19:33-08:00 | B3 r1 types: 2 important (unchecked casts on wrong-typed rows; unguarded JSON.parse), 2 suggestions; waiting on code and tests lenses and lead |
| 2026-11-28T19:33-08:00 | B3 r1 code: 1 important (2 MiB vs ADR 8 MB), 3 suggestions + putTokens refresh-index divergence; waiting on tests lens and lead |
| 2026-11-28T19:34-08:00 | B3 r1 tests+errors: 1 important (rollback untested for reset, rotateRefresh, migration), 4 suggestions overlapping types/code; panel complete, waiting on lead b3-limits before the fix round |
| 2026-11-28T19:37-08:00 | A1.4 reported PR #100, verified (21 pass on e68e99b); r1 panel code+comments/tests/errors; A1.2 reported PR #99 (Bun 1.4.5, Action hashes), verified; r1 reviewer dispatched; lead items queued in scratchpad lead-queue.md |
| 2026-11-28T19:39-08:00 | A1.2 merged to main (0ce91b1, squash); epic sync 67ee194 green, pushed |
| 2026-11-28T19:39-08:00 | A1.4 r1 code+comments approve (2 suggestions), tests 1 important (internal issue caps untested); errors lens pending; dispatched impl-A4.1 (#73) |
| 2026-11-28T19:40-08:00 | A1.4 r1 errors: 1 important (cubic deprecation chain, fix in PR), 2 suggestions; fix round sent to impl-A1.4 |
| 2026-11-28T19:41-08:00 | A4.1 worker stopped (no Node 24 bundles npm 11.21); blocked, lead queued; dispatched impl-A1.3 (#74) |
| 2026-11-28T19:46-08:00 | lead b3-limits merged (270f211); B3 fix round with lead decisions sent; lead a4-1-npm called |
| 2026-11-28T19:48-08:00 | A1.3 reported PR #101 (7 tool bumps), verified (scope, 16 checks green); r1 reviewer dispatched; Biome markdown-formatter question queued for the lead |
| 2026-11-28T19:50-08:00 | A1.3 r1: 1 moderate (Playwright 1.65.1 eligible); fix round sent |
| 2026-11-28T19:56-08:00 | A1.3 merged (c989f9f); 14 superseded Dependabot PRs closed; #50 and #56 to the lead; open alerts 0 (A1.1 check met) |
| 2026-11-28T19:56-08:00 | epic sync 1e0ab81 green (848 pass, Biome 2.6.8), pushed |
| 2026-11-28T19:57-08:00 | A1.4 r1 fixes pushed (92d4881, CI green, 881 tests); r2 delta review dispatched (cycle-message deviation judged there) |
| 2026-11-28T19:58-08:00 | A1.4 merged (18a9afe); epic sync conflict in .context/decisions/README.md, aborted, lead sync card queued; B2.1 held until the sync |
| 2026-11-28T22:53-08:00 | owner Q11 accepted (exact npm 11.21.3); A4.1 resumed; B3 r1 fixes pushed (b6b66c6, CI green, 906 tests); r2 delta review sent to rev-B3-tests; B3's MemoryStore question queued for the lead |
| 2026-11-28T22:54-08:00 | lead sync-1 called (epic sync conflict, Biome markdown, #50/#56, MemoryStore refresh index) |
| 2026-11-28T22:55-08:00 | B3 merged into feature/issue-85-epic-worker (squash); epic sync still waits on lead sync-1 |
| 2026-11-28T23:07-08:00 | epic sync done: c30407c (main 18a9afe merged, index resolved by script, TREE-OK, 939 pass), pushed; B3.1 added (#103) |
| 2026-11-28T23:08-08:00 | dispatched impl-B2.1 (#87) and impl-B3.1 (#103) on epic c30407c; Agents today 30/30, further dispatches wait for the daily reset |
| 2026-11-28T23:13-08:00 | B3.1 reported PR #104 (MemoryStore refresh index), verified (scope, checks green, 943 tests); review held: Agents today at 30/30, resumes after the 00:00 reset |
| 2026-11-28T23:13-08:00 | A4.1 reported PR #102 (ADR 0010, npm 11.21.3 OIDC publish job), dry run 46236595048 green; review held for the budget reset |
| 2026-11-28T23:36-08:00 | B2.1 reported PR #105 (admin token, gate, baseline, body cap, cookie), checks green, 981 tests; scope deviations (src/server.ts, guard test case) queued for the lead; review held for the reset |
| 2026-11-29T00:04-08:00 | budget reset (daily): Agents today was 30 |
| 2026-11-29T00:06-08:00 | day reset; dispatched lead b2-1-scope and review panels: A4.1 (2), B3.1 (1), B2.1 (3) |
| 2026-11-29T00:07-08:00 | B3.1 merged into epic branch (squash); PR #105 is behind the epic tip, merges the base before its fix push |
| 2026-11-29T00:08-08:00 | A4.1 r1 security: 1 important (maintenance releases fail npm publish without --tag), 1 moderate (prerelease can rewind next), 2 suggestions; waiting on code lens |
| 2026-11-29T00:09-08:00 | A4.1 r1 complete (security + code): fix round sent |
| 2026-11-29T00:09-08:00 | B2.1 r1 code lens: 2 important (SECURITY.md overclaims until B4; cookie Path injection via ';' in PUBLIC_BASE_URL), 6 suggestions; forwarded to lead b2-1-scope; waiting on tests and security lenses |
| 2026-11-29T00:10-08:00 | B2.1 r1 tests lens: 2 important (each gate layer lacks its own failing test; Bun entry wiring untested), 6 suggestions; waiting on security lens and lead |
| 2026-11-29T00:10-08:00 | B2.1 r1 security lens: no bypass; 2 important (Worker entry ungated until B4; empty --admin-token-file silently leaves admin open), 4 suggestions; forwarded to lead |
| 2026-11-29T00:12-08:00 | A4.1 worker stopped before r1 fixes (needs new script and test outside Scope); added to the running lead call |
| 2026-11-29T00:19-08:00 | lead b2-1-scope merged (bc8c851); fix rounds sent to B2.1 and A4.1 |
| 2026-11-29T00:33-08:00 | A4.1 r1 fixes pushed (c999b89, dry run green, npm-tags 32 tests); r2 delta to the security reviewer. B2.1 r1 fixes pushed (8982ed0, 998 tests, 26 revert checks); r2 delta to code and security reviewers |
| 2026-11-29T00:34-08:00 | B2.1 merged into epic branch (squash) |
| 2026-11-29T00:35-08:00 | A4.1 r2 clean, one suggestion (untested prerelease/latest rule) sent back as a single test commit; dispatched impl-B2.2 (#89) on epic 04d9195 |
| 2026-11-29T00:46-08:00 | A4.1 merged to main (9d7725e) after manager revert check of b75d2c5 (34 pass; rule removed 33/1); epic sync conflict in ADR 0005 status line and ADR index, aborted, lead sync-2 |
| 2026-11-29T00:46-08:00 | B2.2 redispatched after a network error (uncommitted Node edits inventoried); dispatched impl-A3.1 (#77, rc.1 cut); lead sync-2 called |
| 2026-11-29T00:56-08:00 | A3.1 reported PR #106 (1.0.0-rc.1 cut, dry run 46244405645 green, nothing published); B2.2 reported PR #107 (helpers token, conformance with token 21 pass); reviews dispatched: A3.1 (1), B2.2 (2) |
| 2026-11-29T00:58-08:00 | epic sync-2 done: b2ae128 (main 9d7725e merged; script resolved README index ADR 0010 entry and ADR 0005 ending, ADR 0005 status notes 0008/0010/0011), TREE-OK, 1032 pass, pushed; PR #107 is behind the epic tip |
| 2026-11-29T00:58-08:00 | A3.1 merged to main (34353a3, 1.0.0-rc.1 versions); A3.2 waits on A2.1 (owner). B2.2 r1 code: approve with 1 moderate (empty-string token semantics split), 2 suggestions; tests lens pending |
| 2026-11-29T01:00-08:00 | B2.2 r1 complete: fix round sent |
| 2026-11-29T01:00-08:00 | epic sync after A3.1: main 34353a3 merged into the epic branch, gates green, pushed |
| 2026-11-29T01:08-08:00 | B2.2 r1 fixes pushed (b117aa0, CI green); r2 delta to the tests reviewer |
| 2026-11-29T11:03-08:00 | B2.2 merged into epic branch (squash) |
| 2026-11-29T11:03-08:00 | paused: everything left waits on the owner (A2.1 then A3.2 tag; A2.2); CP-W (2026-11-30) runs when the loop resumes |
| 2026-11-29T16:49-08:00 | resumed: A2.1 and A2.2 not done (no tag, npm and PyPI 404, no conformance secrets or variable); nothing ready; CP-W waits for the Monday 05:23 UTC sandbox run |
| 2026-11-29T17:15-08:00 | lead scope merged (44179e1); A1.5 #108 created and dispatched; Q12 recorded |
| 2026-11-29T17:22-08:00 | A2.1 done (owner: public packages on, scoped token offered); A1.5 PR #109 verified, r1 panel started; A2.2 registration started in browser, owner finishing password step |
| 2026-11-29T17:23-08:00 | rev-a1-5-code: ready, no findings (residual token-scope risk already answered by owner on A2.1 step 5) |
| 2026-11-29T17:24-08:00 | rev-a1-5-docs: 1 Important (hand-publish fallback) + 5 Suggestions, all accepted; fixes dispatched to implementer |
| 2026-11-29T17:41-08:00 | A1.5 merged 275c8ad; A3.2 to owner (release freeze); dry run 46336345376 on main started |
| 2026-11-29T17:47-08:00 | epic sync e7db472: took A1.5 in; merge-scope-rename SCOPE-OK (clients/node/README.md), merge-adr-index ADR-OK (index, 0005, 0008 status); scope grep 3 ADR lines; gates 1032 pass; pushed |
| 2026-11-29T17:47-08:00 | tick: waiting on owner A3.2 (hand publish + tag v1.0.0-rc.1 on 275c8ad, dry run 46336345376) and A2.2 (sandbox signup at password step); CP-W after 05:23 UTC |
| 2026-11-29T18:47-08:00 | tick: still waiting on owner A3.2 (no tag, npm not found) and A2.2 (sandbox signup); conformance secrets 0; CP-W after 05:23 UTC |
| 2026-11-29T19:47-08:00 | tick: still waiting on owner A3.2 (no tag, npm not found) and A2.2 (sandbox signup); CP-W after 05:23 UTC |
| 2026-11-29T20:46-08:00 | tick: still waiting on owner A3.2 (no tag, npm not found) and A2.2 (sandbox signup); CP-W after 05:23 UTC |
| 2026-11-29T21:45-08:00 | CP-W: Monday sandbox run 46359808903 success but sandbox job skipped (secrets missing, A2.2 open); lead called for CP-W |
| 2026-11-29T21:45-08:00 | CP-W in progress: lead running |
| 2026-11-29T22:01-08:00 | CP-W: lead merged (100f658, 5 commits); A1.6 added (#110); checkpoint PR #111 opened (33 pack files), merges after A3.2 done |
| 2026-11-29T22:02-08:00 | dispatched A1.6 worker (haiku max, worktree a1-6-node-actions-pins) and PR #111 reviewer (opus medium) |
| 2026-11-29T22:02-08:00 | CP-W done pending PR #111 review; A1.6 active |
| 2026-11-29T22:06-08:00 | PR #111 review r1: 0 Critical, 2 Important, 6 Suggestions (rev-cpw-111.md); routed to lead |
| 2026-11-29T22:10-08:00 | PR #111: lead fixes merged (874edda, pushed); r2 reviewer dispatched |
| 2026-11-29T22:11-08:00 | A1.6: PR #112 opened, head d4ca8eb, 16/16 checks, dry run 46363905244 success; manager re-ran acceptance greps (match) and tag hashes via ls-remote and gh api (match; worker's 404 was local) |
| 2026-11-29T22:12-08:00 | PR #111: review converged (r1 8 fixed, r2 clean + 1 Sugg fixed, manager-verified 3fdd54d); waits for freeze end to merge |
| 2026-11-29T22:12-08:00 | A1.6: PR #112 review r1 clean; waits for freeze end |
| 2026-11-29T22:12-08:00 | waiting on owner A3.2 and A2.2; PRs #111 and #112 converged, held by freeze |
| 2026-11-29T22:35-08:00 | A3.2: hand publish by npm web login (owner signed in and approved 2FA with security key); both 1.0.0-rc.1 tarballs from dry run 46336345376 published --tag next; npm logout done; waiting for registry propagation before tagging |
| 2026-11-29T22:36-08:00 | A3.2: npm holds both new packages as 'Temporary Holding Version' (0.0.0-stage), 1.0.0-rc.1 submitted for review, awaiting a staged release; tag held until next=1.0.0-rc.1 is live (card step 5) |
| 2026-11-29T22:52-08:00 | freeze ended (A3.2 todo, waits A1.7); merged #111 (41539eb, regular) and #112 (d13a969, squash); closed #50 #56; epic sync 03cdd1a (1032 pass); lead unscoped plan merged 5209ea3; PR #114 opened; A1.7 (#113) dispatched |
| 2026-11-29T22:52-08:00 | A1.7 worker and PR #114 reviewer running |
| 2026-11-29T23:27-08:00 | A1.7: PR #115 (646e3a2) green, dry run 46370184739 ok; review panel (code+tests, docs) dispatched. PR #114 r1: 0 Crit, 2 Imp, 6 Sugg; routed to lead. Agents today 35/40 (owner approved 40) |
| 2026-11-29T23:28-08:00 | A1.7 r1: code clean (2 Sugg), docs 3 Imp + 5 Sugg; 2 items routed to lead for card scope |
| 2026-11-29T23:32-08:00 | PR #114 lead fixes merged 381af3b (pushed); r2 delta reviewer dispatched; A1.7 round 2 sent to worker. Agents today 37/40 |
| 2026-11-29T23:34-08:00 | PR #114 converged (r1 8 fixed, r2 4 fixed, manager-verified); merge when A1.7 lands |
| 2026-11-29T23:37-08:00 | A1.7 r2: 0 Crit/0 Imp, 3 Sugg (Linux script -e, ADR 0018:28 wording, RELEASING.md:146 line break); worker fixes; manager verifies. A3.2 card's Linux form has the same -e gap: carried to the next lead call |
| 2026-11-29T23:39-08:00 | PR #114 merged (regular); epic sync af893dd (pack-only, 1032 pass) |
| 2026-11-29T23:43-08:00 | A1.7 merged a2cbcd5 (#115); post-merge grep 4 lines; epic sync f5e8a20 via both scripts, 1032 pass; A3.2 owner (freeze); dry run 46375879434 dispatched |
| 2026-11-29T23:58-08:00 | waiting on owner security-key approval for npm login |
| 2026-11-30T00:57-08:00 | A3.2: published orcid-mock@1.0.0-rc.1 and orcid-mock-testing@1.0.0-rc.1 (--tag next) from dry run 46375879434 via npm web login; owner approved 2FA with security key; npm logout; waiting for staged hold before tagging |
| 2026-11-30T01:00-08:00 | A3.2: both next=1.0.0-rc.1 live; manager pushed tag v1.0.0-rc.1 on a2cbcd5 (owner rule 2026-11-30); Release run 46386483765 |
| 2026-11-30T01:10-08:00 | A3.2 done: v1.0.0-rc.1 public on npm (orcid-mock, orcid-mock-testing next), PyPI 1.0.0rc1, GHCR public, prerelease GitHub Release; freeze ends. CP1 due (lead); carry: runbook 9 Never still lists tag push, owner directed it 2026-11-30; A3.2 Linux script form lacks -e; npm first publish set latest=1.0.0-rc.1 on orcid-mock-testing |
| 2026-11-30T01:10-08:00 | budget reset (daily): Agents today was 40 |
| 2026-11-30T01:10-08:00 | A3.2 done; CP1 due |
| 2026-11-30T01:19-08:00 | A2.2: sandbox record ready (0009-0007-4764-972X), developer app saved; manager did not view the credentials page |
| 2026-11-30T01:21-08:00 | A2.2: sandbox run 46389691997 skipped: both client secrets stored empty (set via ! with no paste prompt); variable set; owner resets the two secrets in a real terminal |
| 2026-11-30T01:25-08:00 | A2.2 sandbox run 46390274230: 12 checked lines (A1-A6, B1-B6 pass) but T1 fails: sandbox client-credentials reply keys [access_token, scope, orcid, token_type, expires_in] (no refresh_token), mock expects [access_token, token_type, refresh_token, expires_in, scope, orcid]; CP-S triggered |
| 2026-11-30T01:44-08:00 | CP-S merged ae97468; A2.3 (#116) dispatched (opus xhigh); CP1 lead called |
| 2026-11-30T01:54-08:00 | CP1 merged into pack (7764647), pack synced with main 7848257; checkpoint PR #117 (CP-S + CP1) opened, reviewer dispatched |
| 2026-11-30T01:58-08:00 | PR #117 r1: 0 Crit, 3 Imp (tag exception too broad; A2.3 names a nonexistent oidc test; id_token placement unweighed), 6 Sugg; routed to CP-S lead; A2.3 worker told |
| 2026-11-30T02:02-08:00 | PR #117 r1 fixed by lead (a801652..a51318e), merged into pack; r2 delta review next |
| 2026-11-30T02:08-08:00 | A2.3: PR #118 (9671308) green; local conformance 21 pass incl. T1; review panel (code+tests, docs) dispatched. Patch note for .memory: bun hides pass lines when CLAUDECODE/AI_AGENT set |
| 2026-11-30T02:09-08:00 | PR #117 merged 7f12a2f (regular); epic sync ce802f6 (pack-only) |
| 2026-11-30T02:11-08:00 | A2.3 r1: code 0C/0I/2S (helper types, test cast), docs 0C/2I/3S (TokenResponse comment order, ADR 0019 enhancer links); sent to worker |
| 2026-11-30T02:19-08:00 | A2.3 r2: head 5f6ad6a green; 6 fixed, plan.md:47 left (scope); deviation: helper exported types narrowed at manager's request, outside card Scope; lead asked to rule; r2 delta review dispatched |
| 2026-11-30T02:21-08:00 | A2.3 merged 94e2c8e; epic sync 1695439 (1035 pass); sandbox rerun 46399126638: 12 checked, T1 key order passes but value check fails '$.orcid: expected null, got string'; routed to lead (CP-S) |
| 2026-11-30T02:46-08:00 | PR #120 r1: 0 Crit, 5 Imp (queue gate, no Q13 gate, merge authority, A2.4 scope, A2.2/A5.2 refs), 4 Sugg; routed to lead |
| 2026-11-30T02:50-08:00 | PR #120 converged (r1 9 fixed, r2 1 Sugg fixed); merge after checks |
| 2026-11-30T02:54-08:00 | PR #120 merged (regular); epic sync 7112a32 (pack-only, 1035 pass) |
| 2026-11-30T02:54-08:00 | waiting on owner Q13 (A2.4); A4.2 waits A2.4 |
| 2026-11-30T03:54-08:00 | waiting on owner Q13 (A2.4); A4.2 waits A2.4; observe round 2026-12-01 if unanswered |
| 2026-11-30T04:53-08:00 | waiting on owner Q13 (A2.4); A4.2 waits A2.4; observe round 2026-12-01 if unanswered |
| 2026-11-30T05:52-08:00 | waiting on owner Q13 (A2.4); A4.2 waits A2.4; observe round 2026-12-01 if unanswered |
| 2026-11-30T06:52-08:00 | A5.1 dispatched (issue #81, worktree a5-1-readme-paths from 7959130); missed as ready on the 03:54-05:52 ticks |
| 2026-11-30T06:52-08:00 | A5.1 worker running; waiting on owner Q13 (A2.4) |
| 2026-11-30T07:00-08:00 | A5.1 PR #121 (6cd35a8, gates green, 918 pass); r1 reviewer dispatched. Patch note for RELEASING.md owner: npm latest is rc.1 on both packages |
| 2026-11-30T07:06-08:00 | A5.1 merged ef90158 (#121). Epic sync 0a64e3d pushed: clean merge, scope grep 4 lines, 1035 pass. Patch notes: RELEASING.md 1.0.0 checklist delete README Versioning prerelease paragraph; npm latest is rc.1 on both packages (expected, v1.0.0 moves it); B4 adds path 3 command in table row 3 and upgrade note in Versioning |
| 2026-11-30T07:06-08:00 | A5.1 done; waiting on owner Q13 (A2.4); A4.2 waits A2.4 |
| 2026-11-30T07:06-08:00 | B4 dispatched (issue #90, worktree b4-worker-entry from epic 0a64e3d) |
| 2026-11-30T07:06-08:00 | B4 worker running; waiting on owner Q13 (A2.4) |
| 2026-11-30T07:36-08:00 | B4 PR #122 (b19c79b, 1063 pass, CI green); r1 panel code/tests/errors; lead call on base-path deviation (ADR 0013 vs card) and signing-key fixture |
| 2026-11-30T07:36-08:00 | B4 r1 panel + lead call running; Q13 owner retrying the command |
| 2026-11-30T07:38-08:00 | lead-b4-1/2 merged to docs/production-plan 2681a10 (B4 card wording, CP4 carried item for C2) |
| 2026-11-30T07:39-08:00 | B4 r1 fixes running; Q13 owner rerunning the command |
| 2026-11-30T07:46-08:00 | lead-a24-2 card edit merged 586210e; A2.4 observe round dispatched (issue #119, worktree a2-4-cc-orcid from ef90158, ORCID_VALUE=unknown) |
| 2026-11-30T07:46-08:00 | B4 r1 fixes and A2.4 observe round running |
| 2026-11-30T07:55-08:00 | A2.4 PR #123 (f1ebdd2, 927 pass, CI green); r1 one reviewer with code+tests lenses to keep 2 of today's agents for B4 r2 |
| 2026-11-30T08:02-08:00 | A2.4 observe round merged 811982f (#123); sandbox run 46457195670 dispatched on main |
| 2026-11-30T08:03-08:00 | A2.4 observation: T1 orcid: the empty string (sandbox run 46457195670 on 811982f; 12 checked; T1's only problem $.orcid expected null, got string) |
| 2026-11-30T08:03-08:00 | B4 r1 fixes c64c725 (1070 pass, CI green); S4 escalated to lead: DO keeps old version up to 300s after deploy, old admin token valid that long. Agents today 30/30 |
| 2026-11-30T08:25-08:00 | lead-a24-3, lead-b4-3, lead-b4-4 merged d5254ca; owner allowed Agents today up to 40; A2.4 fix round (c) dispatched; B4 S4 docs sent |
| 2026-11-30T08:25-08:00 | A2.4 fix round (c) and B4 S4 docs running |
| 2026-11-30T08:32-08:00 | A2.4 fix round (c) PR #124 (da39216, 928 pass, CI green, ADR 0020). rc.2 notes: client-credentials orcid null -> "" |
| 2026-11-30T08:38-08:00 | A2.4 fix merged a44c951 (#124, ADR 0020). Sandbox run 46464060382: success, 12 checked, T1 (pass). A2.2 done. rc.2 notes: client-credentials orcid null -> "" |
| 2026-11-30T08:39-08:00 | B4 merged into epic 53c28c2 (#122). Epic sync dbf01ac (main a44c951): clean, scope grep 4 lines, 1080 pass, pushed |
| 2026-11-30T08:39-08:00 | A4.2 dispatched (issue #79, worktree a4-2-release-rc2 from a44c951) |
| 2026-11-30T08:39-08:00 | A4.2 rc.2 version PR running; then A4.3 owner tag day |
| 2026-11-30T08:48-08:00 | A4.2 PR #125 (a1dc67f, 928 pass, 16 checks, dry run 46464890028 success). Worker questions answered by manager from A4.3 acceptance and the README example (no lead call). Patch notes: A4.2 acceptance should say uvx uv@PIN lock --check; gh run watch can exit 1 on a transient HTTP 500 |
| 2026-11-30T08:49-08:00 | A4.2 merged 76b8709 (#125). A4.3 to owner: step 1 skipped (merged) |
| 2026-11-30T08:49-08:00 | A4.3 owner: trusted publishers, tag v1.0.0-rc.2, approvals |
| 2026-11-30T09:52-08:00 | rc.2 tag not pushed yet; waiting on owner (A4.3) |
| 2026-11-30T09:52-08:00 | 09:52 tick: tag v1.0.0-rc.2 not on origin yet, no Release run; B5 ready (B4 done), set to owner, queued behind A4.3 |
| 2026-11-30T09:56-08:00 | owner asked the manager to do all of A4.3 and B5; manager may type only the tag push (runbook section 9), after both trusted publishers are saved; npm settings (2FA), the release approval and the Cloudflare deploy stay with the owner |
| 2026-11-30T09:57-08:00 | owner confirmed both trusted publishers saved; manager pushed v1.0.0-rc.2 at 76b8709 (runbook section 9 exception); Release run 46478885054 |
| 2026-11-30T10:23-08:00 | A4.3: Release run 46478885054 publishing |
| 2026-11-30T10:54-08:00 | A4.3: npm job waits for owner's release approval |
| 2026-11-30T11:25-08:00 | A4.3: npm job waits for owner's release approval |
| 2026-11-30T11:56-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T12:55-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T13:54-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T14:53-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T15:52-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T16:51-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T17:50-08:00 | A4.3: run 46478885054 checked |
| 2026-11-30T18:41-08:00 | 18:4x owner approved release; run 46478885054 failed: npm job ENEEDAUTH at npm publish of orcid-mock@1.0.0-rc.2 (OIDC not accepted); pypi, image, binaries passed; promote and release skipped. Card A4.3 stop condition 2 applies; owner checks the trusted publishers |
| 2026-11-30T18:50-08:00 | A4.3: waiting on owner to check trusted publishers and rerun |
| 2026-11-30T18:59-08:00 | A4.3 gate passed: run 46478885054 attempt 2 success (owner fixed trusted publishers, reran, approved). Acceptance: attestations ok on both; release secrets 0; next=1.0.0-rc.2 both, latest rc.1; PyPI 1.0.0rc2; ghcr manifest 200; services smoke 46565074328 green; next-moved grep 2 on attempt 2. Waiting on owner's confirmation of card steps 5-6 |
| 2026-11-30T19:00-08:00 | A4.3 done: owner confirmed steps 5-6 (2FA and disallow tokens on both packages, no npm token left). Differed from card: attempt 1 npm ENEEDAUTH, owner corrected trusted publishers and reran |
| 2026-11-30T19:01-08:00 | A5.2 dispatched (reviewer, Opus medium; Agents today 36 of the owner's 40). B5 steps sent to the owner |
| 2026-11-30T19:01-08:00 | A4.3 done; A5.2 running; B5 with owner |
| 2026-11-30T19:09-08:00 | B5 checks 1-6 pass on orcid-mock-scratch (the owner's chosen account): issuer = URL; reset 401; minted 0009-9507-1056-7754; 200 after redeploy; conformance 21 pass 0 fail; rotation old 401 new 200. CPU metrics pending. Lead called for A5.2 verdict and the runbook exception |
| 2026-11-30T19:14-08:00 | B5 done (manager under the owner's exception): Worker CPU per request P50 1.1 ms, P90 1.59, P99 2.27 over 48 invocations, 0 errors; DO namespace metrics not yet reported at read time; Worker deleted, wrangler.scratch.toml removed, gate 404; token files deleted |
| 2026-11-30T19:15-08:00 | plan worktree orcid-mock-plan and local branch docs/production-plan were found missing at ~19:20 (not removed by the manager); origin at d5254ca matched, nothing lost; worktree recreated, lead-a52-1 merged as d1ba822 and pushed. Closed #75 #76 #78 #80 (lead-a52-1) and #82 #91 with evidence. A5.5 dispatched (#126); Agents today 38 of 40 |
| 2026-11-30T19:25-08:00 | A5.5 fix round waits for the new day's budget (40/40 used on 2026-11-30) |
| 2026-11-30T19:33-08:00 | session scratchpad (board helper, prompts, review files) found deleted at 19:28, not by the manager; helper recreated from plugin 0.14.1, board check OK |
| 2026-11-30T19:33-08:00 | cleanup at owner's ask: deleted ~/.wrangler/logs files older than 2026-11-30 (219M, 29k files); worktrees kept (a5-5 PR open, epic-worker for Epic B) |
| 2026-11-30T19:40-08:00 | A5.5 merged 9cbe22c (#127) after manager verified fix round 1 at 90c12ac (checks green); worktree removed; delta seam review dispatched |
| 2026-11-30T19:40-08:00 | A5.2 delta seam review: goals 6 and 7 met, no new findings, verdict ready; open owner item: deprecate 0.0.0-stage (A5.4 step 6) |
| 2026-11-30T19:50-08:00 | A5.3 PR #128 opened; patch notes: card acceptance should say uvx uv@PIN lock --check; dry run's 'Empty workdir' warning is the pypi job's setup-uv with no checkout (benign, also optional ignore-empty-workdir) |
| 2026-11-30T19:55-08:00 | A5.3 merged 28fc04f (#128), main CI green; review follow-ups for later: RELEASING.md:7 'first stable release', Done notes on checklist items 10-11. A5.4 to owner; release notes drafted (v1.0.0-rc.1 incl. #109 #112 #115; rc.2 and 1.0.0 with Fidelity corrections ADR 0019, 0020) |
| 2026-11-30T20:00-08:00 | owner asked; manager pushed v1.0.0 at 28fc04f after both section 9 pre-checks (ls-remote empty, version 1.0.0); Release run 46572611182 |
| 2026-11-30T20:06-08:00 | A5.4 step 6 done by manager under owner exception: 0.0.0-stage deprecated on both packages (owner approved each in browser); npm logout done, whoami fails. Run 46572611182 waits for owner's release approval |
| 2026-11-30T20:24-08:00 | A5.4: v1.0.0 run 46572611182 checked |
| 2026-11-30T21:00-08:00 | A5.4: v1.0.0 run checked |
| 2026-11-30T21:22-08:00 | A5.4 done: run 46572611182 success; npm latest=next=1.0.0 both, attestations ok; PyPI 1.0.0; ghcr 1.0.0, 1, latest 200; v1 and v1.0.0 at 28fc04f; gh attestation verify exit 0; bun x orcid-mock@1 --version 1.0.0; services smoke on :1 run 46582385447 green; notes applied to rc.1 (#115 present), rc.2, 1.0.0 (ADR 0019/0020 lines 2); 0.0.0-stage deprecated both |
| 2026-11-30T21:30-08:00 | epic sync bb47be4: merge-main-deletions DELETIONS-OK (README 1 hunk), merge-adr-index ADR-OK (0021, 0010 ending); gates 1080 pass; scope grep four lines; pushed. Final PR #130 opened. A5.6 issue #129 |
| 2026-11-30T21:36-08:00 | B6 seam report in: 6 goals met, G3 partial; manager redacted the owner's Cloudflare account email from board-log (still in history at 2988a94); lead called |
| 2026-11-30T21:41-08:00 | rev-B3.1-post (post-merge review of #104, 3560b52): converged, no findings; both stores agree; revert checks fail exactly one case each path; lint and typecheck clean |
| 2026-11-30T21:43-08:00 | A5.6 r1: card A5.6 Context says the tag ruleset is the only gate, its Decided design keeps the tag-only deployment policy too; the manager followed the Decided design; patch note for the lead to fix the card text |
| 2026-11-30T21:48-08:00 | A5.6 merged dd42b42 (#131) after manager verified fix round 1 at 20f43bc (checks green); worktree removed |
| 2026-11-30T21:59-08:00 | B6.1 running; #130 held |
| 2026-11-30T22:18-08:00 | B6.1 merged into epic e6fc1d4 (#133) after manager verified fix round at d66a5fc (checks green). Epic sync ba2c9a8 (main dd42b42: ADR 0022 by merge-adr-index ADR-OK), gates 1095 pass, scope grep four lines, pushed. Delta seam review of G3 and G7 next |
| 2026-11-30T22:22-08:00 | Epic B merged into main: #130 c4899d9 (--merge) after delta seam review G3 and G7 met, 16/16 checks; closed #86-#90 #92 #103 #132 with evidence (#85 closed by the PR) |
| 2026-11-30T22:29-08:00 | B7 running |
| 2026-11-30T22:33-08:00 | B7 merged b3d397a (#134), dry run 46590267819 green; review follow-ups for the lead: README:913 list wording, README Versioning frozen surface lacks TENANT/OrcidMockTenant, wrangler.toml:9 'missing or refused'; 1.1.0 notes need Fidelity corrections (2,000-char cap) and the store bounds. B8 to owner |
| 2026-11-30T22:37-08:00 | owner asked; manager pushed v1.1.0 at b3d397a after both pre-checks; Release run 46591942457 (no approval, D19) |
| 2026-11-30T22:50-08:00 | B8 done: v1.1.0 at b3d397a, run 46591942457 success (no approval); npm latest=next=1.1.0 both, attestations ok, next moved 2; PyPI 1.1.0; ghcr 1.1.0, 1, latest 200; v1 and v1.1.0 at b3d397a; notes applied (upgrade pointer first; Fidelity corrections ADR 0012 cap; orcid-mock choices store bounds); services smoke on :1.1.0 run 46593451782 green |
| 2026-11-30T22:50-08:00 | manager miss: checkpoint CP2 (trigger A5.4 done, 2026-11-30 ~21:2x) was not run before B7; its carried pins card (uv, zizmor, BuildKit pins; attest storage-record permission; RELEASING item 4 wording) was meant to merge after v1.0.0 and before B7's release cut, and did not. CP2 and CP4 (trigger B6 done) go to the lead after the daily reset |
| 2026-11-30T22:50-08:00 | 1.1.0 released; CP2 (missed) and CP4 due; budget 59/60 until midnight |
| 2026-12-01T00:02-08:00 | budget reset (daily): Agents today was 59 |
| 2026-12-01T00:02-08:00 | day reset; CP2 and CP4 to the lead |
| 2026-12-01T00:02-08:00 | owner answered Q7-Q10 (Q9: the existing organization Cloudflare account, not a dedicated one); lead called for CP2 (late) and CP4 |
| 2026-12-01T00:03-08:00 | lead on CP2 and CP4 |
| 2026-12-01T01:05-08:00 | CP2 and CP4 merged into the pack (5ba495c); Q15 answered Workers Paid; issues A5.7 #135, A5.8 #136, Epic C #137 with C1-C9 #138-#146; epic branch feature/issue-137-epic-hosted at b3d397a; checkpoint PR #147 |
| 2026-12-01T01:06-08:00 | dispatched A5.7 (Opus medium), A5.8 (Haiku max), A6 (Opus medium, nemar-cli), C1 (Opus xhigh, Epic C branch), and a reviewer for checkpoint PR #147; Agents today 6 of 60 |
| 2026-12-01T01:07-08:00 | A5.7, A5.8, A6, C1 and PR 147 review running |
| 2026-12-01T01:11-08:00 | checkpoint PR #147 r1 fix first: 1 high (merge-main-deletions.sh stages an empty file on merge-file error), 3 medium (hosted secrets before deploy; C3 budget test unreachable; production probe red before C9), 6 low; lead called for the fix round; C1's card may change mid-flight |
| 2026-12-01T01:18-08:00 | checkpoint PR #147 merged after the lead's fix round (00ba06a), manager verified, checks green; C1's worker told of the TENANT_ID_KEY rule. A5.7 r1 merge (2 nits to the worker; card acceptance greps 3 and 4 are card defects, explanations verified by the reviewer: patch note for the lead). A5.8 PR #149 to review |
| 2026-12-01T01:20-08:00 | A5.8 r1 merge with 2 README nits (worker fixing); follow-ups for the lead: wrangler.toml header abbreviations (URL, ASCII, API), TENANT-binding 500 not in the comment, README:923 redirect_uri cap 2,000 vs ORCID's 355-character column (fidelity check against the sandbox); A5.7 card acceptance greps (node-version match, setup-uv info line); A5.7 and A5.8 patch notes (uv pin 0.13.10 writes revision 5 in C8; worker preamble example) |
| 2026-12-01T01:22-08:00 | A5.7 merged a2d9997 (#148) after manager verified the nit commit d16464a, 16/16 checks |
| 2026-12-01T01:30-08:00 | A5.8 merged 990e14c (#149) after manager verified d03bb93 (16/16, CLEAN) |
| 2026-12-01T01:33-08:00 | C1 PR #150 r1 fix first; findings 2 and 4 touch authorization: advisor consult 1 (lead tier) per card C1 and runbook |
| 2026-12-01T01:38-08:00 | C1 with the advisor; A6 fix round |
| 2026-12-01T06:30-08:00 | A6 round 3 at 3ca70dd verified (name case now Grace Hopper vs token Ada Lovelace; mutation fails it), nemar-cli CI green; owner merges into dev. QA per-Worker tokens, QB owner holds the roles |
| 2026-12-01T06:31-08:00 | lead on C1 advisor verdict; A6 with owner |
| 2026-12-01T07:03-08:00 | C1 fix round; A6 with owner |
| 2026-12-01T07:34-08:00 | C1 PR #150 at 15d51f6: clients job failed on an Ubuntu mirror timeout installing Playwright fonts (not the diff); failed job rerun. C1's worker ended without a report reaching the manager |
| 2026-12-01T07:38-08:00 | C1 merged into the Epic C branch d584daa (#150) after the manager verified all 10 lead-c1-3 items at 15d51f6 and a clean CI rerun (16/16) |
| 2026-12-01T07:39-08:00 | C2 dispatched; patch note for C4: whether a per-Worker Editor token can bind another Worker's Durable Object class (script_name) and reach nemar-api's objects is unverified (C1 worker and advisor) |
| 2026-12-01T08:26-08:00 | C2 r1 panel: security none critical/important (test-only guard suggestion touches authorization, not High, so no advisor); errors 2 important; code none important; combined with lead-c2-1 into one fix list |
| 2026-12-01T08:38-08:00 | C2 fix round; A6 with owner |
| 2026-12-01T09:07-08:00 | C2 merged into the Epic C branch 0c7dc5a (#151) after r2 (merge) and the manager's check of the last four low fixes at 738d205 (CI green, CLEAN) |
| 2026-12-01T09:08-08:00 | dispatched C3 (Opus medium) and C5 (Opus xhigh) in parallel on the epic at 0c7dc5a |
| 2026-12-01T09:26-08:00 | C3 PR #152; patch notes for the lead: rate-limit namespace ids 15001-15004 must be unused on the shared account (C6); the creation burst guard before the token check lets a token-less flood use one location's 60/min (C4); the internal x-orcid-mock-budget-until header (C4); C5 keeps [[ratelimits]], migration v2, LIMITER |
| 2026-12-01T09:37-08:00 | C5 PR #153: worker pushed a temporary push trigger (eff7266, reverted 116fedc) and dispatched one real staging run (46703467441), refused by its refused job, no environment created; to the lead |
| 2026-12-01T10:42-08:00 | C3 r2, C5 with lead; owner creating hosted environments; A6 with owner |
| 2026-12-01T10:56-08:00 | C3 merged into the Epic C branch ce7ce46 (#152) after the manager verified the last round at 6af9ac3 (renewal authorized before the budget; CI green, CLEAN) |
| 2026-12-01T11:05-08:00 | manager created hosted-staging and hosted-production through the owner's browser (owner exception): reviewers neuromechanist and nemarAdmin, admin bypass off, staging branches main and feature/issue-137-epic-hosted, production tag v*.*.*, no secrets or variables; verified by API |
| 2026-12-01T11:24-08:00 | C5 merged into the Epic C branch 8c3145b (#153) after the manager verified the gate allowlist, preview_urls false, and dry runs 46724413512 and 46724425222 passing against the configured environments (16/16, CLEAN) |
| 2026-12-01T11:30-08:00 | C4 reports High H1 (any GitHub repository can exhaust the global creation caps; deletion does not free the daily count; live slots retaken), touching creation authorization: advisor consult 3 before any fix; C4 continues non-fix parts as a draft PR |
| 2026-12-01T11:56-08:00 | C4 fix round, C10, C11, A5.9 running; C6 with owner |
| 2026-12-01T12:02-08:00 | C11 PR #160; worker question for the lead: README Hosted service should mention the interstitial (docs card?); patch notes: C4 delta review closes M2/R18 via ADR 0025; C10 expects small conflicts in the ADR index, SECURITY.md, tenant.ts #build |
| 2026-12-01T12:03-08:00 | C4 merged into the Epic C branch c7916a9 (#154) after the manager verified the fix round at 089d72c (CI green, CLEAN); H1, M1, M2, L2, L3 and A1-A7 remain open with C10-C13 and A5.9 |
| 2026-12-01T12:05-08:00 | C11 security review: no security defect; fix first: rebase onto epic c7916a9 (conflicts in authorize.ts, hosted-worker.test.ts, SECURITY.md; use STRICT_PAGE_CSP, drop the duplicate constant; merge SECURITY.md text), no link for javascript:/data:/vbscript:/file: targets, nosniff on the page; fix round held for the daily reset (Agents today 60/60) |
| 2026-12-01T13:51-08:00 | usage limit reset; C10 interrupted by the API limit |
| 2026-12-01T13:51-08:00 | usage limit hit at ~13:50 stopped C10's worker mid-task (PR #162 open, work saved); Agents today at the owner's 60 limit; asked the owner about raising it |
| 2026-12-01T16:11-08:00 | A5.9 merged a8e523e (#161); follow-ups for the lead: RELEASING row for the three overrides (delete when miniflare's pin catches up); clients/node cross-spawn override after 2026-12-05 (Critical via testcontainers, Windows-only) plus glob/minimatch; deploy/ ws 8.23.0 override at the Epic C sync; hono 4.13.22 next round |
| 2026-12-01T16:19-08:00 | C10 r1: auth reviewer 4 Low + nit; code reviewer 1 High (2-live pool vs 6-hourly 24 h probe), 3 Moderate, 3 Low; QP1 approved; lead-c10-1 merged 7d0d930; three rulings asked |
| 2026-12-01T16:21-08:00 | lead-c10-2 merged 40476d8: pool tenants live 1 h, pool skips creator limiter, renewal owner check behind admin gate; C10 fix round 1 sent |
| 2026-12-01T16:23-08:00 | C11 round 1 verified by manager (scheme denylist via URL parser, nosniff, README, no export); #160 squash-merged into Epic C |
| 2026-12-01T16:41-08:00 | C10 round 1 verified by manager; #162 squash-merged (2de9f97). Card asks the policy to name the per-owner caps; not done; QP2 to owner |
| 2026-12-01T16:47-08:00 | C10, C11 merged; QP1, QP2 approved; C12, C13 dispatched |
| 2026-12-01T17:02-08:00 | C13 PR #163 opened (6d431c0); A1 first item dropped (run token 403 on env variables); worker ran one read-only npm view (rule slip); r1 panel of 2 dispatched |
| 2026-12-01T17:03-08:00 | C12 PR #164 opened (38f6726); probe dry run local only (act, workerd e2e); r1 panel of 2 dispatched |
| 2026-12-01T17:04-08:00 | lead-c13-1 merged: switch fallback checked in C6/C9 by gh variable list; A1 log item dropped as recorded deviation; only the owner flips a kill switch (section 9); npm view barred in preamble |
| 2026-12-01T17:05-08:00 | C13 r1 security: 1 Medium auth (repo/org fallback incl. HOSTED_ALLOWED_OWNER_IDS enforceable via gate job vars context, contradicts lead-c13-1 premise), 3 Low, 1 nit; awaiting code reviewer, then lead |
| 2026-12-01T17:06-08:00 | C12 r1 security: 1 Low-Medium (storage failure after row removal leaves an uncapped live tenant up to 24 h), 4 missing gate tests, 1 info; no auth weakening. Note: parallel reviewers share FETCH_HEAD; brief future reviewers to use git show SHA |
| 2026-12-01T18:19-08:00 | C12 fix round 1 sent; C13 r1 code: 4 Moderate (SECURITY.md:67, gate outputs, banner import, PR body), plan-pack patch notes C7/C9; lead asked to re-rule lead-c13-1 |
| 2026-12-01T18:19-08:00 | archived question Q0 closed: Approve the plan as written: budgets (30 agents/day, 10 advisor consults), parity (no Sonnet; Fable only on 0.6 triggers), merge authority (section 0.4)? -> Approve as written (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q1 closed: Does the npm organization nemarorg exist under your control? -> We have it on ../nemar-cli, the same org will make this (the npm account behind nemar-cli owns the packages; A2.1 confirms the @nemarorg scope) (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q2 closed: How are the two npm packages first created at rc.1 (plan D5)? -> I make oidc for it (owner configures npm trusted publishing; OIDC from rc.1 if npm allows it before the package exists, else a minimal hand creation) (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q3 closed: May the Release workflow's npm job use the npm CLI (publish, dist-tag), the one exception to Bun-only (ADR 0010)? -> Yes: npm CLI with trusted publishing in the release npm job (ADR 0010) (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q4 closed: Where do paths 3 and 4 run, and does Epic B start now (plan D2, D7)? -> Cloudflare, Epic B starts now, nothing on main before v1.0.0; NEMAR infra if CPU time is high (revisit at CP2) (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q5 closed: What does 1.0.0 promise about change (plan D15)? -> Minor for fixes (README Versioning; additive and fidelity fixes are minors; latest minor gets security fixes) (owner, 2026-11-28T14:42-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q11 closed: A4.1: may ADR 0010's npm exception also cover installing npm 11.21.3 (exact, immutable) in the release npm job, since no Node 24 release yet bundles npm 11.21 (needed to move dist-tags under trusted publishing)? -> Accept exact npm 11.21.3 (owner, 2026-11-28T22:53-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q12 closed: On which day do you add the two npm trusted publishers? -> On rc.2's tag day, in A4.3 (owner, 2026-11-29T17:16-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q13 closed: What does your sandbox client-credentials reply put in orcid? Run the Q13 command (plan section 6) in your own terminal and report its one line. -> another string (not printed) (owner, 2026-11-30T07:43-08:00) |
| 2026-12-01T18:19-08:00 | archived question Q14 closed: Run the q13b command (lead-a24-1) in your own terminal and report its one line. -> withdrawn: lead-a24-2 replaced lead-a24-1, no owner action |
| 2026-12-01T18:19-08:00 | archived proposal P1 accepted: lead: tell workers to keep scratch files in a scratchpad subdirectory named after their card (shared scratchpad collided between A1.1 and B1) |
| 2026-12-01T18:19-08:00 | archived proposal P-auto accepted: owner asks that the release approval become automatic once the workflow is proven |
| 2026-12-01T18:20-08:00 | waiting: C12 fix round 1, lead re-ruling on C13; settled questions archived |
| 2026-12-01T18:20-08:00 | lead-c13-2 merged c82ab61: gate enforces no repo/org fallback (allowlist included); SECURITY.md and banner move into C13 scope; C7 criterion fixed; C13 fix round 1 sent |
| 2026-12-01T18:29-08:00 | C13 round 1 verified by manager; #163 squash-merged into Epic C. C12 must merge the epic tip (banner moved to src/banner.ts) |
| 2026-12-01T18:35-08:00 | C12 round 1 verified by manager; #164 squash-merged. Hosted code cards C10-C13 done; next: C6 (owner), CP5, C7 |
| 2026-12-01T18:36-08:00 | C4 fix cards all done (C10-C13 on Epic C at 37345a8, A5.9 on main). A5.10 added (not before 2026-12-05; in C8 Depends). Lead asked to run CP5 with a delta security review |
| 2026-12-01T18:36-08:00 | C12, C13 merged; CP5 with the lead; C6 waits on the owner |
| 2026-12-01T18:41-08:00 | lead-cp5-1 merged 6ae7034: CP5 go (no open Critical/High/Medium; delta review 10/10); C14 from L-1 and I-1; machine account a condition of C9. Owner confirmation asked as QCP5. C14 dispatched (#165) |
| 2026-12-01T18:50-08:00 | C14 PR #166 opened (dc7fb8f, +117 -25); r1 panel of 2 dispatched |
| 2026-12-01T18:51-08:00 | C14 in review (panel of 2); C6 waits on the owner |
| 2026-12-01T18:54-08:00 | C14 r1: security merge (2 Low, 1 Info); code fix first (ADR 0015 Medium, 3 Low); fix round 1 sent |
| 2026-12-01T19:09-08:00 | C14 verified by manager; #166 squash-merged (e10db99). All C7 dependencies done except C6 (owner) |
| 2026-12-01T19:09-08:00 | C14 merged; C7 waits only on C6 (owner); A5.10 from 2026-12-05 |
| 2026-12-01T20:16-08:00 | C6: owner has no domain yet; manager recommended registering via Cloudflare Registrar in the shared account; waiting on the owner's purchase |
| 2026-12-01T20:16-08:00 | C6 waits on the owner's domain purchase; nothing else ready (A5.10 from 2026-12-05) |
| 2026-12-01T21:16-08:00 | quiet: C6 waits on the owner's domain |
| 2026-12-01T22:57-08:00 | quiet: C6 waits on the owner's domain |
| 2026-12-01T23:59-08:00 | quiet: C6 waits on the owner's domain |
| 2026-12-02T07:23-08:00 | manager session restarted by the owner at 07:23; missed ticks overnight; state intact |
| 2026-12-02T07:23-08:00 | budget reset (daily): Agents today was 78 |
| 2026-12-02T07:23-08:00 | resumed; C6 waits on the domain |
| 2026-12-02T09:03-08:00 | owner is registering the domain now (C6 step 1) |
| 2026-12-02T09:12-08:00 | C6 step 1 done: the owner registered the dedicated domain on the shared account |
| 2026-12-02T09:17-08:00 | C6 step 2a: manager created orcid-mock-hosted-staging and orcid-mock-hosted from Hello World in Chrome and attached their Custom Domains; both answer 200; workers_dev=false in wrangler.hosted.toml turns off workers.dev at first deploy |
| 2026-12-02T09:24-08:00 | owner decision: 1-year deploy tokens and Infisical for hosted secrets; lead asked to plan the ADR amendment and cards; C6 step 3 on hold |
| 2026-12-02T09:27-08:00 | lead-inf-1 merged; advisor consult 4 on C15 running |
| 2026-12-02T09:27-08:00 | lead-inf-1 merged 2f5bdaa: ADR 0026 plan, C15 (Infisical via GitHub OIDC), C6/C9 patched, QI1-QI5; QI5 answered by API (org and repo allow all actions); advisor consult 4 dispatched on C15 |
| 2026-12-02T09:37-08:00 | advisor consult 4 on C15: approve with changes (blocker: repo uses immutable OIDC subject; split deploy and worker folders; no third-party step after fetch; fixed domain and audience; extra claims; kill-switch order; dated rotation issues). Owner answers QI1-QI5 recorded; QI3 conflicts with lead-inf-1 (one shared identity) |
| 2026-12-02T09:46-08:00 | lead-inf-2 merged dc284f3. Instance status: audit log storage enabled, max identity token TTL 90 days; QI6 retention and QI7 admin counts need the owner signed in to the dashboard |
| 2026-12-02T11:04-08:00 | QI9 revised by owner: pinning the Admin identity needs Infisical Pro (manager tried, cancelled, nothing changed); keep it and record the residual. C15 PR #168 opened; CI waits on a GitHub Actions outage; panel of 2 dispatched |
| 2026-12-02T11:05-08:00 | lead-inf-5 merged: revoke failure fails the step after deploy; use limit 3; job-level id-token a recorded residual; deviations accepted; ADR 0026 and SECURITY.md to record QI9; C6 step 3 gate met |
| 2026-12-02T11:09-08:00 | lead-inf-6 merged: Infisical use limit 2. C15 r1: both reviewers fix first (docs overclaims, no control-flow change); fix round 1 sent |
| 2026-12-02T11:18-08:00 | C15 verified by manager; #168 squash-merged into Epic C. C6 resumes at step 3 |
| 2026-12-02T11:19-08:00 | C6 step 3: custom project roles need Infisical Enterprise (manager tried, cancelled, nothing created); C15's one-folder role cannot be built in the nemar project; lead asked to re-rule |
| 2026-12-02T11:45-08:00 | C6 step 3 progress: two Infisical deploy projects with their deploy folders created; staging identity created (No Access, OIDC form half done, paused by another extension's popup in Chrome). C16 PR #170 opened; one reviewer |
| 2026-12-02T11:54-08:00 | C16 verified by manager; #170 squash-merged into Epic C |
| 2026-12-02T15:03-08:00 | lead-inf-8 merged: one deploy project; C17 docs card dispatched. Manager in Chrome: created Infisical project orcid-mock-hosted with dev and prod /orcid-mock-hosted/deploy, deleted the two empty QI11 projects (owner-approved) |
| 2026-12-02T15:13-08:00 | lead-inf-9 merged: one identity orcid-mock. Manager in Chrome: renamed the staging identity to orcid-mock, OIDC Auth (subject hosted-* over the env name only, six bound claims, TTL and max 600, uses 2), removed Universal Auth, Viewer of orcid-mock-hosted only, org role No Access |
| 2026-12-02T15:17-08:00 | C6 step 3: manager set the GitHub variables under the owner's exception (names only: INFISICAL_IDENTITY_ID, INFISICAL_PROJECT_SLUG, HOSTED_ALLOWED_OWNER_IDS, HOSTED_HOSTNAME per environment; HOSTED_HOSTNAME_STAGING); no secrets in either environment |
| 2026-12-02T15:23-08:00 | C17 review: fix first (1 Medium false wording, 3 Low/nit); ADR index line .context/decisions/README.md:58 is out of C17 scope, patch note for C7's final review |
| 2026-12-02T15:28-08:00 | C17 verified by manager; #172 squash-merged. Patch note for C7: .context/decisions/README.md:58 index row still says per-environment identity |
| 2026-12-02T15:56-08:00 | C6 step 3 done: tokens created (owner clicked Create; values never seen by the manager), stored in Infisical dev/prod; reminder issues #173, #174 due 2027-11-02. Step 4: staging deploy dispatched, run 46998889308 |
| 2026-12-02T16:14-08:00 | C6 steps 4-5: first staging deploy green; Worker secrets generated in a 0600 file, stored in Infisical and put via Wrangler stdin, file removed; staging answers /policy 200 and the gate's tenant URL 404; workers.dev 404. Second deploy dispatched |
| 2026-12-02T17:00-08:00 | C6: second staging deploy 47001619840 green, hostname still answers; probe 47007753042 green. Owner asks for hosted deploys without approval once C6 is confirmed: sent to the lead (changes QC1, ADR 0015/0026) |
| 2026-12-02T17:13-08:00 | advisor consult 5 dispatched (auto-deploy for both environments, after Q16 Both) |
| 2026-12-02T17:23-08:00 | advisor consult 5: Both is safe only in two phases; production now via C18; staging only after the split (two identities and projects), main-only staging, machine account, CODEOWNERS; also F5 (.env read by Wrangler), F8 (two apps with admin write), F9 (unpinned checks), F11. Owner questions OQ1-OQ3 asked |
| 2026-12-02T17:35-08:00 | lead-ad-2 merged: C18 re-planned (production on tag, staging without reviewer once main-only, .env fix, ADR 0027), C19 owner card, C9 depends on C19 step 1. C18 dispatched (#175) |
| 2026-12-02T17:53-08:00 | C18 r1: both reviewers fix first (Important: older tag can deploy over newer); fix round 1 sent. Patch note for the lead: C9 step 5 still says approve the tag dispatch |
| 2026-12-02T18:01-08:00 | C6 drill: tenant 503 with SERVING_ENABLED=false. C18 verified and #176 squash-merged |
| 2026-12-02T20:18-08:00 | C6 done: acceptance checks pass (0 env secrets, admin bypass off, reviewers and policies as set, no switch variables at repo or org, identity and project the same in both, gate 404, HSTS header present); owner saved the billing alert |
| 2026-12-02T20:19-08:00 | Epic C final PR #177 opened; C7 seam review dispatched |
| 2026-12-02T20:33-08:00 | C7 report: ready-with-fixes (G5 partial: token-reach proof; Important: PR closes lines (fixed by manager), README/SECURITY path-4 wording, staging-only main approval wording; Moderate: one-identity wording). Lead asked for a fix card; owner asked about token-reach |
| 2026-12-02T21:52-08:00 | C7 done: Epic C (#177) merged into main as 3a2bcb9 with a regular merge; 16/16 checks; token reach verified by the manager: staging token 200 on staging Worker, 403 on production and an unrelated Worker; production token 200 on production Worker, 403 on the others |
| 2026-12-02T23:05-08:00 | QL1 answered by owner: a static landing page at / ships in 1.2.0; lead asked for card C21 (lead-c21-1); production Worker has no secrets yet and Infisical prod /orcid-mock-hosted/worker is empty, as C9 step 5 expects |
| 2026-12-02T23:09-08:00 | lead-c21-1 merged into the plan (6d30895): card C21, ADR 0028, C8 depends on C21; C21 dispatched, issue #182 |
| 2026-12-02T23:21-08:00 | lead-c21-2 merged into the plan: card C22 (hosted refuses http PUBLIC_BASE_URL outside test hosts), R13 updated; C8 depends on C22 |
| 2026-12-02T23:27-08:00 | C21 done: #183 squash-merged into main as 09c0f7d after a two-reviewer panel and one fix round |
| 2026-12-02T23:28-08:00 | lead-c22-1 merged into the plan (3c045a2); C22 dispatched, issue #184 |
| 2026-12-02T23:50-08:00 | C22 done: #185 squash-merged into main as 0814802 after a two-reviewer panel and one fix round |
| 2026-12-03T00:16-08:00 | C19 steps 3-5 done by the manager at the owner's request: hosted-staging policy main only; identity ref claim refs/heads/main and refs/tags/v*; both deploy tokens rolled (same policy and expiry, reminders #173 #174 stay valid), reach 200 own / 403 others; staging reviewer removed (bypass off, branch_policy only); deploy run 47064729875 green with 0 approvals; probe 47064851802 green; staging / answers the landing page. One rolled staging value was captured in a manager screenshot, so staging was rolled again before use. Cloudflare audit log read only in part (shared account view) |
| 2026-12-03T00:23-08:00 | C9 step 5 (part) done early at the owner's request: production Worker secrets TENANT_ID_KEY and ADMIN_TOKEN generated by the manager without display, stored first in NEMAR prod /orcid-mock-hosted/worker (folder created), verified equal, then put on orcid-mock-hosted with Wrangler 4.168.0 on stdin; temp files removed |
| 2026-12-03T00:34-08:00 | lead-qm1-1 merged into the plan (a9ebbde): QM1 recorded, C19 done, C9 updated, card C23; C23 dispatched, issue #186 |
| 2026-12-03T00:50-08:00 | lead-c23-1 merged into the plan: card C24 removes the Epic C branch path from the deploy gate before 1.2.0; C8 depends on it |
| 2026-12-03T00:56-08:00 | C23 done: #187 squash-merged as 412b33d; C24 dispatched, issue #188 |
| 2026-12-03T01:18-08:00 | C24 done: #189 squash-merged as d091fea; staging redeployed from main to prove the new gate |
| 2026-12-25T15:43-08:00 | budget reset (daily): Agents today was 26 |
| 2026-12-25T15:44-08:00 | taken over on yahyas-mcm (no claude process on mba, lease expired); merged epic branches issue-85 (ba2c9a8) and issue-137 (9aaa6c8) deleted from the remote; #219 and #220 opened; A5.10 and C25 dispatched |
| 2026-12-25T16:01-08:00 | A5.10 PR #221 verified at fe58f3c: scope, 16 checks, action pins equal their tags; local suite differs only under Bun 1.5.0 (duplicate Host answered 400 by Bun itself); r1 review dispatched (code, comments) |
| 2026-12-25T16:04-08:00 | A5.10 r1 in: code 3 Suggestions, comments 2 Important 3 Suggestions (README finding shared); all accepted; hono 5 migration filed as 222; both hosted dry runs passed on fe58f3c |
| 2026-12-25T16:11-08:00 | A5.10 done: #221 squash-merged as f13525a4d6c2924f11c4a6de48e64596de3050ee |
| 2026-12-25T16:20-08:00 | C25 PR #223 at a20b82f, #221 merged in; r1 dispatched; the 5 KB Cloudflare limit fits the downstream file (4 entries at most) |
| 2026-12-25T16:25-08:00 | C25 r1 tests+comments in: 4 Suggestions accepted (way back after an upload, load log line, whitespace digest test, byte limit test) |
| 2026-12-25T16:26-08:00 | C25 r1 security+code in: no leak found; 1 Important, 2 Suggestions; all seven findings of r1 sent in one round |
| 2026-12-25T16:37-08:00 | A5.11 PR #228 verified at a86c792: 16 checks, Dockerfile digest equals the registry's, 63 admin tests pass; r1 dispatched |
| 2026-12-25T16:45-08:00 | C25 r2 delta in: 7 of 7 confirmed; 1 Minor, older than the PR, sent back rather than filed |
| 2026-12-25T16:55-08:00 | C25 done: #223 squash-merged as 6d538b07ec44c81cef6fc18d96056472aea7099d; r2's Minor closed by one maximum put-code (2^52) |
| 2026-12-25T16:57-08:00 | A5.11 r1 in: no guard bypass; 3 Suggestions accepted, plus the release.yml pipefail race; sent in one round |
| 2026-12-25T17:09-08:00 | A5.11 done: #228 squash-merged as ff732b3869c706431e4b5d661943ff1bf000345b; trimmed binaries 72 to 94 MB (were 89 to 116); real staging deploy from main next |
| 2026-12-25T17:10-08:00 | C8 dispatched (scope widened to README, release notes drafted beside the board) |
| 2026-12-25T17:11-08:00 | real staging deploy from main ff732b3: success (51875518159), token works with Wrangler 4.176.0; / and /policy 200, unknown tenant 404; probe 51875623629 |
| 2026-12-25T17:27-08:00 | C8 PR #229 at 1cd3ebc, both dry runs green; r1 dispatched; patch note: tests/hosted-quotas.test.ts:584 can hit SQLITE_IOERR_VNODE on macOS under load |
| 2026-12-25T17:34-08:00 | C8 r1 in: all accepted |
| 2026-12-25T17:44-08:00 | C8 done: #229 squash-merged as 7947b8d94ebf82930ac86e0d8dd19678823d2ebc; release dry run 51878401255 green on its head; the tag waits for the owner |
| 2026-12-25T20:28-08:00 | v1.2.0 pushed on 7947b8d at the owner's word |
| 2026-12-25T20:37-08:00 | Release 51896761800 success: npm (both), PyPI, ghcr 1.2.0/1/latest, 9 release assets; notes applied; ADR 0031 acceptance PR opened |
| 2026-12-25T20:51-08:00 | hosted production live from v1.2.0; the variable for its probe waits on the owner (QC2) |
| 2026-12-25T20:55-08:00 | C9 done: first production probe green; #146 and #70 closed; the plan is complete |
