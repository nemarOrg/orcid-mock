# Architecture Decision Record (ADR) 0012: The Durable Object store, on SQLite and versioned from its first release

**Status:** accepted
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

[ADR 0011](0011-cloudflare-durable-objects-hosting.md) puts each tenant of this mock of the Open Researcher and Contributor ID (ORCID) service in one SQLite-backed Durable Object.
[ADR 0002](0002-portable-layer.md) keeps all state behind the `Store` interface (`src/store/types.ts`), one `Store` per tenant, makes every check-then-write one method so that a second implementation can make it atomic, and gives every implementation a contract suite to pass.
That interface is frozen: asynchronous methods, plain JSON records, times in epoch milliseconds.
Unlike the memory store, this one outlives a release: a self-hosted user upgrades by deploying new code onto the storage that the old code wrote, so `1.2.0` must open what `1.1.0` stored.

## Decision

**`DurableObjectStore` implements the unchanged `Store` on the object's Structured Query Language (SQL) storage.**
`src/store/durable-object.ts` is built inside the object from `ctx.storage` and runs every query with `ctx.storage.sql.exec`.
Its tables are `users`, `clients`, `codes`, `tokens` (indexed on the refresh token and on the iD), `sessions`, and `meta`,
whose rows hold the baseline snapshot, the put-code and mint counters, the clock offset, the signing key, and `schema_version`.
Each record is stored as JSON text, with the keys it is looked up by as columns.
A row holds at most 8 MB, so the baseline is split across `meta` rows (one per user and per client, and one for the counters) rather than kept as a single value.

**Storage is versioned, and migrations only move forward.**
Opening the store reads `schema_version` (absent means 0) and applies every migration above it, in order, inside one `transactionSync` that also writes the new version; migration 1 creates the schema.
Code that finds a version newer than it knows refuses to open the store with a clear error instead of guessing.
Records are read tolerantly, so a release that adds a field needs no migration:
a field the code does not know never fails a read, and a missing optional field takes its default.
A client, code, token, or session is rebuilt from the fields the code knows.
A user is returned as written once its required `orcid` and `name` are checked: its absent optional sections stay absent, and a field the code does not know passes through untouched,
because stripping it would need a copy of the fixture schema inside the store, which would drift from the loader's.

**No method awaits between its reads and its writes.**
Every method that runs more than one statement, or reads before it writes, runs them inside one `ctx.storage.transactionSync`, which rolls back if its callback throws.
That covers the check-then-write methods of ADR 0002 (`consumeCode`, `rotateRefresh`, `putSigningKeyIfAbsent`), the methods that answer `created`, `replaced`, or `conflict` (`insertUser`, `upsertUser`, `upsertClient`),
the counters (`nextPutCode`, `nextMintSeq`), `advanceClock`, `revoke`, `deleteUser`, `setBaseline`, and `reset`; a later method that reads and writes joins the list by the same rule.
The callback must be synchronous, so nothing inside it awaits, and every cursor is read to its end (`toArray()`) before the next `await`, as Cloudflare advises.

**Every stored value has a bound.**
A record that an admin call writes arrives through the request-body cap of [ADR 0014](0014-admin-token-baseline-and-body-cap.md); a single record near the cap can still exceed the row limit once stored, and then fails inside its transaction like any oversized record.
A public request makes the store keep two values of its own, the `nonce` and the `redirect_uri` of an authorization request: a code stores both, and every token issued from it copies the `nonce`.
`/oauth/authorize` refuses either when it is longer than 2,000 characters, the width of ORCID's own `nonce` column and more than that of its `redirect_uri` column (355), so no request that ORCID can store is refused:
such a `redirect_uri` counts as unregistered (the same `400`, never a redirect, as [ADR 0004](0004-oauth-surface-and-orcid-mock-choices.md) requires), and such a `nonce` goes back to the `redirect_uri` with `#error=invalid_request`, an orcid-mock choice, so no code is issued and nothing is stored.
`state` has no bound, because it is returned, never stored.
The number of rows is bounded too, because expired codes and sessions are deleted as new ones are written and each client keeps at most its newest 10,000 tokens, an orcid-mock choice: ORCID keeps a token for 20 years, and a mock reachable on the network cannot.

**The class name `OrcidMockTenant` is frozen.**
A namespace's objects and their storage belong to its class name, so renaming the class needs an explicit migration in the Wrangler configuration.
`1.1.0` declares the class in the legacy `migrations` array (tag `v1`, `new_sqlite_classes`), where a rename is a `renamed_classes` entry.
Cloudflare now recommends the declarative `exports` map for new Workers, where a rename is a `renamed` tombstone.
A Worker uses one of the two; a move from `migrations` to `exports` needs no data migration, while a Worker deployed with `exports` can never return to `migrations`, so the legacy array keeps both paths open.
Because the Wrangler configuration is a supported surface from `1.1.0` on, switching to `exports` would move every self-hosted deploy one way, so it needs its own ADR and a release note.

