# Architecture Decision Record (ADR) 0028: A static landing page at the hosted service's root

**Status:** accepted; amends [ADR 0015](0015-hosted-policy.md)
**Date:** 2026-12-02
**Owner:** Seyed Yahya Shirazi

## Context

The hosted service of this mock of the Open Researcher and Contributor ID (ORCID) service answered `/` with `404`, so a person who opened its address learned nothing about it, not even where its policy is.
[ADR 0015](0015-hosted-policy.md) records the owner's answer Q7 as "no page for people", and says that the only pages the hosted mode serves are the sign-in page and the policy page.
Asked whether the root should answer a page (the production plan's question QL1), the owner answered on 2026-12-02: "Yes, small static page in 1.2.0".
The policy page (`/policy`) already answers before every kill switch, token, limiter, and object, with the sign-in page's strict Content Security Policy.

## Decision

From 1.2.0, `GET /` and `HEAD /` of the hosted service answer a static HyperText Markup Language (HTML) page (`src/hosted/landing.ts`), and any other method on `/` still answers `404`.
The page opens with the policy page's banner, which says that the service is not ORCID, and then says what the service is, shows how a GitHub Actions job creates a tenant (the README's snippet, with the service's own address in its first line), says that only listed owners create tenants and that an owner asks to be listed by opening an issue, and links to the policy, the README's hosted section, and the repository.
It is built from constants and the validated `PUBLIC_BASE_URL` alone, never from the request, and holds no script, form, image, frame, external resource, or ORCID logo or branding (risk R13).
It has exactly the policy page's headers, from one shared constant: the strict Content Security Policy, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, and an hour of cache.
The route sits beside `/policy`: after the settings check, so a misconfigured Worker refuses it, and before the kill switches, with no limiter, quota, refusal count, or log line.

Q7 stands: people still create nothing, and the page has no form; the only way to a tenant is a job's OpenID Connect token.
This ADR amends ADR 0015's sentence "There is no page for people" by its status line: the hosted mode's pages for people are now the sign-in page, the redirect interstitial of [ADR 0025](0025-hosted-redirect-interstitial.md), the policy page, and this page.

## Consequences

- A person who opens the service's address sees what it is, that it is not ORCID, and where its terms and its repository are.
- The page is the same bytes whatever the kill switches say, so it stays right for its hour of cache; it is not a tenant's and holds no tenant data, and it is where people learn the terms and where to report a problem.
  A full stop of the hostname is the zone firewall rule of [ADR 0026](0026-hosted-secrets-infisical.md), which covers `/` too.
- It costs one Worker invocation and no storage, and the zone's rate-limiting rule bounds it as it bounds every path, so it needs no Worker limiter.
- The snippet has two copies, the README's block and the page's; a test keeps them word for word the same.

## Alternatives considered

- **No page:** `/` keeps answering `404`, as ADR 0015 had it; the owner chose the page (QL1).

## Receipts

- The owner's answer QL1 of 2026-12-02 and the lead's ruling lead-c21-1 of 2026-12-02, in the production plan's card C21.
- `tests/hosted-worker.test.ts`, `tests/hosted-lifecycle.test.ts`, and `tests/hosted-landing.test.ts`.
