# Security policy

## Reporting a vulnerability

Report a vulnerability privately through GitHub's private vulnerability reporting:
open [the repository's Security tab](https://github.com/nemarOrg/orcid-mock/security) and choose "Report a vulnerability",
or go straight to [the report form](https://github.com/nemarOrg/orcid-mock/security/advisories/new).
Please do not open a public issue or pull request for a vulnerability.

Say which version or image tag you ran, what you did, what you expected, and what happened.
Security fixes go to the latest minor release of the latest major version.

## Threat model

orcid-mock is a test tool: by default its admin API has no authentication, so anyone who can reach it can read every fixture user and client secret and reset or rewrite all state.
It is meant for loopback or an isolated continuous integration (CI) network, never for an address that untrusted callers can reach.
A web page in a browser on the same machine cannot use it: the admin API refuses a foreign `Origin` and any `Host` that is neither a loopback name nor the host of `PUBLIC_BASE_URL`, which stops cross-origin pages and Domain Name System (DNS) rebinding pages alike ([Architecture Decision Record (ADR) 0009](.context/decisions/0009-admin-changes-and-live-state.md)); only `GET /__admin/health` answers any `Host`.
An optional bearer token, `ADMIN_TOKEN` or `--admin-token-file`, closes the server's admin API to anyone without it ([ADR 0014](.context/decisions/0014-admin-token-baseline-and-body-cap.md)):
it is optional for loopback and CI, where it is off unless set.
`orcid-mock serve` (the command line, the binary, and the image) and the self-hosted Worker entry enforce it before the router, on the path as the router decodes it, so neither a percent-encoded path nor a routing bug can skip it, and the admin router's own middleware checks it again;
the Worker entry requires the token, and answers every request `500` until it has a valid one.
The server keeps only the token's Secure Hash Algorithm 256 (SHA-256) digest and compares digests in constant time; the token never appears on a command line, and beyond loopback it belongs on an `https` address.

## Self-hosted Worker

A self-hosted Worker on Cloudflare (README, "Self-hosted on Cloudflare") is reachable from the internet, so it requires `ADMIN_TOKEN`:
without a token of at least 32 visible American Standard Code for Information Interchange (ASCII) characters it serves nothing, and with one it refuses every admin call but the health check that lacks it.

- Rotate the token with a new secret and then a deploy that restarts the object, and update `ORCID_MOCK_ADMIN_TOKEN` wherever it is set:
  ```bash
  NEW="$(openssl rand -hex 32)"
  printf %s "$NEW" | bun x wrangler@4 secret put ADMIN_TOKEN
  bun x wrangler@4 deploy --durable-objects-code-update-mode immediate
  ```
  A new secret is a new version of the Worker, and an active Durable Object can keep its old version, and so accept the old admin token, for up to 300 seconds after a deploy, which is Cloudflare's default; the second command makes the object restart on the new version at once ([Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/), read 2026-11-30).
  Without it, the old token keeps working until the object hibernates or those 300 seconds pass.
- Keep fixture data fictional.
  The token guards only the admin API: anyone who learns the Worker's address can use its OAuth flow and record API, sign in as any fixture user with `login_as`, and read whatever the fixture makes public, as with any mock reachable on the network.
- Every value a public request makes the store keep is bounded, and request bodies are capped at 2 MiB, so one request cannot fill the storage.
  Nor can request traffic grow it without bound: expired authorization codes and sessions are deleted as new ones are written, and each client keeps at most its newest 10,000 tokens, so a client that gets another loses its oldest.
  Anyone who holds a client's secret, which for the starter clients is public, can therefore push that client's older tokens out.
  What remains is those tokens, the codes issued in the last ten minutes, and the sessions started in the last 24 hours, so the live codes scale with the request rate times ten minutes, and the sessions with the rate times 24 hours.
- Keep `workers_dev = false` unless you mean to use the `workers.dev` address, and route the Worker deliberately.
- Cloudflare Access may sit in front of the Worker to keep it private; a test client then needs an Access service token.
