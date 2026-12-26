# Architecture Decision Record (ADR) 0014: An optional admin token enforced before the router, a baseline upload, and a body cap

**Status:** accepted; amends [ADR 0008](0008-client-helpers.md) and [ADR 0009](0009-admin-changes-and-live-state.md); amended by [ADR 0030](0030-deploy-time-baseline.md), which adds a baseline configured at deploy time, `BASELINE_JSON`, to the self-hosted Worker
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

The admin API of this mock of the Open Researcher and Contributor ID (ORCID) service has no authentication; ADR 0009 relies on loopback and on its `Origin` and `Host` rules.
A Worker is on the internet under the hostname of its own `PUBLIC_BASE_URL`, which the `Host` rule admits, so anyone could read every client secret, rewrite users, or reset the mock.
The guard is Hono middleware (`admin.use("*")` in `src/routes/admin.ts`), so it runs only when Hono's router matches;
Hono decodes the path with `decodeURI` before routing (`getPath` in `hono/utils/url`), so `/%5F%5Fadmin/users` reaches `/__admin/users`, and a router bug, like the one in the Hono advisories that step A1.1 fixes, could skip the guard.
A Worker has no file system, so it has no `USERS_FILE`.
Only the Bun server caps a request body (8 MiB at the socket, ADR 0009); a Worker accepts what its zone allows (100 MB on Cloudflare's Free plan) and would buffer and parse it.

## Decision

**An optional bearer token.**
`ADMIN_TOKEN`, or `--admin-token-file PATH` (the file's contents with one trailing line ending, `\n` or `\r\n`, removed), sets it.
When both are set the flag wins, as every flag wins over its variable (`src/config.ts`), and no flag takes the token itself.
Unset, the admin API behaves as it does today, so local and continuous integration (CI) use are unchanged.
Set, it must be at least 32 characters, or the server stops at start with a configuration error that names the setting and never echoes the value.
It must also be visible American Standard Code for Information Interchange (ASCII), with no space or control character, since an `Authorization` header could not reliably carry any other token;
an empty `ADMIN_TOKEN` counts as unset, as an empty value does for every variable, but an empty `--admin-token-file` value or an empty token file is the same configuration error, so a token file that failed to mount, or a path variable that was never set, cannot leave the admin API open.
Both Worker entries require it: without it, or with a shorter one, they answer every request `500 {"error":"misconfigured"}`, naming the `ADMIN_TOKEN` binding.

**Enforced in a `fetch` wrapper in front of Hono.**
The wrapper computes the request's path exactly as Hono's router will, with the same `getPath`.
For every path that is `/__admin` or starts with `/__admin/`, it applies the `Origin` rule of ADR 0009;
for every such path except `GET /__admin/health`, it then applies the `Host` rule and requires `Authorization: Bearer <token>`,
matching the scheme name without regard to case, as Request for Comments (RFC) 9110 makes every authentication scheme.
It compares the Secure Hash Algorithm 256 (SHA-256) digest of the presented token with the configured digest in constant time, by an exclusive-or accumulation over the two fixed-length digests,
because standard Web Crypto has no timing-safe comparison and Cloudflare's `timingSafeEqual` is an extension that Bun lacks.
A missing, malformed, or wrong token is `401 {"error":"unauthorized"}` with `WWW-Authenticate: Bearer realm="orcid-mock-admin"`.
The Hono middleware stays as a second layer.
The app holds only the digest, so a hosted tenant's token (32 random bytes in base64url, returned once when the tenant is created) is never stored; only its digest is.
In the hosted mode a tenant object's admin API accepts only that tenant's digest: the deployment's own `ADMIN_TOKEN` opens no tenant, and what it authorizes (the operator endpoints of the production plan's decision D11) is for a later ADR 0015.
The Node and Python helpers and the conformance round trip send `ORCID_MOCK_ADMIN_TOKEN` as the bearer token when that variable is set.

**`PUT /__admin/baseline`.**
It takes a users file in the same schema, through the same loader, as `USERS_FILE`, replaces the baseline with `setBaseline`, resets to it, and answers as `POST /__admin/reset` does.
An invalid file is `400 {"error":"invalid_fixture","issues":[...]}` and changes nothing.

**A body cap in the portable layer.**
`createMockApp` takes the cap as a code option, by default 8,388,608 bytes (the Bun server's own cap), which the hosted mode lowers.
The Worker entries pass 2,097,152 bytes (2 MiB), and the hosted mode at most that, because parsing an 8 MiB users file took about 94 MB of memory (measured in step A1.4) and a Worker isolate has 128 MB.
A body over it is `413 {"error":"payload_too_large","max_bytes":N}`, refused by its `Content-Length` before it is read and, without one, by counting a streamed body as it arrives.
It is not a user setting.

Public exports change only additively: every new option is optional and defaults to today's behavior.

## Consequences

- Paths 1 and 2 keep working with no token; a CI job may opt in by setting one.
- A Worker deployed without the secret fails closed and says why, instead of serving an open admin API.
- The token never appears in `ps` output or shell history, and only its digest stays in memory or in storage.
- A client of a mock with a token must send it: the helpers take it from `ORCID_MOCK_ADMIN_TOKEN` (amending ADR 0008), and the README's upgrade note (step B4) names that variable for a `401`.
- The rules of ADR 0009 now also run before the router (amending ADR 0009), so neither an encoded path nor a routing bug can skip them.
  ADR 0009's rejected alternative, a secret that every test must carry, stays rejected for local use, because the token is off by default.
- On Bun a body meets two caps, the socket's and the app's; on a Worker the app's cap is the only one below Cloudflare's.
- The token travels on every admin call, so beyond loopback it belongs on Hypertext Transfer Protocol Secure (HTTPS), which a Worker always has.

## Alternatives considered

- **An `ALLOWED_TOKENS` list:** rotation without a restart, but a second setting for a mock whose restart is cheap.
- **A `--admin-token` flag:** the token would show in `ps` and in shell history.
- **A user-facing body-cap setting:** nobody needs a larger cap, and the hosted mode lowers it in code.
- **Authentication on the health check:** an orchestrator's probe would need the token, for an answer that reveals two counts.
- **The token check in the Hono middleware only:** it runs only for paths the router matches, which an encoded path or a router bug can change.
- **Comparing the token itself:** a plain string comparison leaks timing, and a hosted tenant would have to store its token.
- **Hono's built-in `bodyLimit` middleware:** it answers 413 and counts a streamed body, but as router middleware it runs only when the router matches it, the same reason the token check is not left to the middleware.

## Receipts

- `node_modules/hono/dist/utils/url.js` in Hono 4.13.12: `getPath` decodes a path that contains `%` with `decodeURI`, and `hono/utils/*` is an exported entry point of the package.
- Cloudflare's Workers limits, read 2026-11-28: the request body limit depends on the zone's plan, 100 MB on Free and Pro: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare's Web Crypto page, read 2026-11-28: `timingSafeEqual` is "a non-standard extension to the Web Crypto API": https://developers.cloudflare.com/workers/runtime-apis/web-crypto/; Bun 1.4.3 has no `crypto.subtle.timingSafeEqual` (checked locally).
- Cloudflare's Secrets page, read 2026-11-28: "Secrets are a type of binding that allow you to attach encrypted text values to your Worker": https://developers.cloudflare.com/workers/configuration/secrets/
- `node_modules/hono/dist/middleware/body-limit/index.js` in Hono 4.13.12: `bodyLimit` refuses by `Content-Length` or by counting a streamed body, with a 413.
- RFC 6750, section 3, for the `Bearer` scheme and its `WWW-Authenticate` challenge: https://datatracker.ietf.org/doc/html/rfc6750#section-3
- RFC 9110, section 11.1: "It uses a case-insensitive token to identify the authentication scheme": https://www.rfc-editor.org/rfc/rfc9110#section-11.1
