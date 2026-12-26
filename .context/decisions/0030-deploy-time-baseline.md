# Architecture Decision Record (ADR) 0030: A deploy-time baseline for the self-hosted Worker, and its entry as a package export

**Status:** accepted; amends [ADR 0014](0014-admin-token-baseline-and-body-cap.md)
**Date:** 2026-12-25
**Owner:** Seyed Yahya Shirazi

## Context

The self-hosted Worker of this mock of the Open Researcher and Contributor ID (ORCID) service starts with the bundled starter users, and [ADR 0014](0014-admin-token-baseline-and-body-cap.md) gives it one way to have others: `PUT /__admin/baseline`.
A downstream deployment that nothing can reach from the internet, only another Worker over a service binding, cannot make that call, so it needs its users and clients in the deploy itself (issue #220).
A users file holds client secrets, and Workers keep a secret as a binding, never as a file.
The object outlives a deploy ([ADR 0012](0012-durable-object-store.md)), so a configured baseline also needs a rule for when it is loaded again, and one for a baseline that an operator uploads in between.
Such a deployment also wants to depend on the package from a Wrangler project of its own, and the package exported no Worker entry.

## Decision

**`BASELINE_JSON`, an optional binding of the self-hosted Worker, is its baseline.**
Its value is a users file as JavaScript Object Notation (JSON) text, clients included, read by the loader that reads `USERS_FILE` and `PUT /__admin/baseline`, with the limits of [ADR 0016](0016-fixture-size-limits.md) and the 2 mebibyte (MiB) size of ADR 0014's body cap.
Only `src/worker.ts` reads it: the hosted entry ignores it, and `ADMIN_TOKEN` stays required.

**It is loaded when it changes, and only then.**
The object keeps the Secure Hash Algorithm 256 (SHA-256) digest of the value it last loaded.
When it starts and the binding's digest is another one, or none is stored, it replaces the baseline and resets to it, exactly as `PUT /__admin/baseline` does; with the same digest it changes nothing, so live state survives a restart.
So the starter users, and any baseline uploaded before the binding first appeared, are replaced the first time it does.
The digest covers the text, so a change of the whitespace inside it is a change; Wrangler trims the end of a value it reads from a pipe, so a trailing newline is not.

**An uploaded baseline stays until the binding changes.**
`PUT /__admin/baseline` keeps the stored digest, so the upload survives every restart and every deploy with the same `BASELINE_JSON`, and the next different value replaces it.

**Removing the binding changes nothing.**
The baseline, the live state, and the digest stay, so setting the same value again also changes nothing.
To return to that value after an upload, upload it.

**The baseline, the reset, and the digest are one transaction.**
`DurableObjectStore.loadDeployBaseline` compares the digest and writes all three in one `transactionSync`, so a crash leaves either the old baseline with the old digest or the new with the new, and a second concurrent load finds the digest and does nothing.
The method is the store's own and not part of the `Store` interface, and the digest is one more row of the `meta` table, so the schema version stays 1: storage from `1.1.0` opens as it is, and `1.1.0` ignores the row.

**A refused value stops the Worker and is never shown.**
A value that is empty, not text, too large, not JSON, or not a valid users file answers every request `500 {"error":"misconfigured"}` with a message that names `BASELINE_JSON`, as a refused `PUBLIC_BASE_URL` does, before the store is opened, so what is stored does not change.
A user or client too large for one row of storage, which a local runtime allows and Cloudflare's own limit does not, is found only when it is written; it is answered the same way, and the transaction rolls back.
So is any other failure of a load, with a fixed text and a log line, `deploy_baseline_failed`, that holds only the error's class, because an error's message could quote the value.
Empty is refused, not unset: a secret that was meant to hold a baseline must not leave the starter users, whose client secret is public.
The message says what kind of problem it is and, for a file the schema refuses, the paths of the first ten places, such as `clients[0].redirect_uris`.
A path holds only the schema's field names and list positions; the loader's own messages and the JSON parser's can quote the file, so neither reaches an answer or a log line.
`bunx orcid-mock --users users.json` prints them on the deployer's own machine.
A load writes one log line, `deploy_baseline_loaded`, with the counts of users and clients that `GET /__admin/health` already shows.

**The package exports the entry as `orcid-mock/worker`.**
It is `./src/worker.ts`, whose default export and class `OrcidMockTenant` a Wrangler project re-exports.
That entry imports no runtime module, unlike the hosted one ([ADR 0023](0023-hosted-entry-runtime-import.md)), so it needs no compatibility flag.
The package ships TypeScript, so a project's own `tsc` checks these sources; they compile under the types that `wrangler types` generates as well as under the portable check's, on TypeScript 5.9 and 7, with `strict` and `moduleResolution: "bundler"`.

## Consequences

- Cloudflare allows 5 kilobytes (KB) for one variable or secret, far below the 2 MiB that the Worker accepts.
  That holds about 20 users with a name, an iD, and one email, and one client; the starter users file, 5,269 bytes without whitespace, does not fit.
  A larger file needs `PUT /__admin/baseline`.
- Changing the secret ends every session and token, without asking, which is what a changed baseline means everywhere else.
- After an upload, the binding no longer says what the mock holds; `GET /__admin/users` does.
- A new secret is a new version of the Worker, and an active object can keep the old one for up to 300 seconds, as with `ADMIN_TOKEN`; a value that is refused is refused at once, by the Worker in front.
- The binding's name, the storage row, and `orcid-mock/worker` are part of the public surface from `1.2.0`.

## Alternatives considered

- **Loading the binding on every start:** no digest to keep, but every eviction of the object would end every session.
- **Forgetting the digest on an upload:** the binding would win again at the next restart, which discards an operator's change at a moment nobody chose.
- **Refusing uploads while the binding is set:** one source of truth, but it takes away an admin call that works today.
- **Returning to the starter users when the binding goes away:** a deploy that lost its secret would silently replace the users, and with them the client secrets, by public ones.
- **Forgetting the digest when the binding goes away:** it makes setting the same value again a reset, but only if the object happened to start in between, so the outcome would depend on traffic.
- **The loader's messages with the quoted parts removed:** a pattern over messages would miss the next one that quotes something; paths cannot.
- **Several bindings joined into one file, to pass 5 KB:** more to configure and a partial change to guard against, for a case the admin API covers.

## Receipts

- Cloudflare's Workers limits, modified 2026-12-22, read 2026-12-25: "Variable size", 5 KB on the Free and the Paid plan, and "Variables per Worker (secrets + text)", 64 and 128: https://developers.cloudflare.com/workers/platform/limits/#environment-variables
- Cloudflare's Secrets page, read 2026-12-25: "`wrangler secret put` creates a new version of the Worker and deploys it immediately": https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare's "Durable Objects code updates", read 2026-12-25: an active object "can keep running its current code until it hibernates or reaches this delay", 300 seconds by default: https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/
- The 5,269 bytes are `fixtures/users.example.json` through `jq -c .`; the 20 users were counted by building such files up to 5,000 bytes (23 fit).
- `src/worker.ts`, `src/store/durable-object.ts`, `tests/worker-baseline.test.ts`, and `tests/worker-package.test.ts` implement and test this decision.
