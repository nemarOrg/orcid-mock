---
name: miniflare4-sqlite-row-limit
description: The pinned Miniflare 4's workerd refuses a SQLite value or row over 2,200,000 bytes; Cloudflare allows 8 MB
type: observation
recorded: 2026-11-28
revalidate_after: 2027-02-28
---

The test harness pins Miniflare 4.20260730.0, the last Miniflare 4 release, which runs workerd 1.20260730.1.
That workerd sets SQLite's length limit to 2,200,000 bytes, so `sql.exec` refuses a larger string, `BLOB`, or row with `SQLITE_TOOBIG`.
Step B3 stored 2,097,153 bytes and saw 2,200,000 refused (PR #98).
Cloudflare documents "Maximum string, `BLOB` or table row size: 8 MB" (https://developers.cloudflare.com/durable-objects/platform/limits/, read 2026-11-28).
workerd enforces 8 MiB plus 34 bytes since v1.20260925.1 (commit 1b9b6ea), after 4 MiB from commit 9e5da19.
Wrangler 4.169.0 runs workerd 1.20261127.1, so a deployer's `wrangler dev` and a real deploy see the 8 MB limit; only this repository's tests see the smaller one.
A test in workerd that stores a value between the two limits fails locally though it would pass on Cloudflare.
A refusal test sized above 8 MiB holds on both, as `tests/store-durable-object.test.ts` does with 9 MiB.
This goes stale once the harness leaves Miniflare 4.20260730.0, which needs Miniflare 5 to work under Bun ([miniflare5-dispatchfetch-under-bun](miniflare5-dispatchfetch-under-bun.md)).
