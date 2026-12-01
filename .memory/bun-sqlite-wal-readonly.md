---
name: bun-sqlite-wal-readonly
description: bun:sqlite cannot open a workerd object's database read-only while workerd holds it; open it read-write and only SELECT
type: observation
recorded: 2026-12-01
revalidate_after: 2027-03-01
---

workerd keeps each Durable Object's SQLite file in a Miniflare persist directory in write-ahead-log mode, with its `-wal` and `-shm` files beside it.
`new Database(file, { readonly: true })` from `bun:sqlite` (Bun 1.4.3) fails on such a file with `SQLITE_CANTOPEN` ("unable to open database file") while the runtime holds it.
`new Database(file, { create: false, readwrite: true })` opens it, and a `SELECT` reads what the object committed; `tests/hosted-worker.test.ts` and `tests/hosted-lifecycle.test.ts` read tables that way and run no write while the runtime is up.
Editing a file is safe only while the Miniflare instance that owns it is stopped, as `tests/worker-persistence.test.ts` does.
The `sqlite3` command line also leaves `-wal` and `-shm` files behind after a read, so a committed fixture must be checked for them afterwards.
This goes stale with a Bun or SQLite release that opens a write-ahead-log database read-only without the shared-memory file.
