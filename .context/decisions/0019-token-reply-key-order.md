# Architecture Decision Record (ADR) 0019: Token replies in the authorization server's key order

**Status:** accepted; amended by [ADR 0020](0020-client-credentials-orcid.md), which sets the orcid of the client-credentials reply
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service writes the JavaScript Object Notation (JSON) keys of each token reply in a fixed order, and its tests and README pin that order, because a client may read a reply as text.
Until now the order came from ORCID's older documentation: `access_token`, `token_type`, `refresh_token`, `expires_in`, `scope`, then `name` and `orcid`, with a `refresh_token` in the client-credentials reply too.
The first conformance run against ORCID's sandbox, [46390274230](https://github.com/nemarOrg/orcid-mock/actions/runs/46390274230), dispatched on 2026-11-30 on `main` at `a2cbcd5`, failed one case of 21, T1:
the sandbox answered a `/read-public` client-credentials grant with 200 and the keys `access_token, scope, orcid, token_type, expires_in`, in that order, and no `refresh_token`.
The checker stopped at the key mismatch, so the run did not show the values.

What ORCID documents and does, each read on 2026-11-30:

- ORCID's current tutorial, ["Read data on a record"](https://info.orcid.org/documentation/api-tutorials/api-tutorial-read-data-on-a-record/) (modified 2025-07-21), shows the `/read-public` client-credentials reply with exactly the sandbox's five keys and no `refresh_token`, in another order: `"access_token":"…","token_type":"bearer","expires_in":631138518,"scope":"/read-public","orcid":null`.
  The same page shows the authorization-code reply as `access_token, token_type, refresh_token, expires_in, scope, name, orcid`.
