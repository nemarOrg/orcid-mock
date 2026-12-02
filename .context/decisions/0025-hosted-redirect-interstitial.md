# Architecture Decision Record (ADR) 0025: A redirect interstitial in the hosted mode

**Status:** accepted; amends [ADR 0004](0004-oauth-surface-and-orcid-mock-choices.md)
**Date:** 2026-12-01
**Owner:** Seyed Yahya Shirazi

## Context

The hosted service of this mock of the Open Researcher and Contributor ID (ORCID) service ([ADR 0015](0015-hosted-policy.md)) gives a tenant to any continuous integration (CI) job that may create one, and a tenant registers any `redirect_uri` for its clients, because the fixture schema accepts any Uniform Resource Locator (URL).
`/oauth/authorize` sends the browser to that address with a code or an error, as ORCID does ([ADR 0004](0004-oauth-surface-and-orcid-mock-choices.md)), so a tenant's sign-in URL on the hosted domain is an open redirect to any site:
a phishing link can pass through it, and a Safe Browsing flag would land on the hosted domain (risk R18, finding M2 of the hosted security review).
Real ORCID redirects at once, and so must the other ways of running the mock, where the deployer registers its own redirect addresses through its own admin token.
The code is in `src/oauth/`, which every way of running the mock shares.

## Decision

`createMockApp` takes `redirectInterstitial`, false by default, and only the hosted tenant turns it on.
With it on, every redirect of `/oauth/authorize` (a code, an error fragment, a denial, and the `login_required` of `prompt=none`) goes through one function, `redirectToClient` in `src/oauth/interstitial.ts`.
It answers ORCID's `302` when the target is an http or https address whose host, as the URL Standard parses it, is `localhost`, a name under `.localhost`, an address in 127.0.0.0/8, `[::1]`, or a name under `.test`; for any other target it answers `200` with a page instead.
The page has no script and no form, and carries the sign-in page's Content Security Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and `Referrer-Policy: no-referrer`.
It says that it is a test double for ORCID and not ORCID, shows the target's scheme and host alone and the whole address in small type, and has one link, "Continue to HOST", whose address is exactly what the `302` would carry, code, state, and fragment included.
A `javascript:`, `data:`, `vbscript:`, or `file:` address, which runs script or opens a local file rather than a site, is shown as text with no link; any other scheme, such as a native application's callback, keeps the link.
Nothing on it comes from the request but the target, which is escaped as HyperText Markup Language (HTML).
With the option off, every redirect is the `302` that ADR 0004 describes.

## Consequences

- A tenant's sign-in no longer sends a browser to another site without a click on a page that names the site and says that this is a test mock.
- A CI job that signs in against an application on its own runner (`localhost`, `127.0.0.1`, or a `.localhost` or `.test` name) gets ORCID's `302` unchanged; the conformance suite's round trip to `http://localhost:8080/callback` passes against a tenant.
- A test that signs in to a tenant with a public redirect address, such as a preview deployment's, gets the page and must follow its link; the code in it is valid for ten minutes, and the sign-in has already set the session cookie.
- The hosted mode deviates from ORCID here, and the README's list of orcid-mock's own choices says so; every other way of running the mock, and the conformance suite against ORCID's sandbox, is unchanged.
- The host is the one the URL Standard gives, which is what a browser goes to, not the one the redirect-matching pattern reads: `http://evil.example\@localhost/` is `evil.example`.
  A scheme other than http and https is never direct.
- A tenant that registers a `javascript:` address gets no link to click: the page shows it as text, and the Content Security Policy would stop it running even as a link.

## Alternatives considered

- **Let a hosted tenant register only loopback and `.test` addresses:** it refuses a public redirect address outright, where the page costs one click, and the fixture schema is shared by every way of running the mock, so the hosted mode would need one of its own.
- **A page before every redirect, loopback included:** it breaks every headless driver and the conformance suite's round trip, which follow the `302` without a browser.
- **The page in every mode:** a deviation from ORCID that buys nothing where the deployer registers its own redirect addresses.
- **A timed redirect, by a `meta refresh` or a script:** a script breaks the Content Security Policy, and a timed redirect still carries off a visitor who does not read the page.
- **An address allowlist per tenant, approved by the operator:** an operator step for every new client, which self-service creation exists to avoid.

## Receipts

- Risk R18, finding M2 of the hosted security review (card C4), the lead's ruling lead-c4-1, and the owner's answer QH2, all of 2026-12-01, in the production plan pack (`.context/plans/production/`).
- Request for Comments (RFC) 6761, sections 6.2 (`.test`) and 6.3 (`.localhost`): https://www.rfc-editor.org/rfc/rfc6761
- The URL Standard's parser, which reads `\` as `/` in an http address: https://url.spec.whatwg.org/#authority-state
- `src/oauth/interstitial.ts`, `tests/oauth-interstitial.test.ts`, and the redirect interstitial cases of `tests/hosted-worker.test.ts` implement this decision.
