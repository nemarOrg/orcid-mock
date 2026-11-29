# orcid-mock-testing

Test helpers for [orcid-mock](https://github.com/nemarOrg/orcid-mock), an ephemeral mock of the Open Researcher and Contributor ID (ORCID) service:
a client for its admin API, a Testcontainers module, and a pytest plugin.
The [main README](https://github.com/nemarOrg/orcid-mock#test-helpers) has the guide, copy-pasteable examples, and the rules for `ORCID_MOCK_URL`, `ORCID_MOCK_IMAGE`, and `ORCID_MOCK_ADMIN_TOKEN`.

```bash
uv add --dev orcid-mock-testing
```

Python 3.11 or later, and a Docker daemon on the machine that runs the tests (unless `ORCID_MOCK_URL` names a running instance).
The import name is `orcid_mock`.

| Import | Provides |
|---|---|
| `orcid_mock.client.OrcidMockClient(base_url, *, admin_token=None)` | `health`, `reset`, `users`, `user`, `create_user`, `put_user`, `delete_user`, `put_client`, `advance_clock`, and `sign_in`, the headless sign-in that returns the token response |
| `orcid_mock.container.OrcidMockContainer(image=None, *, users=None, admin_token=None)` | a `testcontainers` `DockerContainer` that publishes the mock on a port chosen up front; `with_users`, `with_admin_token`, and after `start()` a `base_url` and a ready `client` |
| `orcid_mock.pytest_plugin` | registered with pytest on install: the session-scoped `orcid_mock` fixture, the function-scoped `orcid_mock_reset` fixture, and the options `--orcid-mock-image` and `--orcid-mock-users` |

The default image is `ghcr.io/nemarorg/orcid-mock:<this package's version>`, because the helpers are released in lockstep with the server.

A mock started with an admin token (`ADMIN_TOKEN` or `--admin-token-file`) refuses an admin call without it.
The client and the container take it from `admin_token`, or else from `ORCID_MOCK_ADMIN_TOKEN`, and send it as `Authorization: Bearer <token>` on the admin calls only;
a container started with one gets it as `ADMIN_TOKEN`.
An empty value counts as not given in every entry point (`admin_token: ""` and `with_admin_token("")` included), so the variable still applies; with neither, nothing changes.
A token with a character that is not visible American Standard Code for Information Interchange (ASCII), such as a space or a trailing newline, raises before any request, with a message that names `ORCID_MOCK_ADMIN_TOKEN` and never the value.
With `ORCID_MOCK_URL` set, the setup makes one admin call after the health check, so a missing or wrong token fails there and not in the first test.
A refused token raises `OrcidMockError` with status 401 and a message that names `ORCID_MOCK_ADMIN_TOKEN`, never the token.
