# Architecture Decision Record (ADR) 0031: One maximum put-code, and refusing what could not be served as a defect fix

**Status:** accepted; amends [ADR 0016](0016-fixture-size-limits.md)
**Date:** 2026-12-25
**Owner:** Seyed Yahya Shirazi

## Context

A put-code is the number that the Open Researcher and Contributor ID (ORCID) service gives an item of a record.
This mock takes the ones a users file or an admin request gives, and assigns the missing ones from a counter that starts above the largest one in the baseline.
Up to `1.1.0` the only maximum was 2^53 - 1 (9007199254740991), the largest integer a JavaScript number holds safely, so a file could start the counter at the very end of that range.
From 2^53 on, adding 1 to a number can give the same number again, so the counter stops moving:

- a users file, or one admin request, that needed several put-codes there got the same one, 9007199254740992, for each of them;
- once that put-code was taken, creating another user with a put-code to assign looked for a free number forever, and the server answered nothing more.
  With 9007199254740990 as the largest put-code in the file, the third such user did it.

Pull request #223 gave put-codes a lower maximum, 2^52, for `1.2.0`.
ADR 0016 says that lowering a limit is a breaking change, because a fixture that loaded would stop loading, and the README's "Versioning" makes a breaking change a major version, so that change needs a rule of its own.

## Decision

**A put-code that a users file or an admin request gives is at most 2^52 (4503599627370496)** (`MAX_PUT_CODE`).
It is one bound in the schema that every way in reads: `USERS_FILE`, `PUT /__admin/baseline`, `BASELINE_JSON`, and the admin API's create and replace.
It leaves about 2^52 numbers above the largest given put-code, more than any mock can assign.

**Refusing a value that an earlier version accepted but could not serve safely is a defect fix.**
It may come in a minor version, and the release notes call it out.
For any other value ADR 0016 stands: lowering a limit is a breaking change.

**The refusal is wider than the defect, and that is accepted.**
A put-code just above 2^52 did work in `1.1.0`: only a baseline near 2^53 failed, and how near depended on how many put-codes the mock went on to assign.
ORCID's own put-codes are far smaller, so no fixture that follows ORCID meets the difference.

**The maximum is on what is given, not on what the mock assigns.**
With 2^52 itself in the baseline, the mock assigns 2^52 + 1 and serves it, but putting its own `GET /__admin/users/{iD}` answer back is a `400 invalid_fixture`.
This is accepted: it takes a baseline that holds the maximum or comes within reach of it, and a smaller put-code avoids it.

## Consequences

- No accepted put-code can bring the counter to the end of the safe integers, so none is assigned twice and no request hangs for that reason.
- A fixture with a put-code between 2^52 and 2^53 that loaded in `1.1.0` is refused in `1.2.0`, with the path of the put-code, and its owner has to choose a smaller one.
- The generated JSON Schema says `"maximum": 4503599627370496`, so an editor shows the limit.
- The defect-fix rule is an exception to a promise, so each use of it needs the evidence that the earlier version could not serve the value.

## Alternatives considered

- **A range check in the loader, on what a file leaves for the counter:** the first form in pull request #223; it refuses fewer files, but one whose largest put-code was 9007199254740990 passed it and still hung the server at the third user created, and the limit depends on the file.
- **A maximum just below 2^53:** fewer values refused, but any such number assumes how many put-codes a mock will assign.
- **Refusing to assign past the safe integers:** the file loads and a later, unrelated request fails instead.
- **Waiting for `2.0.0`:** keeps the letter of ADR 0016 and leaves a file that can hang the server.
- **Also holding assigned put-codes to 2^52:** a baseline that holds the maximum could then get no new put-code at all.

## Receipts

- Run on 2026-12-25 against the released `1.1.0` binary for macOS on arm64, over HTTP: with 9007199254740991 in the baseline, a user with three works and no put-codes got 9007199254740992 three times, from a file and from `POST /__admin/users`; with 9007199254740990, the third created user timed out; with 4503599627370506, five users were created and an answer put back was a `200`.
- The same day, on this version: with 4503599627370496 in the baseline, the created user got 4503599627370497, and its own answer put back was a `400`.
- Pull request #223, "Fix round 1" and "Fix round 2"; `MAX_PUT_CODE` in `src/fixtures/schema.ts`; `parseUsersFile` and `prepareUser` in `src/fixtures/load.ts`.