**No new dependency.**
The module declares the few structural types it uses (the `sql.exec` cursor and `transactionSync`) instead of adding `@cloudflare/workers-types`, so the portable type check of ADR 0002 (`types: []`) still covers it.

**The proof runs in workerd.**
The unchanged contract suite (`tests/helpers/store-contract.ts`, which only learns to take an asynchronous factory) runs with every call executing in a real object inside workerd through Miniflare (step B3).
Step B4 commits storage persisted by `1.1.0` code as a fixture, and from `1.2.0` on a test opens it.

## Consequences

- Opening the store writes when its schema is missing, since migration 1 creates it; an object that must answer without writing (an expired tenant, [ADR 0013](0013-tenancy-and-issuer-urls.md)) checks for its `meta` table before it opens the store.
- Downgrading a deploy is not supported once a newer release has migrated its storage.
- A migration runs in each object on that object's first request after a deploy, not all at once; one that throws rolls back and leaves that object unable to open until a fixed release ships.
- A delete counts as a row written, so `consumeCode`, `deleteUser`, and `reset` spend rows as inserts do, which matters on the Free plan (ADR 0011).
- `listUsers` parses every user's JSON on each call; the central processing unit (CPU) time that costs on a large fixture is part of what step B5 measures.
- `reset` keeps the signing key, as `MemoryStore` does ([ADR 0006](0006-openid-connect-choices.md)), because the key lives in `meta`, outside the baseline.
- A single record over the 8 MB row limit fails its write inside its transaction, so nothing is half-written; the store reports it as an error, and no realistic fixture comes near it.

## Alternatives considered

- **`MemoryStore` plus a snapshot of the whole state per write:** one value is capped at 8 MB, and every token issued would rewrite every user.
- **The key-value methods of the same storage:** billed as rows anyway, with no secondary index for a refresh-token lookup or for removing everything issued to an iD.
- **A column per field:** every additive fixture change would become a migration; JSON records read tolerantly need none.
- **`@cloudflare/workers-types`:** global declarations that clash with the portable type check, for the types of two methods.
- **Migrating at deploy time:** a deploy cannot reach into each object's storage; only the object can, so migrations run when it opens its store.
- **The declarative `exports` map from `1.1.0`:** Cloudflare's recommendation for new Workers, but one-way, and Cloudflare's page says `wrangler versions upload` fails whenever a configuration has `exports` entries.

## Receipts

Cloudflare's documentation, read 2026-11-28:
- SQLite-backed storage: `sql.exec` returns a cursor, "Consume cursors synchronously", `transactionSync` is "Only available when using SQLite-backed Durable Objects" and rolls back when its callback throws, and `deleteAll` is atomic: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Limits: a string, `BLOB`, or table row of at most 8 MB, statements of at most 100 KB, and at most 100 bound parameters per query: https://developers.cloudflare.com/durable-objects/platform/limits/
- Class exports: the `renamed` tombstone, `exports` and `migrations` mutually exclusive, no return from `exports`, and classes created with `new_sqlite_classes` use `sqlite`: https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/
- Legacy migrations: "For new Workers, use the declarative `exports` field", "The `migrations` array remains fully supported", and `renamed_classes` with `from` and `to`: https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/
- Pricing: "Deletes are counted as rows written": https://developers.cloudflare.com/durable-objects/platform/pricing/

ORCID-Source at commit `454e9f04ed09d75c6f2a0739377b2dea9e2739f5`, read 2026-11-30: table `oauth2_authoriziation_code_detail` in `docker-entrypoint-initdb.d/4-orcid-schema.sql` declares `nonce character varying(2000)` and `redirect_uri character varying(355)`: https://github.com/ORCID/ORCID-Source/blob/454e9f04ed09d75c6f2a0739377b2dea9e2739f5/docker-entrypoint-initdb.d/4-orcid-schema.sql

A local check on 2026-11-28, with the repository's pinned Miniflare 4.20260730.0 under Bun 1.4.3 and a class declared with `useSQLite: true`:
`sql.exec` stored and read a row, `idFromName` kept two names apart, a throwing `transactionSync` rolled back, an alarm fired and wrote, a row survived a restart on persisted storage, and `deleteAll` cleared a pending alarm at compatibility date 2026-07-01.
Both a `migrations` and an `exports` declaration of the class passed `wrangler deploy --dry-run` with the pinned Wrangler 4.116.0.
