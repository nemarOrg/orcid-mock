# @nemar-org/orcid-mock-testing

Test helpers for [orcid-mock](https://github.com/nemarOrg/orcid-mock), an ephemeral mock of the Open Researcher and Contributor ID (ORCID) service:
a typed client for its admin API, a Testcontainers module, and Playwright fixtures.
The [main README](https://github.com/nemarOrg/orcid-mock#test-helpers) has the guide, copy-pasteable examples, and the rules for `ORCID_MOCK_URL`, `ORCID_MOCK_IMAGE`, and `ORCID_MOCK_ADMIN_TOKEN`.

## Install

The package ships compiled JavaScript (ES modules) with declarations, so it loads under Node 22 or later and under Bun 1.4 or later.
Both peer dependencies are optional, and each is needed only by the entry point that uses it.

```bash
bun add -d @nemar-org/orcid-mock-testing
bun add -d testcontainers      # ./testcontainers, and the Playwright fixture's containers
bun add -d @playwright/test    # ./playwright
```

## Entry points

| Import | Provides |
|---|---|
| `@nemar-org/orcid-mock-testing/client` | `OrcidMockClient(baseUrl, { adminToken })`: `health`, `reset`, `users`, `user`, `createUser`, `putUser`, `deleteUser`, `putClient`, `advanceClock`, `publicBaseUrl`, and `signIn`, the headless sign-in that returns the token response; it ignores proxy variables |
| `@nemar-org/orcid-mock-testing/testcontainers` | `OrcidMockContainer` (`withUsers`, `withImage`, `withAdminToken`, `start()` returning a container with `baseUrl` and a ready `client`), `OrcidMockStartError`, and `startOrConnect()`, which uses `ORCID_MOCK_URL` when it is set and starts a container otherwise |
| `@nemar-org/orcid-mock-testing/playwright` | the `test` and `expect` of a fixture set for `@playwright/test` (`orcidMock`, `signInAs`), and `signInAs(page, iD, { baseUrl })` for any Playwright `Page` |

The default image is `ghcr.io/nemarorg/orcid-mock:<this package's version>`, because the helpers are released in lockstep with the server.

A mock started with an admin token (`ADMIN_TOKEN` or `--admin-token-file`) refuses an admin call without it.
The client, the container, and `startOrConnect` take it from the `adminToken` option, or else from `ORCID_MOCK_ADMIN_TOKEN`, and send it as `Authorization: Bearer <token>` on the admin calls only;
a container started with one gets it as `ADMIN_TOKEN`.
An empty value counts as not given in every entry point (`adminToken: ""` and `withAdminToken("")` included), so the variable still applies; with neither, nothing changes.
A token with a character that is not visible American Standard Code for Information Interchange (ASCII), such as a space or a trailing newline, throws before any request, with a message that names `ORCID_MOCK_ADMIN_TOKEN` and never the value.
With `ORCID_MOCK_URL` set, the setup makes one admin call after the health check, so a missing or wrong token fails there and not in the first test.
A refused token throws `OrcidMockError` with status 401 and a message that names `ORCID_MOCK_ADMIN_TOKEN`, never the token.
