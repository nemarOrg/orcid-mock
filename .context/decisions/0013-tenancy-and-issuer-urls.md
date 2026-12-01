# Architecture Decision Record (ADR) 0013: Tenancy by path prefix, with tenant ids that authenticate themselves

**Status:** accepted; amended by [ADR 0015](0015-hosted-policy.md), which derives the tag key from TENANT_ID_KEY with a label
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode of this mock of the Open Researcher and Contributor ID (ORCID) service serves many tenants from one deployment,
each in its own Durable Object ([ADR 0011](0011-cloudflare-durable-objects-hosting.md)) with its own users, clients, codes, tokens, sessions, signing key, and issuer.
Every absolute URL derives from `PUBLIC_BASE_URL`, never from the `Host` header ([ADR 0001](0001-build-in-bun-on-a-portable-fetch-layer.md)), and `parsePublicBaseUrl` already keeps a path prefix.
The app routes at the root, and the Bun server leaves a path prefix to a reverse proxy that strips it (README, configuration), but a Worker on a Cloudflare route such as `example.com/orcid/*` receives the full path.
The session cookie is set with `Path=/`, and every tenant shares one origin.
Creating an object should be a deliberate act: a request with a made-up tenant id must not start one, be billed for one, or leave storage behind.

## Decision

**Both Worker entries strip the base path themselves.**
The base path is the pathname of `PUBLIC_BASE_URL` without its trailing slash, and empty when that pathname is `/`.
The Worker matches it on the raw request path as whole segments (the path equals it or continues with `/`),
forwards the rest with the base path removed (`/` when nothing is left) and the query unchanged, and answers any other path 404 without addressing an object.
The Bun server keeps routing at the root behind a proxy that strips the prefix, because such a proxy usually does and a Cloudflare route never does.

**A tenant's base URL is the deployment's `PUBLIC_BASE_URL` plus `/t/{id}`.**
The tenant's app runs with that URL as its `publicBaseUrl`, so its issuer, discovery document, sign-in redirects, and record URIs all name the tenant.
The id is taken from the path, never from `Host`.

**The id authenticates itself.**
It is 16 random bytes followed by a 16-byte tag, the first half of a hash-based message authentication code (HMAC) with Secure Hash Algorithm 256 (SHA-256) over those random bytes under the Worker secret `TENANT_ID_KEY`, written as 64 lowercase hexadecimal characters.
The Worker matches `/t/{id}`, followed by `/` or by nothing, on the raw path that follows the base path, so an uppercase or percent-encoded form is not a tenant path.
It verifies the tag in constant time before it addresses any object, so a made-up or altered id answers 404 and never reaches or creates one.
It then strips the base path and `/t/{id}` and forwards the rest of the request, its query unchanged, to the object `idFromName(id)`.

**An expired tenant answers 404 and writes nothing.**
At the tenant's time-to-live (TTL), the object's alarm deletes its storage with `deleteAll`.
Because an alarm can run late and is retried, the object also compares its stored expiry on every request;
and because opening the store creates its schema ([ADR 0012](0012-durable-object-store.md)), the object checks for its `meta` table first, so an expired or never-created tenant writes nothing.

**Isolation comes from one store per object; the cookie path is hygiene.**
A session, code, or token from one tenant is unknown to every other, because each object has its own store.
The session cookie's `Path` is the pathname of the app's base URL without its trailing slash, or `/`:
the base path plus `/t/{id}` for a tenant, and the base path, or `/` when it is empty, for the self-hosted mode, which has no tenant prefix.
A browser sends the full path, base path included, so it sends a tenant's cookie only to that tenant; on a shared origin this keeps cookies apart but is not an isolation boundary.

## Consequences

- A tenant URL addresses a tenant but does not authorize admin calls: a tenant object's admin API accepts only that tenant's own token ([ADR 0014](0014-admin-token-baseline-and-body-cap.md)), so a token from tenant A, or the deployment's own `ADMIN_TOKEN`, is refused by tenant B.
  Anyone who learns a tenant URL can use its OAuth and record API, as with any mock reachable on the network.
- The issuer has a path, which OpenID Connect Discovery allows: `/.well-known/openid-configuration` is appended after the path, and stripping the prefix turns it into the route the app already serves.
  An integrator that assumes a bare-origin issuer, as real ORCID's is, has to accept one with a path.
- Rotating `TENANT_ID_KEY` makes every tenant id fail verification at once, which is also the way to cut off all tenants; keeping and rotating that secret belongs to a later ADR 0015.
- The `Host` rule of [ADR 0009](0009-admin-changes-and-live-state.md) compares with the hostname of `PUBLIC_BASE_URL`, which every tenant shares, so it neither helps nor hurts tenancy.
- One hostname serves every tenant, so the hosted mode can run on a `workers.dev` address.
- A made-up id costs a Worker request and one HMAC, and no Durable Object request.

## Alternatives considered

- **Refusing a `PUBLIC_BASE_URL` with a path in the Worker entries (`500 misconfigured`):** simpler, but it rules out a route under a path of a zone one already has, the cheapest way to give path 3 its own hostname.
- **Routing at the root, as the Bun server does, and leaving the prefix to a proxy:** a Cloudflare route never strips the path, so every deploy on a route with a path would answer 404 to everything.
- **A subdomain per tenant:** stronger cookie separation, but routing would read `Host`;
  `workers.dev` gives each Worker one hostname, and a wildcard route needs a zone of one's own with a proxied Domain Name System (DNS) record.
- **Random ids without a tag:** unguessable, but a made-up id would reach and instantiate an object, billed as a request, before the object could refuse it.
- **A registry lookup on every request:** a second request per request, all to one shared object; the tag is checked without any state.
- **The tenant in a header or a query parameter:** an OAuth redirect or a discovery URL cannot carry it; only a path prefix becomes part of the issuer.

## Receipts

Cloudflare's documentation, read 2026-11-28:
- Durable Object namespace: "creating an ID for a Durable Object does not create the Durable Object. The Durable Object is created lazily after calling `DurableObjectNamespace::get`", and `idFromName`: https://developers.cloudflare.com/durable-objects/api/namespace/
- Pricing: "Requests to a Durable Object keep it active or create the object if it was inactive": https://developers.cloudflare.com/durable-objects/platform/pricing/
- Alarms: one alarm per object, "guaranteed at-least-once execution", and retries with exponential backoff, up to 6: https://developers.cloudflare.com/durable-objects/api/alarms/
- `deleteAll` also deletes the alarm from compatibility date 2026-02-24 on (the repository's `wrangler.toml` says 2026-07-01): https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#deleteall
- `workers.dev` hostnames have the form `<YOUR_WORKER_NAME>.<YOUR_SUBDOMAIN>.workers.dev`: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- A route needs an active Cloudflare zone and a proxied DNS record: https://developers.cloudflare.com/workers/configuration/routing/routes/
- Workers' `timingSafeEqual` is "a non-standard extension to the Web Crypto API", and Bun 1.4.3 has no `crypto.subtle.timingSafeEqual` (checked locally), so the tag comparison is portable code: https://developers.cloudflare.com/workers/runtime-apis/web-crypto/

OpenID Connect Discovery 1.0, section 4.1: "If the Issuer value contains a path component, any terminating / MUST be removed before appending /.well-known/openid-configuration": https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationRequest
