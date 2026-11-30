# Architecture Decision Record (ADR) 0020: The client-credentials reply's orcid

**Status:** accepted; amends [ADR 0019](0019-token-reply-key-order.md)
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service answered a client-credentials grant with `"orcid":null`, as ADR 0019 assumed from ORCID's tutorial, "Read data on a record" ([modified 2025-07-21](https://info.orcid.org/documentation/api-tutorials/api-tutorial-read-data-on-a-record/)).
The old server put the signed-in user's iD there, which is null for client credentials ([`OrcidTokenEnhancer`](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/OrcidTokenEnhancer.java#L30-L42)).
Since April 2026 the registry passes the new authorization server's reply through unchanged (ADR 0019), and that server's source is not public, so nothing public says what it writes there.
The sandbox rerun [46399126638](https://github.com/nemarOrg/orcid-mock/actions/runs/46399126638) on 2026-11-30 failed only conformance case T1, with `$.orcid: expected null, got string`.
The owner's answer to question Q13, on 2026-11-30, was that the value is a string that is not null, not the client id, and not an iD, without printing it.
The observe round of pull request #123 made T1 describe the value without printing a credential, and the sandbox run [46457195670](https://github.com/nemarOrg/orcid-mock/actions/runs/46457195670) on `main` at `811982f`, on 2026-11-30, printed `T1 orcid: the empty string`, with all twelve reads passing and no other problem in T1.
ORCID's registry agrees with an empty value: it treats a token whose `orcid` is blank as a token without a user (`isClientOnlyToken = StringUtils.isBlank(userOrcid)`, [`OrcidBearerTokenFilter.java`, line 147](https://github.com/ORCID/ORCID-Source/blob/0a3c899794a694441c89ac47e29cbcc40de0721b/orcid-api-common/src/main/java/org/orcid/api/common/security/oauth/OrcidBearerTokenFilter.java#L147)).

## Decision

The client-credentials reply's `orcid` is exactly `""`, the empty string, for every client-credentials grant, with the keys and their order of ADR 0019 unchanged: `{"access_token":"…","scope":"/read-public","orcid":"","token_type":"bearer","expires_in":631138518}`.
`ClientCredentialsTokenBody.orcid` has the literal type `""`, so the compiler refuses anything else there.
The token record's `orcid` stays null: it tells the record application programming interface (API) that the token has no user (the public view, ADR 0007) and tells the `Store` that the token has no user; the reply's value is written when the reply is built and never stored.
Conformance case T1 checks `orcid` as a string and adds the problem `$.orcid: expected the empty string, got ` and the value's description when it is anything else, so a mismatch never prints the value.

## Consequences

- A consumer that reads `orcid` null from a client-credentials reply must change; `1.0.0-rc.2` carries the change before `1.0.0` freezes it.
- A consumer that tests `orcid` for null to tell the two replies apart must test for the empty string, or for `name` or `refresh_token`, which only a signed-in reply has.
- ORCID's tutorial, which still shows null, is out of date, and the README says so.
- The fixture schema, `StoredClient`, `TokenRecord`, and the `Store` contract are unchanged.

## Alternatives considered

- **Keep null:** the sandbox contradicts it.
- **Compare `orcid` with `ORCID_PUBLIC_ID` in T1:** the public record and the client's owner are separate settings, and anyone may point the suite at a record not under their control.
- **Store an owner on each client:** it changes the fixture schema and `StoredClient`, which Epic B persists, before `1.0.0` freezes the schema; an optional owner can be added later if ORCID ever writes one.
- **Accept null or a string in T1:** a weakened check, which the conformance suite never takes.

## Receipts

- Sandbox run 46457195670 (the observation): https://github.com/nemarOrg/orcid-mock/actions/runs/46457195670
- Sandbox run 46399126638 (a string, not null): https://github.com/nemarOrg/orcid-mock/actions/runs/46399126638
- Pull request #123 (the observe round) and issue #119.