- The older tutorial the mock cited ([`read_public.md`, line 29](https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-api-web/tutorial/read_public.md#L29), last changed 2020-05-12) shows the client-credentials reply with a `refresh_token`; it describes the authorization server that ORCID replaced in April 2026.
- Request for Comments (RFC) 6749, section 4.4.3, on the client-credentials grant: "A refresh token SHOULD NOT be included."
- ORCID's registry passes the new authorization server's reply through unchanged, as a string ([`AuthorizationServerUtil.java`, lines 341 to 344](https://github.com/ORCID/ORCID-Source/blob/0a3c899794a694441c89ac47e29cbcc40de0721b/orcid-core/src/main/java/org/orcid/core/oauth/authorizationServer/AuthorizationServerUtil.java#L341-L344), ORCID-Source's `main` on 2026-11-30), so the key order is the server's own, and that server's source is not public ([ADR 0004](0004-oauth-surface-and-orcid-mock-choices.md)).
- A production reply posted on 2026-04-27, after the April upgrade, to "ORCID API Users", the group for users of ORCID's application programming interface (API) ([the thread "Encoding errors since new OAuth upgrade"](https://groups.google.com/g/orcid-api-users/c/0a3rR6_zVjs)), shows an `/authenticate` authorization-code reply with the keys `access_token, refresh_token, scope, name, orcid, token_type, expires_in`, with `"token_type":"bearer"` and `"expires_in":631138518`.

Both observed orders are exactly how Java's `java.util.HashMap` iterates over those keys:
with its default 16 buckets, `String.hashCode()` puts `access_token` in bucket 0, `refresh_token` in 1, `scope` in 7, `name` and `id_token` both in 8, `orcid` in 10, `token_type` in 12, and `expires_in` in 13.
So the sandbox's client-credentials order and the production authorization-code order are one mechanism, and the mock's authorization-code order, which its README called ORCID's, has been wrong since April 2026.
No sandbox case shows that, because the suite cannot sign in on the sandbox (README, "Sign-in is checked on the mock only").
Two places stay unobserved: the refresh reply, and the place of `id_token`, which shares bucket 8 with `name`, so whether it comes before or after `name` depends on the order in which the server adds the two, which is not public.
The only evidence of ORCID's own order is the old server's, which the mock cited for putting `id_token` last, after `orcid`:
ORCID's OpenID Connect example reply ([`ORCID_AUTH_WITH_OPENID_CONNECT.md`, line 45](https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-web/ORCID_AUTH_WITH_OPENID_CONNECT.md#L45)) ends `..."name":"…","orcid":"…","id_token":"…"}`,
and the legacy [`OpenIDConnectTokenEnhancer`](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L66-L71) ran last, after `OrcidTokenEnhancer` ([the chain in `orcid-core-context.xml`, lines 85 to 89](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/resources/orcid-core-context.xml#L85-L89)),
and [put `id_token`](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L79) into a reply that already held `name` and `orcid`, which `OrcidTokenEnhancer` had put into a `java.util.HashMap` ([`OrcidTokenEnhancer.java`, lines 32 to 49](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/OrcidTokenEnhancer.java#L32-L49)).
Last is impossible in the observed order, where `orcid`, `token_type`, and `expires_in` (buckets 10, 12, and 13) always follow bucket 8;
but if the new server keeps ORCID's habit of adding `id_token` after `name`, bucket 8 holds `name` first, and `id_token` comes right after `name`, before `orcid`.
The Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) asks only for `/authenticate`, which is the observed case.
The `Store` interface gives every `TokenRecord` a refresh token, and the Durable Object store on the Epic B branch parses `refresh_token` as a required string.
Release `1.0.0` freezes the token reply.

## Decision

The mock writes each token reply in the key order of ORCID's authorization server.
An observed order wins over a documented one; where neither is observed, the mock follows the mechanism, and the README says so.

- **Client credentials.** The reply is exactly `{"access_token":"…","scope":"/read-public","orcid":null,"token_type":"bearer","expires_in":631138518}`, keys in that order, with no `refresh_token` and no `name`.
  The token record still gets a refresh token, stored as before and never sent, because the `Store` contract requires one.
  No client can then present a client-credentials refresh token, which is the only difference a client can see.
- **Authorization code and refresh.** The keys are `access_token, refresh_token, scope, name, orcid, token_type, expires_in`.
  With `id_token` (the authorization-code grant with `openid`, as before) they are `access_token, refresh_token, scope, name, id_token, orcid, token_type, expires_in`.
  The refresh reply is assumed to have the authorization-code reply's keys and order.
  `id_token` goes after `name` because ORCID's one recorded insertion order, the legacy enhancer's, adds it after `name` (Context); its place is inferred and unobserved, and the README says so.
- **Values unchanged.** `token_type` is `bearer`, `expires_in` is `631138518`, `scope` is space-separated in the order requested, `name` is the public display name, and `orcid` is the bare iD or null; which grants carry `id_token` is unchanged ([ADR 0006](0006-openid-connect-choices.md)).

`buildTokenResponse` writes each order as an object literal, with no emulation of Java's hash, and returns a union of the signed-in reply and the client-credentials reply, so the compiler refuses a `refresh_token` or a `name` on the latter.
T1 pins the sandbox's keys, their order, and the tutorial's values, and the conformance checker now reports the values behind a key mismatch, so one run shows every difference.

## Consequences

A consumer that asserts a token reply's raw text or key order, or reads a client-credentials `refresh_token`, must change; `1.0.0-rc.2` carries this before `1.0.0` freezes it.
T1 pins the sandbox's order, so a change to ORCID's server shows on a Monday run of the sandbox job.
The refresh order and the place of `id_token` may change when they are observed.
A new key in ORCID's replies needs a new decision, because the mock writes literal orders.
The refresh grant keeps its branch for a parent token without an iD, which no client can now reach.

## Alternatives considered

- **Keep the documented orders:** the sandbox contradicts them.
- **Change only client credentials:** the production post contradicts the authorization-code order, and it comes from the same server.
- **Make `TokenRecord.refresh_token` nullable:** it changes the `Store` contract and Epic B's persisted records, for no difference a client can see.
- **Emulate Java's hash in code:** obscure where a literal is reviewable.
- **Drop the order from T1:** a weakened check.
- **`id_token` last, after `orcid`, as the old server wrote it:** impossible in the observed order, where `orcid`, `token_type`, and `expires_in` always follow the bucket that holds `id_token`.
- **`id_token` before `name`:** nothing recorded about ORCID's order points there.

## Receipts

- Conformance run [46390274230](https://github.com/nemarOrg/orcid-mock/actions/runs/46390274230), 2026-11-30, `main` at `a2cbcd5`, against the sandbox record `0009-0007-4764-972X`: 21 tests, 19 passed, 1 skipped (the mock-only round trip), and 1 failed (T1).
- ORCID's tutorial ["Read data on a record"](https://info.orcid.org/documentation/api-tutorials/api-tutorial-read-data-on-a-record/), modified 2025-07-21, read 2026-11-30.
- ORCID-Source's older tutorial, [`read_public.md`, line 29](https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-api-web/tutorial/read_public.md#L29), last changed 2020-05-12, read 2026-11-30.
- [RFC 6749, section 4.4.3](https://www.rfc-editor.org/rfc/rfc6749#section-4.4.3), read 2026-11-30.
- ORCID-Source's [`AuthorizationServerUtil.java`, lines 341 to 344](https://github.com/ORCID/ORCID-Source/blob/0a3c899794a694441c89ac47e29cbcc40de0721b/orcid-core/src/main/java/org/orcid/core/oauth/authorizationServer/AuthorizationServerUtil.java#L341-L344), `main` on 2026-11-30.
- The ORCID API Users thread ["Encoding errors since new OAuth upgrade"](https://groups.google.com/g/orcid-api-users/c/0a3rR6_zVjs), posted 2026-04-27, read 2026-11-30.
- ORCID-Source's OpenID Connect example reply, [`ORCID_AUTH_WITH_OPENID_CONNECT.md`, line 45](https://github.com/ORCID/ORCID-Source/blob/b34bb7b5d1e4eb7ac9f63a54a2094d6b37775a5c/orcid-web/ORCID_AUTH_WITH_OPENID_CONNECT.md#L45), the legacy [`OpenIDConnectTokenEnhancer.java`, lines 66 to 71](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L66-L71) and [line 79](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/openid/OpenIDConnectTokenEnhancer.java#L79), the legacy [`OrcidTokenEnhancer.java`, lines 32 to 49](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/java/org/orcid/core/oauth/OrcidTokenEnhancer.java#L32-L49), and their enhancer chain, [`orcid-core-context.xml`, lines 85 to 89](https://github.com/ORCID/ORCID-Source/blob/7eeb1e7709760f328f5d3f72ebf2629f0a5d54c9/orcid-core/src/main/resources/orcid-core-context.xml#L85-L89), each read 2026-11-30.
- The bucket of each key, from an emulation of `String.hashCode()` and `HashMap`'s hash spreading on 2026-11-30.
- The tests that implement it: `CODE_KEYS`, `CREDENTIALS_KEYS`, and the raw-text patterns in `tests/oauth-token.test.ts`; the place of `id_token` in `tests/oidc.test.ts`; the revoked client-credentials token in `tests/oauth-revoke.test.ts`; the `check` and `clientCredentialsGrant` tests in `tests/conformance-support.test.ts`; and T1 in `conformance/conformance.test.ts`.
- The pull request that closes issue #116 settles this ADR.
