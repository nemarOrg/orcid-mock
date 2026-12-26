# Architecture Decision Record (ADR) 0016: Fixture size limits and bounded validation

**Status:** accepted; amends [ADR 0003](0003-fixture-schema-and-id-minting.md); amended by [ADR 0015](0015-hosted-policy.md), which sets the hosted mode's lower limits, and by [ADR 0031](0031-put-code-maximum.md), under which refusing a value that an earlier version accepted but could not serve safely is a defect fix and not a breaking change
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

The users file of this mock of the Open Researcher and Contributor ID (ORCID) service is validated by Zod (ADR 0003), and no collection in its schema has an upper bound, so Zod collects one issue per invalid element of an array, however long.
The same validation runs on `USERS_FILE` at start and on the bodies of `POST /__admin/users`, `PUT /__admin/users/{iD}`, and `PUT /__admin/clients/{client_id}`, which the socket accepts up to 8 mebibytes (MiB); the hosted mode's baseline upload will feed it too, inside Workers whose isolates have 128 megabytes (MB).
Step A1.1 (pull request #95) measured, on zod 4.6.5 and 4.6.7 alike, that `keywords` holding 500,000 numbers (a 1 MB body) answered `400` with a 44 MB body after about 450 MB of extra memory, and that 1,000,000 to 4,000,000 numbers (2 to 8 MB) answered `500` from a `RangeError` in Zod, peaking at 1.35 gigabytes.
In one process, an issue cost about a kilobyte, and an empty object in `peer_reviews` cost five issues; a leading `.max()` would have cut the work to nothing, but per-array bounds do not bound a record (see the alternatives).
The deprecation rules had a cost of their own: each record walked its whole `deprecated_to` chain with a linear search per step, so a valid chain of 2,000 records (a 0.24 MB file) took 4.5 seconds, and each record on a cycle got a message listing the whole cycle.
The fixture schema becomes part of the public surface that `1.0.0` freezes, so any limit has to be settled before it.

## Decision

**A record holds at most 5,000 JavaScript Object Notation (JSON) values** (`MAX_RECORD_VALUES`).
A record is one element of `clients` or `users` in a users file, or the body of one of the three admin routes above; its values are every object, array, string, number, boolean, and null in it, the record itself included.
The loader counts a record before Zod sees it, without recursion, and stops as soon as the count passes the limit, so it visits at most about 5,000 values on any input, deeply nested or cyclic included; opening an object copies its values first, so the work is that plus the width of the widest object opened, which for parsed JSON is bounded by the size of the input.
A record over the limit gets exactly one issue, at its own path (`users[3]`, `clients[0]`, or the root `""` of an admin body), whose message names the limit, and Zod never parses it.
A client body is counted as sent, before the path's `client_id` is copied into it.
A record that is not an object is not counted: Zod reports it as the wrong type without looking inside it.
The richest starter user holds 186 values, and the largest user in the repository's tests holds 692.

**A validation reports at most 100 issues** (`MAX_ISSUES`).
A users file is checked envelope first (`$schema`, `clients`, `users`, strict), then record by record in file order, clients before users, and checking stops after the record that brings the count to 100 or more; the rules that compare records (duplicate `client_id`, iD, email, and put-code, and the deprecation rules) also stop at 100.
The reported list, the `issues` of `400 invalid_fixture` and the lines of a `FixtureError`, holds the first 100 issues and then, once 100 were collected, one root issue whose message begins `Validation stopped after 100 issues`.

**The deprecation rules are linear in the number of users.**
Each iD is classified by one walk along `deprecated_to`, which stops at an iD an earlier walk classified, so a chain costs one pass, not one per record on it.
A cycle of up to 10 records is reported as before, its message listing every record on it; the message for a longer cycle names its length and lists its first 10 records, so no message grows with the file.

**Below both limits nothing changes:** the same issues, paths, messages, and order as before, and the same loaded users; the one exception is the message for a deprecation cycle of more than 10 records.
The generated JSON Schema gains no `maxItems`; its top-level description names both limits.

Both limits are orcid-mock's own rules, not ORCID's, and part of the fixture contract from `1.0.0`.
Raising a limit later is an additive change, released as a minor version; lowering one is a breaking change, because a fixture that loaded would stop loading.
The hosted mode may set lower limits in its own policy, which ADR 0015 will record.

## Consequences

- A body under the 8 MiB cap answers `400`, never `500`, and validation itself adds little memory, measured on zod 4.6.7 with a server started as its own process and sampled with `ps`:
  4,000,000 numbers in `keywords` (8 MB) answered one issue in about 52 milliseconds (ms) with a peak of 94 to 95 MB over the idle server, the same as a control body of 4,000,000 numbers sent to `POST /__admin/clock`, which never reaches the loader (93 to 110 MB);
  500,000 numbers took about 14 ms and 12 to 14 MB;
  4,990 empty objects in `peer_reviews` answered 101 issues in 23 to 38 ms and 27 to 28 MB.
  Loaded directly, a users file of 1,000,000 numbers answered 101 issues in 2 ms and 3 MB, and 20,000 valid users who share one email answered 101 issues in 47 ms and 27 MB.
- A valid deprecation chain of 2,000 records loads in 12 ms instead of 4.5 seconds, and one of 50,000 records (a 6.2 MB file) in about 160 ms; a cycle of 50,000 records answers 101 issues in about 110 ms, none longer than 270 characters.
- What remains is the cost of reading the body: parsing 8 MB of JSON takes about 94 MB before validation starts, so in the Worker modes the body cap, not validation, bounds one request's memory.
- A record within the value limit can still make Zod collect a few issues per value before the list is cut: about 25,000 issues for 4,990 empty peer reviews, the 27 MB above.
- A test cannot load a user of more than 5,000 values, and a record over the limit is reported without detail about its contents.
- Whoever fixes a file with many problems sees the first 100 and runs again.
- Two more numbers are frozen at `1.0.0`.

## Alternatives considered

- **Per-array `maxItems`:** nested arrays multiply (works times contributors, and every section's external ids), so no set of per-array bounds that admits realistic records bounds the total, and each bound would be one more number frozen at `1.0.0`.
- **Catching the `RangeError`:** the `500` goes, but the memory is spent before the throw: 450 MB for a 1 MB body.
- **Truncating the list after `safeParse`:** the same; the issues exist before they are cut.
- **One value budget for the whole file:** either small enough to refuse a realistic file or large enough to allow hundreds of thousands of issues.
- **Accepting the behavior:** a `500` on a body under the cap, and a whole isolate's memory in the Worker modes.

## Receipts

- Pull request #95 (step A1.1) holds the measurements before the limits.
- `src/fixtures/schema.ts` (`MAX_RECORD_VALUES`, `MAX_ISSUES`, `crossRecordIssues`, `deprecationIssues`), `src/fixtures/load.ts` (`countJsonValues`, `boundIssues`, `parseUsersFile`, `prepareUser`, `prepareClient`), and `tests/fixture-limits.test.ts` implement and test this decision.
