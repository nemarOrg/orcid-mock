# orcid-mock

An ephemeral mock of the Open Researcher and Contributor ID (ORCID) service for tests and continuous integration (CI):
the OAuth 2.0 authorization-code flow, OpenID Connect, and the public record application programming interface (API),
with users defined in a JSON file and all state kept in memory.

Status: the first minimum viable product (MVP1) is complete ([epic #1](https://github.com/nemarOrg/orcid-mock/issues/1)); releases are listed on the [GitHub Releases](https://github.com/nemarOrg/orcid-mock/releases) page.
See [`.context/plan.md`](.context/plan.md) for the roadmap and [`.context/research.md`](.context/research.md) for the findings behind it.

## Contents

- [Which way to run it](#which-way-to-run-it): the four distribution paths
- [Quick start](#quick-start)
- [What it does](#what-it-does) and [Why](#why)
- [Install and run](#install-and-run): `bunx`, a container, a binary, a GitHub Action, a `services:` container, a self-hosted Worker on Cloudflare, and the hosted service (from 1.2.0)
- [Run it from a checkout](#run-it-from-a-checkout): the settings, the users file, and the admin API
- [Test helpers](#test-helpers) for Node and Python
- [OAuth](#oauth), [OpenID Connect](#openid-connect), and the [Record API](#record-api)
- [Conformance](#conformance): one suite against the mock and ORCID's sandbox
- [What comes after MVP1](#what-comes-after-mvp1), [Versioning](#versioning), [Contributing](#contributing), and [License](#license)

## Which way to run it

One codebase, four ways to run it, in order of how much you control:

| Path | Who it suits | What you run | Status |
|---|---|---|---|
| 1. A local process | a developer or a test suite on one machine | [`bunx orcid-mock`](#with-bunx), [a container](#as-a-container), or [a binary](#as-a-binary) | available from 1.0.0 |
| 2. A CI service container | a GitHub Actions job that needs a fresh instance | [the GitHub Action](#as-a-github-action) or [a `services:` container](#as-a-services-container) | available from 1.0.0 |
| 3. A self-hosted Worker | a team that wants a private instance on its own Cloudflare account | [`bun x wrangler@4 deploy`](#self-hosted-on-cloudflare) from a checkout | available from 1.1.0 |
| 4. Hosted by the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) | anyone who only wants to point a staging system somewhere, with nothing to install | [one `POST /tenants`](#hosted-service) from the CI job | opens with the production deploy that follows the 1.2.0 release |

Every path is controlled the same way: the users file, `PUBLIC_BASE_URL`, and the admin API; the hosted path adds a tenant token and a time-to-live.
Path 3 keeps its state in a Durable Object on your Cloudflare account, so it outlives requests and deploys; see [Self-hosted on Cloudflare](#self-hosted-on-cloudflare).

## Quick start

Run the mock with its starter users, either from the npm package or from a checkout of this repository (both need Bun 1.4 or later, and each runs in the foreground, so use one and leave it running).
From the package:

```bash
bunx orcid-mock
```

Or from a checkout:

```bash
bun install && bun run src/main.ts
```

It listens on `http://127.0.0.1:9700` and prints one line on stdout when it is ready.
From another terminal, check that it is up:

```bash
curl -s http://127.0.0.1:9700/__admin/health
# {"status":"ok","users":3,"clients":2}
```

Then sign in as a user with no browser, in three commands.
`login_as` skips the sign-in page, so the redirect's `Location` header carries the code, and the code is exchanged for tokens ([the same round trip, explained](#a-headless-round-trip)):

```bash
BASE=http://127.0.0.1:9700
ORCID=$(curl -s $BASE/__admin/users | grep -o '"orcid":"[^"]*"' | head -1 | cut -d'"' -f4)
CODE=$(curl -si "$BASE/oauth/authorize?client_id=APP-ORCIDMOCK000001&response_type=code&scope=/authenticate&redirect_uri=http://localhost:3000/callback&login_as=$ORCID" | sed -n 's/^[Ll]ocation:.*[?&]code=\([0-9A-Za-z]*\).*/\1/p')
curl -s -X POST $BASE/oauth/token -d grant_type=authorization_code -d code=$CODE -d client_id=APP-ORCIDMOCK000001 -d client_secret=orcid-mock-secret --data-urlencode redirect_uri=http://localhost:3000/callback
# {"access_token":"82b915f4-...","refresh_token":"d6e12d69-...","scope":"/authenticate","name":"A. Fennimore","orcid":"0009-9814-3544-3504","token_type":"bearer","expires_in":631138518}
```

A test does the same with one call, `signIn` (`sign_in` in Python), from the [Node and Python helpers](#test-helpers).
A container, a binary, and a GitHub Action run the same server: see [Install and run](#install-and-run).

## What it does

- The authorization-code flow with a sign-in page that lists the fixture users, a `login_as` shortcut for headless drivers, ORCID's redirect matching, and an unmodified `state` round trip ([OAuth](#oauth)).
- The token endpoint with ORCID's non-standard response (`orcid` and `name` alongside the access token), refresh and client-credentials grants, revocation, and ORCID's error bodies, status codes, and key order.
- OpenID Connect: a discovery document byte-identical to ORCID's apart from the base URL, the JSON Web Key Set (JWKS), an RS256 (RSA with SHA-256) identity (ID) token whose `sub` is the iD, and userinfo ([OpenID Connect](#openid-connect)).
- The public v3.0 record reads, projected from the users file with ORCID's wire shapes, per-item visibility, grouping and ordering, `Accept` negotiation, record states, and error codes ([Record API](#record-api)).
  Search, Extensible Markup Language (XML), and the summary and citation variants are not served.
- Checksum-valid iDs (ISO/IEC 7064 MOD 11-2) minted for fixtures, and an admin API to reset the server, add, replace, and remove users, register clients, and move the clock.
- Five ways to run it (`bunx`, a container, a binary, a GitHub Action, a `services:` container) and client helpers for Node (Testcontainers, Playwright) and Python (Testcontainers, pytest) ([Install and run](#install-and-run), [Test helpers](#test-helpers)).
- A [conformance suite](#conformance) that holds the mock to ORCID's sandbox and drives a brand-new sign-up end to end in CI, with no browser.

## Why

ORCID's sandbox is shared, cannot be reset from an API, delivers mail only to one throwaway provider, and needs real accounts,
so nobody can drive a brand-new ORCID sign-up from an automated test.
No open-source project mocks ORCID's identity layer and its record API together:
ORCID retired its own mock in 2012, and the generic OAuth and OpenID Connect mocks would still need the whole ORCID surface built on top.
It was built first for NEMAR, whose command-line sign-in goes through ORCID, and it is meant for anyone with the same problem.

## Install and run

One codebase runs as a `bunx` command, a container, a binary, a GitHub Action, a `services:` container, and a Worker on your own Cloudflare account.
All of them take the same settings (a users file, `PUBLIC_BASE_URL`, and the admin API), described under [Run it from a checkout](#run-it-from-a-checkout).

### With `bunx`

Bun 1.4 or later is required: the package ships TypeScript and starts with `#!/usr/bin/env bun`, so Node cannot run it.

```bash
bunx orcid-mock                              # serve the starter users on http://127.0.0.1:9700
bunx orcid-mock fixture --out users.json     # write the starter users file to edit
bunx orcid-mock --users users.json           # serve your own file
```

The package also exports `createApp` from `orcid-mock` and `createMockApp` (a users file in, an app and its store out) from `orcid-mock/bootstrap`, both portable (Web APIs only, for a Worker or any `fetch` host),
`startServer` from `orcid-mock/server` (Bun only), the self-hosted Worker from `orcid-mock/worker` ([From your own Wrangler project](#from-your-own-wrangler-project)), and the users-file JSON Schema and example as `orcid-mock/fixtures/users.schema.json` and `.../users.example.json`.

### As a container

```bash
docker run --rm -p 127.0.0.1:9700:9700 \
  -e PUBLIC_BASE_URL=http://localhost:9700 \
  -e USERS_FILE=/fixtures/users.json \
  -v "$PWD/users.json:/fixtures/users.json:ro" \
  ghcr.io/nemarorg/orcid-mock:1
```

- **Set `PUBLIC_BASE_URL`.**
  Inside a container the default would be `http://127.0.0.1:9700`, which is not an address a caller outside the container can use, and every URL the mock emits (the issuer, redirects, links) is built from it.
  Set it to the address your application uses to reach the mock.
- **Publish the port on loopback** (`-p 127.0.0.1:9700:9700`), as above.
  A bare `-p 9700:9700` listens on every interface of the host, and the admin API behind it has no authentication unless `ADMIN_TOKEN` is set:
  it returns every user in the file and every client secret, and lets anyone who can reach it reset or rewrite all state.
- Tags: `1.2.3`, `1.2`, `1`, and `latest`; a prerelease such as `1.2.3-rc.1` gets only its exact tag.
  The image is multi-arch (`linux/amd64` and `linux/arm64`), runs as `nonroot` on a distroless base with no shell, and holds one file, `/orcid-mock`.
- The image sets `HOST=0.0.0.0` and `PORT=9700`, since the container's network is the boundary.
  Its health check runs `/orcid-mock health` (there is no `curl`, and no shell for `docker run --health-cmd`), which checks `http://127.0.0.1:$PORT`, so it follows a `PORT` override.
- Without `USERS_FILE` it serves the bundled starter users.
  A mounted users file must be readable by user `nonroot` (uid 65532).
- [`docker-compose.yml`](docker-compose.yml) is a ready example: `docker compose up --wait`.

### As a binary

Each GitHub Release attaches one file per platform and a `SHA256SUMS` file: `orcid-mock-linux-x64`, `orcid-mock-linux-arm64`, `orcid-mock-linux-x64-musl`, `orcid-mock-linux-arm64-musl`, `orcid-mock-darwin-x64`, `orcid-mock-darwin-arm64`, `orcid-mock-windows-x64.exe`, and `orcid-mock-windows-arm64.exe`.
Nothing needs installing to run one; it embeds the Bun runtime and the starter users.

```bash
base=https://github.com/nemarOrg/orcid-mock/releases/latest/download
curl -fsSLO "$base/orcid-mock-linux-x64" -O "$base/SHA256SUMS"
grep ' orcid-mock-linux-x64$' SHA256SUMS | sha256sum -c -     # macOS: shasum -a 256 -c -
chmod +x orcid-mock-linux-x64
./orcid-mock-linux-x64 --users users.json
```

- The `-musl` builds are for Alpine, which needs `apk add libstdc++ libgcc` first.
- A binary does not read `.env` or `bunfig.toml` from the directory it runs in.
- The binaries are not code-signed beyond macOS's ad hoc signature, so a macOS browser download may need `xattr -d com.apple.quarantine <file>`, and Windows SmartScreen may ask once.
- Each release also carries GitHub build provenance attestations, for the binaries and for the image:
  ```bash
  gh attestation verify orcid-mock-linux-x64 --repo nemarOrg/orcid-mock
  gh attestation verify oci://ghcr.io/nemarorg/orcid-mock:1.2.3 --repo nemarOrg/orcid-mock
  ```

### As a GitHub Action

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: nemarOrg/orcid-mock@v1
    with:
      users-file: ci/orcid-users.json   # optional; the bundled starter users when omitted
  - run: bun test                       # ORCID_API_BASE, ORCID_PUB_API_BASE, and ORCID_MOCK_URL are set
```

The step runs the image and waits (up to 60 seconds) for it to report healthy; if it does not, the step prints the container logs and fails.
Then it exports `ORCID_API_BASE`, `ORCID_PUB_API_BASE`, and `ORCID_MOCK_URL` (all the same base URL) to the rest of the job, and sets the same values as step outputs (`orcid-api-base`, `orcid-pub-api-base`, `orcid-mock-url`) along with `container-id`.

| Input | Default | Meaning |
|---|---|---|
| `version` | `1` | Image tag to run: `1`, `1.2`, `1.2.3`, or `latest`. The default is the Action's own major, so `@v1` runs the 1.x line; the release workflow refuses a release whose major differs from it. |
| `users-file` | none | Path in your workspace to a users file, mounted read-only and readable by every user; the starter users when empty. |
| `port` | `9700` | Port published on the runner's loopback interface. |
| `public-base-url` | `http://localhost:<port>` | The URL your application uses to reach the mock; it becomes the issuer and the base of every absolute URL. It must be an `http` or `https` URL with no whitespace or control characters (the Action refuses anything else, since the value is written to `GITHUB_ENV`); trailing slashes are removed. |
| `image` | `ghcr.io/nemarorg/orcid-mock` | Image repository without a tag, for running a locally built image. |

Linux runners only, because the image is a Linux container.
A composite action has no post step, so the container is not stopped by the action: it lives until the job ends, and `docker rm -f "${{ steps.<id>.outputs.container-id }}"` stops it sooner.
Reset between tests with `curl -X POST "$ORCID_MOCK_URL/__admin/reset"`.
The Action runs the published image, so the runner must be able to reach `ghcr.io`.

### As a `services:` container

```yaml
services:
  orcid:
    image: ghcr.io/nemarorg/orcid-mock:1
    ports: ["9700:9700"]
    env:
      PUBLIC_BASE_URL: http://localhost:9700
```

This `ports` line publishes on every interface, which is acceptable only because a hosted runner is a fresh, single-job machine; anywhere else, publish on loopback as above.
The image defines its own health check, `/orcid-mock health`, and a runner waits for a service container's health check before the first step.
An `options: --health-cmd` is not needed, and none could run the real command: Docker runs that form through `/bin/sh`, which the image does not have.
A `services:` container starts before your repository is checked out, so it can serve only the bundled starter users; to serve your own file, use [the Action](#as-a-github-action) after `actions/checkout`.

Point your application at it with the same variables you use for the sandbox (for NEMAR: `ORCID_API_BASE` and `ORCID_PUB_API_BASE`).

### Self-hosted on Cloudflare

From 1.1.0, path 3 is one private orcid-mock on your own Cloudflare account that keeps its users, clients, tokens, sessions, and signing key across requests, restarts, and deploys.
[`src/worker.ts`](src/worker.ts) is a Worker that checks its settings and forwards every request to one SQLite-backed Durable Object, `OrcidMockTenant`, which holds the app and its store
(Architecture Decision Records [0011](.context/decisions/0011-cloudflare-durable-objects-hosting.md) and [0012](.context/decisions/0012-durable-object-store.md)).
You need a Cloudflare account (the Free plan is enough to try it), Bun, and a checkout of a release tag from `v1.1.0` on.

```bash
git clone --branch v1.2.0 https://github.com/nemarOrg/orcid-mock && cd orcid-mock
bun install
bun x wrangler@4 login
# In wrangler.toml, set PUBLIC_BASE_URL under [vars] to the URL callers will use, then:
bun x wrangler@4 deploy --domain orcid-mock.example.com    # or --route, on a zone you have
export URL=https://orcid-mock.example.com ADMIN_TOKEN="$(openssl rand -hex 32)"   # keep the token
printf %s "$ADMIN_TOKEN" | bun x wrangler@4 secret put ADMIN_TOKEN
curl -s "$URL/.well-known/openid-configuration" | jq -r .issuer    # prints $URL
```

- **Two settings, or nothing is served.**
  `PUBLIC_BASE_URL` is a variable: it becomes the issuer and the base of every URL the mock emits, and is never taken from the request.
  `ADMIN_TOKEN` is a secret that follows the rules of [the setting](#run-it-from-a-checkout), at least 32 characters, and `wrangler secret put` deploys it at once.
  Without either, every request answers `500 {"error":"misconfigured"}` with a message that names the missing or refused setting and never shows the token.
- **Where it answers.**
  `wrangler.toml` keeps `workers_dev = false`, so the Worker is reachable only where you route it: a custom domain (`--domain`) or a route on a zone you have (`--route`).
  To use the `workers.dev` address instead, set `workers_dev = true`; the first deploy prints the address, which is then your `PUBLIC_BASE_URL`.
  Cloudflare's Browser Integrity Check sits in front of `workers.dev` and refuses some default library `User-Agent` values (error 1010), so send a descriptive one.
  A path in `PUBLIC_BASE_URL`, for a route such as `example.com/orcid/*`, is removed from each request before the app sees it, and any other path answers `404 {"error":"not_found"}`.
- **The admin API needs the token**, as `Authorization: Bearer <token>` on every call except `GET /__admin/health` ([The admin API](#the-admin-api)).
  The first request seeds the bundled starter users; load your own users file with `PUT /__admin/baseline`, and `POST /__admin/reset` returns to the last upload:
  ```bash
  curl -s -X PUT "$URL/__admin/baseline" -H "Authorization: Bearer $ADMIN_TOKEN" \
    -H 'Content-Type: application/json' --data-binary @users.json
  ```
- **Users at deploy time**, from 1.2.0, are the optional secret `BASELINE_JSON`: a users file, clients included, that the mock starts with in place of the starter users, for a Worker whose admin API you cannot or do not want to call ([ADR 0030](.context/decisions/0030-deploy-time-baseline.md)).
  `ADMIN_TOKEN` stays required.
  ```bash
  bun x wrangler@4 secret put BASELINE_JSON < users.json
  ```
  - It is loaded when it changes, and only then: a new value replaces the baseline and resets the mock to it, as `PUT /__admin/baseline` does, and the same value keeps every user, token, and session across restarts and deploys.
    The first value replaces whatever baseline the mock has.
  - A baseline you upload with `PUT /__admin/baseline` stays until `BASELINE_JSON` changes.
    Removing the secret changes nothing, and neither does setting the same value again, also after removing it; to return to that value after an upload, upload it.
  - Cloudflare allows [5 kilobytes for each secret or variable](https://developers.cloudflare.com/workers/platform/limits/#environment-variables) (read 2026-12-25), about 20 users with a name, an iD, and an email, so send it without whitespace when it is close (`jq -c . users.json | bun x wrangler@4 secret put BASELINE_JSON`), and upload a larger file instead.
    The file otherwise follows [the users file's rules and limits](#the-users-file).
  - A value that is empty, not text, or not a valid users file answers every request `500 {"error":"misconfigured"}`, and leaves what is stored as it was.
    The message names `BASELINE_JSON` and the fields that are wrong and quotes none of the value; `bunx orcid-mock --users users.json` prints each problem on your machine.
  - As with the token below, an active object can keep the old value for up to 300 seconds.
- **Rotating the token** takes a deploy after the new secret: an active Durable Object can keep its old version, and so accept the old admin token, for up to 300 seconds after a deploy, which is Cloudflare's default ([Durable Objects code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/), read 2026-11-30).
  An immediate code update restarts it on the new token at once:
  ```bash
  NEW="$(openssl rand -hex 32)"
  printf %s "$NEW" | bun x wrangler@4 secret put ADMIN_TOKEN
  bun x wrangler@4 deploy --durable-objects-code-update-mode immediate
  ```
  Then set `ORCID_MOCK_ADMIN_TOKEN` to the new token wherever it is used.
- **Request bodies are capped at 2 MiB** (`413`), not the server's 8 MiB, because a Worker has 128 MB of memory and parsing a users file takes many times its size.
- **The conformance suite runs against it** as [against a local mock](#against-the-mock), with the token on the admin calls; its round trip resets the mock:
  ```bash
  CONFORMANCE_TARGET=mock ORCID_API_BASE="$URL" ORCID_PUB_API_BASE="$URL" \
    ORCID_CLIENT_ID=APP-ORCIDMOCK000001 ORCID_CLIENT_SECRET=orcid-mock-secret ORCID_MOCK_ADMIN_TOKEN="$ADMIN_TOKEN" \
    ORCID_PUBLIC_ID="$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" "$URL/__admin/users" | jq -er '[.[] | select(.name.visibility == "public")][0].orcid')" \
    bun run conformance
  ```
- **Plans.** Every request is both a Worker request and a Durable Object request, and every sign-in writes several rows, so the Free plan's daily allowance (100,000 requests of each kind, 100,000 rows written) suits trying it; a busy CI setup belongs on the Workers Paid plan.
- **Upgrading** is deploying a later tag over it: the store migrates its storage forward on its first request, and an earlier release cannot open storage that a later one migrated.
  The binding `TENANT` and the class name `OrcidMockTenant` never change, because the storage belongs to them.
- **Removing it:** `bun x wrangler@4 delete` deletes the Worker "and all associated Cloudflare developer platform resources" ([Wrangler's documentation](https://developers.cloudflare.com/workers/wrangler/commands/workers/#delete)).
- `bun x wrangler@4` runs the current Wrangler 4.
  The repository pins Wrangler 4.116.0 for its own tests only, because later releases depend on a Miniflare that its test harness cannot run under Bun;
  `bun x wrangler deploy --dry-run --outdir dist/worker` bundles the Worker with that pin, and [`tests/worker.test.ts`](tests/worker.test.ts) and [`tests/worker-persistence.test.ts`](tests/worker-persistence.test.ts) run the bundle in workerd, the runtime Cloudflare uses.

[`SECURITY.md`](SECURITY.md) has what to keep in mind for a mock on the internet.

#### From your own Wrangler project

From 1.2.0 the package exports the Worker as `orcid-mock/worker`, so a project of your own can depend on it instead of deploying from a checkout, for example to pin its version or to reach it from another of your Workers through a service binding.
Add the package (`bun add orcid-mock`), re-export the Worker and its Durable Object class from the project's entry, and declare the binding and the class as this repository's [`wrangler.toml`](wrangler.toml) does:

```ts
// index.ts
export { default, OrcidMockTenant } from "orcid-mock/worker";
```

```toml
# wrangler.toml
name = "my-orcid-mock"
main = "index.ts"
compatibility_date = "2026-07-01"
workers_dev = false

[vars]
PUBLIC_BASE_URL = "https://orcid-mock.example.com"

[[durable_objects.bindings]]
name = "TENANT"
class_name = "OrcidMockTenant"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["OrcidMockTenant"]
```

A TypeScript project needs `"moduleResolution": "bundler"`, because the package ships its TypeScript sources with imports that have no file extension.
Your `tsc` checks those sources with your options, which `skipLibCheck` does not change: they pass with `strict` and the types that `wrangler types` generates, on TypeScript 5.9 and 7, but not with `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, or `erasableSyntaxOnly`.

Everything above holds for it: set `ADMIN_TOKEN`, and `BASELINE_JSON` if you want your own users, as secrets.
The Worker needs no compatibility flag, and [`tests/worker-package.test.ts`](tests/worker-package.test.ts) bundles such a project from the packed package.

### Hosted service

Path 4 gives a GitHub Actions job a tenant of its own, a mock with its own users, clients, tokens, signing key, and issuer, on a hostname that NEMAR runs, with no secret to keep and nothing to install.
Only jobs of the GitHub owners, organizations or users, on the service's allowlist create tenants: a job of another owner gets `403 {"error":"owner_not_allowed"}`; to ask for an owner to be listed, open an issue in this repository (Architecture Decision Record (ADR) [0024](.context/decisions/0024-creation-allowlist.md)).
The policy, its limits, and its operations are in Architecture Decision Records [0013](.context/decisions/0013-tenancy-and-issuer-urls.md) and [0015](.context/decisions/0015-hosted-policy.md).
Its address is `https://hosted.orcid-mock.dev`, which the examples below hold in `$HOSTED`.
It opens with the production deploy that follows the 1.2.0 release, and it is open once `$HOSTED/policy` shows the policy.
The service's own address, `$HOSTED/`, answers a static page that says what the service is, shows the block below with its own address, and links to the policy and this repository ([ADR 0028](.context/decisions/0028-hosted-landing-page.md)).
A job creates its tenant with a GitHub Actions OpenID Connect (OIDC) token whose audience is `orcid-mock-hosted`, which the job may request once it has `permissions: id-token: write`:

```bash
HOSTED=https://hosted.orcid-mock.dev
oidc="$(curl -sS -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=orcid-mock-hosted" | jq -er .value)"
tenant="$(curl -sS --fail -X POST -H "Authorization: Bearer $oidc" "$HOSTED/tenants")"
# {"base_url":"https://.../t/<id>","admin_token":"...","expires_at":"...","policy_url":"https://.../policy"}
URL="$(jq -er .base_url <<< "$tenant")" ADMIN_TOKEN="$(jq -er .admin_token <<< "$tenant")"
echo "::add-mask::$ADMIN_TOKEN"
```

- **The base URL is the tenant.**
  Point the application at it as at any mock (for NEMAR: `ORCID_API_BASE` and `ORCID_PUB_API_BASE`); its issuer is that URL, with its path, and the conformance suite runs against it [as against a local mock](#against-the-mock), with `ORCID_MOCK_ADMIN_TOKEN` set to the tenant's admin token.
  Anyone who has the URL can sign in to it and read what its fixture makes public, so keep its data fictional.
- **Redirects off your machine show a page.**
  A sign-in redirects at once only to an http or https address on `localhost`, a `.localhost` or `.test` name, 127.0.0.0/8, or `[::1]`, as the conformance suite's `http://localhost:8080/callback` is.
  Any other redirect address, such as a preview deployment's, gets a page with no script instead, and a test must follow its one link, "Continue to HOST", which carries the code and state ([ADR 0025](.context/decisions/0025-hosted-redirect-interstitial.md)).
- **The admin token** is in that answer and nowhere else; the service keeps only its digest.
  Every admin call needs it, as `Authorization: Bearer $ADMIN_TOKEN`, and it opens no other tenant.
  A tenant starts with the bundled starter users; load your own with `PUT $URL/__admin/baseline`, as on a [self-hosted Worker](#self-hosted-on-cloudflare).
- **A tenant lives 24 hours.**
  `POST $URL/__admin/renew` with its admin token moves its expiry to 24 hours from then, never past 7 days from its creation, and answers the new `expires_at` and `max_lifetime_reached`, which is `true` once no renewal can move it further.
  Past its expiry its URL answers `404`, whatever its storage still holds; an alarm deletes the tenant and everything in it, retrying the deletion when it fails, and the registry forgets the tenant then, or within two hours.
- **Delete it when the job is done.**
  `DELETE $URL/__admin/tenant` with its admin token deletes the tenant and everything in it at once and answers `204`; its URL then answers `404`.
  Each owner may hold 20 live tenants, so a job that deletes its own in a last step with `if: always()`, which runs whether or not the tests passed, leaves the place for the owner's next job; a deleted tenant still counts among the day's creations.
- **Limits.**
  A request body holds at most 256 kibibytes (`413`), and a tenant at most 200 users and 5 clients (`400 {"error":"limit_exceeded"}`); creations and requests have quotas too, all in [the hosted policy](.context/decisions/0015-hosted-policy.md).
  A token that is missing, expired, or meant for another audience answers `401`.
- **The policy.**
  The terms of the service are at `$HOSTED/policy`, which every creation's answer names as `policy_url`, and creating or using a tenant means accepting them; [`SECURITY.md`](SECURITY.md) copies them.

## Run it from a checkout

Bun only; there is nothing to build.

```bash
bun install
bun run src/main.ts                           # serve the bundled starter users
bun run src/main.ts id -n 3                   # three freshly minted ORCID iDs
bun run src/main.ts fixture --out users.json  # write the starter users file to edit
bun run src/main.ts --users users.json        # serve your own file
```

The server prints exactly one line on stdout once it is listening, and sends its logs (one JSON object per line) to stderr:

```json
{"event":"listening","url":"http://127.0.0.1:9700","port":9700}
```

Each setting comes from an environment variable or a flag; a flag wins, and an empty value counts as unset (`USERS_FILE=` serves the starter).
An invalid value, an unreadable users file, or a users file that fails validation prints the problem on stderr and exits with code 2.

| Variable | Flag | Default | Meaning |
|---|---|---|---|
| `PUBLIC_BASE_URL` | `--base-url` | `http://{host}:{port}` | Absolute `http` or `https` URL, with no query, fragment, or credentials; trailing slashes are stripped and a path prefix is kept. Every absolute URL the mock emits derives from it, never from the `Host` header; only the admin API reads `Host`, to refuse a foreign one. |
| `PORT` | `--port` | `9700` | `0` picks a free port; the readiness line reports the one it bound. |
| `HOST` | `--host` | `127.0.0.1` | Interface to bind. The admin API has no token unless `ADMIN_TOKEN` is set, so the default is loopback; `0.0.0.0` exposes it to the network, and the container image sets it only because the container's network is the boundary. |
| `USERS_FILE` | `--users` | the bundled starter | Path to a users file. |
| `LOG_LEVEL` | `--log-level` | `info` | `debug`, `info`, `warn`, or `error`. |
| `ADMIN_TOKEN` | `--admin-token-file` | none | The admin API's bearer token: at least 32 characters, all of them visible American Standard Code for Information Interchange (ASCII) characters, so no space, control character, or letter outside ASCII. The flag names a file that holds the token, read with one trailing line ending removed, and wins over the variable; no flag takes the token itself, since a command line shows in `ps` and in shell history. With `ADMIN_TOKEN` unset or empty and no flag, the admin API needs no token, as before; a token that breaks the rules, an empty `--admin-token-file` value, or an empty token file stops the server at start with a message that names the setting and never shows the value, so a path variable that was never set cannot leave the admin API open. See [The admin API](#the-admin-api). |

When `PUBLIC_BASE_URL` is unset, the base URL is built from the bound address: `http://127.0.0.1:{port}` for the default host, and also for a wildcard host (`0.0.0.0` or `::`).
Inside a container the bound address means nothing to a caller, so set `PUBLIC_BASE_URL` explicitly there.
A path prefix in `PUBLIC_BASE_URL` (`https://example.test/orcid`) is only used to build URLs: the server still routes at the root, so a reverse proxy must strip the prefix before forwarding.
The socket refuses a request body above 8 MiB, with a `413` or, for a chunked upload, a closed connection, before the app sees it.

The other commands are `orcid-mock schema [--out FILE]` (the JSON Schema for the users file), `orcid-mock health [--url URL]` (exit code 0 when `{URL}/__admin/health` answers 200 and 1 otherwise, printing nothing on success, for health checks in images without `curl`; without `--url` it checks `http://127.0.0.1:$PORT`, port 9700 when `PORT` is unset), `--version`, and `--help`.

### The users file

[`fixtures/users.example.json`](fixtures/users.example.json) is the bundled starter (regenerate it with `bun run example`), and [`fixtures/users.schema.json`](fixtures/users.schema.json) is the JSON Schema it names in its `$schema` line, so an editor validates and completes as you type.
`orcid-mock fixture` writes the same users with `$schema` pointing at the published schema URL, so the file works wherever you put it.
Field names are ORCID's own in snake_case, and a typo fails with its path.
Leave `orcid` empty and the mock mints a checksum-valid iD in the `0009-9...` block, the same one on every load, and one that does not change when you add other users.
An iD from any block is accepted if its checksum is right, for example `0000-0002-1825-0097`, ORCID's own fictional demo record.
Put-codes you leave out are assigned above the largest one in the file, and one you give is at most 2^52 (4503599627370496), here and in the admin API.
The rules a schema cannot express (checksums, duplicate iDs and emails, one primary email, a public or limited email being verified) are checked when the file loads.
A user or client holds at most 5,000 JSON values (every object, array, string, number, boolean, and null in it), and validation reports at most 100 issues, both orcid-mock's own limits (ADR [0016](.context/decisions/0016-fixture-size-limits.md)).
[ADR 0003](.context/decisions/0003-fixture-schema-and-id-minting.md) records the reasoning, including the small risk that a minted iD belongs to someone.

### The admin API

No cross-origin resource sharing (CORS), and no authentication unless `ADMIN_TOKEN` is set, so without a token keep the server on loopback:
anyone who can reach it can read every user and client secret and reset or rewrite all state.
A request that carries an `Origin` header other than the server's own (the origin of `PUBLIC_BASE_URL`) is refused with `403 {"error":"forbidden_origin"}`: browsers always send `Origin` on a cross-origin request, so a web page cannot reset or rewrite a local mock, while `curl` and test clients, which send none, are unaffected.
A request whose `Host` hostname is neither a loopback name (`localhost`, `127.0.0.1`, `::1`, `[::1]`) nor the hostname of `PUBLIC_BASE_URL` is refused with `403 {"error":"forbidden_host"}`:
a page reached through Domain Name System (DNS) rebinding is same-origin to the browser, so it sends no `Origin` on a `GET`, but its `Host` is the attacker's name.
A caller that reaches the mock by another name, such as another container, therefore needs `PUBLIC_BASE_URL` set to that name.
A missing or malformed `Host` is refused too; `GET /__admin/health` alone is exempt, so an orchestrator's probe sent to a pod address works (the `Origin` rule still applies to it).

With `ADMIN_TOKEN` or `--admin-token-file` set ([the settings](#run-it-from-a-checkout)), every request to `/__admin` or a path under it, except `GET /__admin/health`, must also carry `Authorization: Bearer <token>`, with the scheme `Bearer` in any letter case.
The exemption is for `GET` only: `HEAD /__admin/health` and every other method on that path need the token.
A missing, malformed, or wrong token is `401 {"error":"unauthorized"}` with `WWW-Authenticate: Bearer realm="orcid-mock-admin"`.
The token is checked after the `Origin` and `Host` rules, so a foreign `Host` is still `403 forbidden_host` with the right token.
All three rules run before the router, on the path as the router decodes it, so a percent-encoded spelling such as `/%5F%5Fadmin/users` is guarded like `/__admin/users`; the server keeps only a digest of the token and compares digests in constant time ([ADR 0014](.context/decisions/0014-admin-token-baseline-and-body-cap.md)).
The token travels on every admin call, so beyond loopback use an `https` address.
The health check of the command line, `orcid-mock health`, needs no token.

Users are read and written in the users-file form, with the minted iD and every put-code filled in, which is how a test learns them.
A body must be JSON with a JSON `Content-Type`; anything else is `400 {"error":"invalid_request"}`, and a body that fails validation is `400 {"error":"invalid_fixture","issues":[{"path","message"}]}`.
The `issues` list holds at most the first 100 issues and then, when there were that many, one more with the path `""` whose message begins `Validation stopped after 100 issues`.
A body over 8 MiB is refused by the server's socket (see the settings above) and by the app's own cap of the same size, which answers `413 {"error":"payload_too_large","max_bytes":N}` when it is the first to refuse: before reading the body when its `Content-Length` says it is too large, and otherwise as soon as the bytes that arrive pass the cap, whatever length the request declared.
A body that breaks off part way is `400 {"error":"invalid_request"}`.

| Request | Answer |
|---|---|
| `GET /__admin/health` | `200 {"status":"ok","users":n,"clients":n}`; exempt from the `Host` rule and the token, for `GET` only |
| `POST /__admin/reset` | `200`, same body as health; users, clients, and counters return to the baseline (the loaded file, or the last upload below), codes, tokens, and sessions are cleared |
| `PUT /__admin/baseline` | body: a users file, validated as `USERS_FILE` is, with the same limits; replaces the baseline and resets to it, so a later `reset` returns to it (a Worker has no file system); `200`, same body as health; a file that fails is `400 invalid_fixture` and changes nothing |
| `GET /__admin/users` | `200`, an array of users |
| `GET /__admin/users/{iD}` | `200` the user, or `404` |
| `POST /__admin/users` | create only; an omitted or empty `orcid` mints one; `201` with the user, or `409 {"error":"conflict"}` if the iD exists |
| `PUT /__admin/users/{iD}` | upsert; the path iD wins and a body `orcid` that differs is `400`; `201` or `200`; the user's codes, tokens, and sessions stay, since it is the same person edited |
| `DELETE /__admin/users/{iD}` | `204`, or `404`; also removes every code, token, and session issued to the iD, so a user created later with the same iD starts clean |
| `GET /__admin/clients`, `GET /__admin/clients/{client_id}` | `200` the clients (secret included) in users-file form, or `404` |
| `PUT /__admin/clients/{client_id}` | upsert a client, so an app under test on a random port can register its `redirect_uri`; `201` or `200`; a client that stops being a member loses limited reads, and cannot refresh with `/read-limited` |
| `POST /__admin/clock` | body `{"advance_seconds": n}` with a finite, non-negative `n`; moves the server's clock forward, so codes, tokens, and sessions expire without sleeping; `200 {"offset_ms": n}` is the new total offset; `reset` zeroes it |

Admin changes take effect on live state at once ([ADR 0009](.context/decisions/0009-admin-changes-and-live-state.md)).
A locked or deactivated user can no longer exchange a code, refresh, or call userinfo, and the record API answers 409; the tokens are not revoked, so unlocking the user lets a client carry on.
Deleting a user is the way to end their sessions and tokens.

## Test helpers

Helpers for tests that need a mock ORCID: a typed client for the admin API and the headless sign-in, a Testcontainers module that starts the image on a port it picks, Playwright fixtures, and a pytest plugin.
They are separate packages in this repository, [`clients/node`](clients/node) (`orcid-mock-testing` on npm) and [`clients/python`](clients/python) (`orcid-mock-testing` on the Python Package Index (PyPI), imported as `orcid_mock`), and carry the server's version, so the default image of a helper is the image of its own version ([ADR 0008](.context/decisions/0008-client-helpers.md)).

### The rules every helper follows

- **`ORCID_MOCK_URL`.**
  When it is set (the [GitHub Action](#as-a-github-action) sets it), the Playwright fixtures, `startOrConnect`, and the pytest fixtures use that running instance, start nothing, and never stop it.
  Handing them a users file is an error then, because a running instance's users cannot be set from outside: load them where it starts.
  The container classes themselves (`OrcidMockContainer`) always start a container.
  The mock's admin API refuses a `Host` that is neither a loopback name nor the host of its own `PUBLIC_BASE_URL` (`403 forbidden_host`), so the address in `ORCID_MOCK_URL` must be one of those, and a mock reached by another name needs `PUBLIC_BASE_URL` set to it ([The admin API](#the-admin-api)).
- **`ORCID_MOCK_ADMIN_TOKEN`.**
  A mock started with an admin token (`ADMIN_TOKEN` or `--admin-token-file`) refuses every admin call but `GET /__admin/health` without it.
  The clients, the container classes, `startOrConnect`, and the fixtures take the token from an explicit option (`adminToken` in Node, `admin_token` in Python) or else from this variable (the pytest fixtures read only the variable, so a token never lands on a command line), and send it as `Authorization: Bearer <token>` on the admin calls only, never to the OAuth or record endpoints.
  A container a helper starts with a token set gets it as `ADMIN_TOKEN`.
  A refusal (`401`) raises the helper's `OrcidMockError` with a message that names `ORCID_MOCK_ADMIN_TOKEN` and never the token.
  An empty value counts as not given everywhere, so the variable still applies; with neither the option nor the variable set, the helpers send no token, as before.
  A token with a character the mock never accepts (a space, a trailing newline) is refused before any request, with the same kind of message.
  With `ORCID_MOCK_URL` set, `startOrConnect` and the pytest fixtures make one admin call after the health check, so a missing or wrong token fails at setup.
- **`ORCID_MOCK_IMAGE`.**
  Otherwise a helper starts a container from this image, and the default is `ghcr.io/nemarorg/orcid-mock:<the helper's version>`.
  An explicit option (a constructor argument, `withImage`, `--orcid-mock-image`) wins over the variable, which wins over the default.
- **Starting a container.**
  The helper picks a free host port, binds the container's port 9700 to it on `127.0.0.1` only, and starts the image with `PUBLIC_BASE_URL=http://localhost:<port>` and `HOST=0.0.0.0`, because the mock never derives its address from the request.
  It waits for the readiness line on stdout, then for the published port to answer, and copies a users file into the container (mode 0644, so the file's own permissions do not matter).
  If the start fails, the error carries the tail of the container's output, which is where the server says why it exited.
  The Docker daemon must be on the machine that runs the tests.
- **Users files.**
  A path is read when you pass it (`withUsers` in Node, `with_users` and the constructor in Python), so a missing file fails there with an `OrcidMockStartError` naming it, and a second call replaces the first file.
- **Proxies.**
  A proxy named by `HTTP_PROXY` or `ALL_PROXY` must not capture the traffic to a mock on this machine, so the clients ignore those variables:
  the Python client sets `trust_env=False`,
  and the Node client talks through `node:http` with an agent of its own, because Bun's `fetch` sends even a request to localhost through `HTTP_PROXY` (checked on Bun 1.5.0) and Node's does when `NODE_USE_ENV_PROXY` is set.
  Your own code is not covered: an application under test that reaches the mock through a proxy needs `NO_PROXY=localhost`.
- **Reset.**
  `reset()` restores the loaded file: users, clients, counters, and the clock, and clears codes, tokens, and sessions.
  A client registered with `putClient` is dropped too, so register it again after a reset.
- **Sign-in.**
  `signIn` (`sign_in` in Python) is the headless sequence of [the round trip below](#a-headless-round-trip): `GET /oauth/authorize` with `login_as` without following the redirect, the code from `Location`, then `POST /oauth/token`.
  By default it uses the starter file's public client and `/authenticate`; any non-2xx answer is an `OrcidMockError` carrying the status and body, and a redirect that carries no code (an `error` fragment) is one with status 0.

### Testcontainers for Node

The package ships compiled JavaScript (ES modules) with declarations, so it loads under Node 22 or later and under Bun 1.4 or later.
`testcontainers` and `@playwright/test` are optional peer dependencies, each needed only by the entry point that uses it.

```bash
bun add -d orcid-mock-testing testcontainers
```

```ts
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
  OrcidMockContainer,
  type StartedOrcidMockContainer,
} from "orcid-mock-testing/testcontainers";

let mock: StartedOrcidMockContainer;

beforeAll(async () => {
  mock = await new OrcidMockContainer()
    .withUsers("fixtures/users.json") // optional: the starter users otherwise
    .start();
}, 120_000);
afterAll(() => mock.stop());
beforeEach(() => mock.client.reset());

test("a user can sign in", async () => {
  const alder = (await mock.client.users())[0];
  if (!alder) throw new Error("the starter file has users");
  const token = await mock.client.signIn({ orcid: alder.orcid });
  expect(token.orcid).toBe(alder.orcid);
  // Point the application under test at mock.baseUrl.
});
```

`OrcidMockClient` (from `orcid-mock-testing/client`, no dependencies) has `health`, `reset`, `users`, `user`, `createUser`, `putUser`, `deleteUser`, `putClient`, `advanceClock`, `publicBaseUrl`, and `signIn`.
`startOrConnect()` from the Testcontainers entry point does what the fixtures below do: it uses `ORCID_MOCK_URL` when that is set and starts a container otherwise.

### Playwright

```ts
// tests/signin.spec.ts
import { expect, test } from "orcid-mock-testing/playwright";

test("signs in with ORCID", async ({ page, orcidMock, signInAs }) => {
  await orcidMock.client.putClient("APP-MY-APP", {
    client_secret: "my-secret",
    redirect_uris: ["http://localhost:5173/auth/callback"],
  });
  const alder = (await orcidMock.client.users())[0];
  if (!alder) throw new Error("the starter file has users");

  await page.goto("http://localhost:5173/login"); // the app redirects to the mock
  await signInAs(page, alder.orcid); // waits for the sign-in page, clicks that user's button
  await expect(page.getByText(alder.orcid)).toBeVisible();
});
```

`orcidMock` is worker-scoped (one mock per worker, from `ORCID_MOCK_URL` or a container) and has `baseUrl`, `client`, and `publicBaseUrl()`; `signInAs(page, iD)` waits until the page is on `<address>/oauth/authorize` (the origin and the path, not the query), clicks the button whose accessible name holds the iD, and throws with the mock's answer if it refuses the sign-in (a locked user).
Set the container's image and users with `test.use({ orcidMockOptions: { image, users } })`.
`signInAs(page, iD, { baseUrl })` is also exported for a plain Playwright `Page`; `baseUrl` is the address the browser reaches the mock at and the address the mock puts in its own URLs (`PUBLIC_BASE_URL`), which are the same for a container and can differ for a running instance, so pass both as an array then (the fixture does).

- **Both runtimes.**
  Playwright's runner loads the package under Node and under Bun (`bun --bun x playwright test`); both are tested, with `@playwright/test` 1.66.
- **A running instance is shared.**
  Workers get a container each, but with `ORCID_MOCK_URL` every worker talks to the same mock and its state, so set `workers: 1` in `playwright.config.ts` and call `orcidMock.client.reset()` between tests (and register your client again after it).
- **Popups.**
  When the application signs in in a popup, pass the popup page: `const popup = await page.waitForEvent("popup"); await signInAs(popup, alder.orcid);`.
- **An application that must know the mock's address at start-up** (a `webServer` entry in `playwright.config.ts`) cannot wait for a worker's random port: start the mock yourself on a fixed port and set `ORCID_MOCK_URL` to it, as the [GitHub Action](#as-a-github-action) does.

### pytest

```bash
uv add --dev orcid-mock-testing
```

The plugin registers itself with pytest on install (the `pytest11` entry point) and needs Python 3.11 or later.

```python
# tests/test_signin.py
def test_a_user_can_sign_in(orcid_mock_reset):
    alder = orcid_mock_reset.users()[0]
    token = orcid_mock_reset.sign_in(alder["orcid"])
    assert token["orcid"] == alder["orcid"]
```

`orcid_mock` is a session-scoped fixture that yields the `OrcidMockClient` (`base_url` is the address to give the application under test); `orcid_mock_reset` is function-scoped, resets before the test, and yields the same client.
Choose the container with `pytest --orcid-mock-image ghcr.io/nemarorg/orcid-mock:1 --orcid-mock-users fixtures/users.json`.
Without the plugin, `orcid_mock.container.OrcidMockContainer` is a `testcontainers` `DockerContainer`:

```python
from orcid_mock.container import OrcidMockContainer

with OrcidMockContainer(users="fixtures/users.json") as mock:
    token = mock.client.sign_in(mock.client.users()[0]["orcid"])
```

## OAuth

`/oauth/authorize`, `/oauth/token`, and `/oauth/revoke` follow ORCID's OAuth 2.0 authorization-code flow; [OpenID Connect](#openid-connect) builds on it.
The starter file registers two clients with the secret `orcid-mock-secret` and the redirect URIs `http://localhost:3000/callback` and `http://127.0.0.1:3000/callback`:
`APP-ORCIDMOCK000001`, a public client, and `APP-ORCIDMOCK000002`, a member client that may also ask for `/read-limited`.
Register your own with `PUT /__admin/clients/{client_id}`.
[ADR 0004](.context/decisions/0004-oauth-surface-and-orcid-mock-choices.md) records the reasoning behind the choices below.

### A headless round trip

Add `login_as=<iD>` to the authorize request and the sign-in page is skipped:
the answer is a 302 whose `Location` carries the code.
Read it with `curl -i`, then exchange it.

```bash
BASE=http://127.0.0.1:9700
ORCID=$(curl -s $BASE/__admin/users | grep -o '"orcid":"[^"]*"' | head -1 | cut -d'"' -f4)

# 1. Sign in as that user and read the code from the Location header.
CODE=$(curl -si "$BASE/oauth/authorize?client_id=APP-ORCIDMOCK000001&response_type=code&scope=/authenticate&redirect_uri=http://localhost:3000/callback&state=abc&login_as=$ORCID" | sed -n 's/^[Ll]ocation:.*[?&]code=\([0-9A-Za-z]*\).*/\1/p')
echo "$CODE"
# rHJ4cw

# 2. Exchange the code (a form body, as ORCID requires; the redirect_uri must repeat the one above).
curl -s -X POST $BASE/oauth/token \
  -d grant_type=authorization_code -d code=$CODE \
  -d client_id=APP-ORCIDMOCK000001 -d client_secret=orcid-mock-secret \
  --data-urlencode redirect_uri=http://localhost:3000/callback
# {"access_token":"82b915f4-...","refresh_token":"d6e12d69-...","scope":"/authenticate","name":"A. Fennimore","orcid":"0009-9814-3544-3504","token_type":"bearer","expires_in":631138518}
```

The response has ORCID's keys in ORCID's order, the order of ORCID's new authorization server since April 2026, as a production reply showed it ([ADR 0019](.context/decisions/0019-token-reply-key-order.md)):
`access_token`, `refresh_token`, `scope` (space-separated, `openid` without a slash), `name`, `orcid` (the bare iD), `token_type` (always `bearer`), and `expires_in` (`631138518`, about twenty years).
`name` is the public display name:
the credit name if the name is public and there is one, else the given and family names if the name is public, else `""`.
The code is six characters from `[0-9a-zA-Z]`, works once, and the `state` comes back exactly as sent.
In a test, the [helpers](#test-helpers)' `signIn` (`sign_in` in Python) does these two steps.

### The sign-in page

Without `login_as`, `GET /oauth/authorize` renders a small page (no script, no external asset) that lists every user in the file as a button, plus Deny.
There is no password prompt: choosing a user signs in as that user, and the page labels a locked or deactivated user, who cannot sign in.
Choosing a user issues a code and redirects; Deny redirects with `error=access_denied` and the `state`.
A missing `response_type`, a missing or unknown `client_id`, and a `redirect_uri` that is not under a registered one are each a 400 and never a redirect.
After that, errors go back to the client the way ORCID's current front end does it:
`redirect_uri#error=unsupported_response_type` for a `response_type` other than `code`,
and `redirect_uri#error=invalid_scope` for a missing or unknown scope, for `/read-public`, or for `/read-limited` from a public client.
A redirect URI matches when its scheme, userinfo, host (case-sensitive), and port equal a registered one's and its path starts with the registered path;
the query is ignored for matching and kept when redirecting.
Signing in sets a session cookie, which `prompt=none` with the `openid` scope uses to issue a code silently;
without a session it redirects with `#login_required`.
`prompt=login` with `openid` ignores the session and shows the page.
`login_as` is an orcid-mock extension: a locked or deactivated user cannot sign in, and under `prompt=none` it is ignored.

### The token endpoint

Form-encoded `POST` only (anything else, a `GET` included, is a 415).
Client credentials come from an `Authorization: Basic` header, which wins when present, or from `client_id` and `client_secret` in the form.
Three grants are served:

| `grant_type` | Notes |
|---|---|
| `authorization_code` | The code, the same `redirect_uri` as at authorize, and the same client; a used, expired, or unknown code is `400 invalid_grant`, and so is a code whose user has since been locked or deactivated; a `/read-limited` code for a client that is no longer a member is `400 invalid_scope`. Either way the code is spent. |
| `refresh_token` | Rotates both tokens; `scope` may narrow but not widen; `revoke_old` defaults to true and `false` keeps the old tokens valid; a locked or deactivated user is `400 invalid_grant` (the refresh token is not spent), and keeping `/read-limited` for a client that is no longer a member is `400 invalid_scope`, so ask for a narrower `scope`. |
| `client_credentials` | `/read-public` only; the response is `access_token`, `scope`, `"orcid": ""`, `token_type`, and `expires_in`, with neither `name` nor `refresh_token`. The empty `orcid` is what ORCID's sandbox answered on 2026-11-30, while ORCID's tutorial, "Read data on a record", still shows `null` and is out of date ([ADR 0020](.context/decisions/0020-client-credentials-orcid.md)); to tell this reply from a signed-in one, look for `name` or `refresh_token`, not for a null `orcid`. |

`POST /oauth/revoke` takes a `token` (access or refresh) and the same client credentials, revokes the pair, and answers 200 with an empty body.
`POST /__admin/clock` moves the server's clock to expire codes (ten minutes), sessions (24 hours), and tokens (twenty years) without sleeping.

### OAuth: where ORCID is undocumented or unobserved

These are orcid-mock's own choices, each marked "orcid-mock choice" where it is implemented:

- A code lives ten minutes and a session 24 hours of server time; ORCID documents only that a code works once.
- Expired codes and sessions are deleted as new ones are written, and each client keeps at most its newest 10,000 tokens, revoked and expired ones included: storing another deletes its oldest.
  ORCID keeps a token for 20 years, but a mock reachable on the network cannot keep every token it issues.
- The sign-in page and `login_as` are orcid-mock's own, and a locked or deactivated user is refused with a 400 where real ORCID would refuse the sign-in.
- In the [hosted service](#hosted-service) alone, the sign-in redirects at once only to an http or https address on `localhost`, a name under `.localhost`, an address in 127.0.0.0/8, `[::1]`, or a name under `.test`.
  Any other redirect, `myapp://localhost/cb` included, is a `200` page with no script, which names the target and links to exactly the address the redirect would carry, code and state included; a `javascript:`, `data:`, `vbscript:`, or `file:` address is shown with no link.
  ORCID redirects at once, and so does every other way of running the mock, where the deployer registers the redirect addresses; any hosted tenant can register any, so its sign-in would otherwise be an open redirect ([ADR 0025](.context/decisions/0025-hosted-redirect-interstitial.md)).
- The session cookie is `Secure` when `PUBLIC_BASE_URL` is https.
- A `login_as` or sign-in form `orcid` that is missing, names no user, or names a locked or deactivated one is a 400 `invalid_request` with `error_description` first, like the other errors of this endpoint, and in UTF-8 because it echoes the iD sent.
- A locked or deactivated user is also refused at the code exchange and the refresh grant (`400 invalid_grant` naming the state), and a client that stops being a member can neither get nor keep `/read-limited` (`400 invalid_scope`): orcid-mock's own rules for admin changes to live state, which ORCID could not be observed to apply ([ADR 0009](.context/decisions/0009-admin-changes-and-live-state.md)).
- Nothing here reads `Host`: the path and query come from the request target, so a malformed or missing `Host` is routed and answered like any other, and only the admin API checks it, to refuse a foreign one.
- Revoke: a missing `token` is `400 invalid_request`, an unknown token is a 200 (RFC 7009 section 2.2), and a token issued to another client is `400 unauthorized_client` and is left alone (RFC 7009 section 2.1).
- ORCID documents the messages "Invalid authorization code: [code]" and "One of the provided parameters is invalid, or, the provided token/code is invalid or expired" for a failed code exchange, but not their error codes, so `invalid_grant` is orcid-mock's inference.
- `unsupported_grant_type` for an unknown grant, `code is required`, and `Invalid refresh token: <token>` are orcid-mock's own wording, because ORCID's answers were not observed.
- Refreshing with a scope outside the original is a 400 `invalid_scope`, following RFC 6749 section 5.2; ORCID's error documentation has a 400 `Invalid scope` only for `/webhook`, and ORCID's registry code maps an invalid scope to a 401.
- The `state` parameter is returned as sent and its length is not limited, where ORCID documents a limit of 2000 characters.
- `Basic` credentials are used as written, not percent-decoded.
- The scope of a token keeps the order it was requested in.
- The 415 body is the sentence alone, without the web server's error page around it.
- A redirect URI is refused if it holds a character a header cannot carry (percent-encode it), and `%2e` counts as a dot segment, because a browser resolves it as one.
- When several parameters are missing, only the order of `response_type` before `client_id` was observed; the order of the others is orcid-mock's.
- The refresh reply's keys and their order are assumed to be the authorization-code reply's, because a refresh on ORCID's new authorization server was not observed ([ADR 0019](.context/decisions/0019-token-reply-key-order.md)).
- `id_token` goes after `name` and before `orcid`, a place inferred from the old server's insertion order: ORCID's legacy implementation added `id_token` after `name`.
  Its place was not observed, and the server's hash map holds `id_token` and `name` in one bucket, so which comes first depends on an insertion order that is not public.
- A client-credentials token keeps an internal refresh token, because the `Store` contract gives every token one, and the reply never sends it, so no client can refresh a client-credentials token.

## OpenID Connect

Ask for the `openid` scope and the token response carries an ID token, signed with a key the server generates the first time it needs one.
`/.well-known/openid-configuration`, `/oauth/jwks`, and `/oauth/userinfo` are the three routes a relying party (an application that signs users in through ORCID) needs to verify it and to read the user.
All three follow ORCID's CORS filter, so a browser app can call them:
they echo the request's `Origin` in `Access-Control-Allow-Origin` (and send none when the request has none), send `Access-Control-Allow-Credentials: true`, even on the userinfo 403, and answer a preflight.
No OAuth or admin route does.

### Discovery

`GET /.well-known/openid-configuration` is ORCID's document byte for byte: the same fields in the same order, pretty-printed the way ORCID's Java server prints them (`"key" : value`, two-space indent, `[ "a", "b" ]` arrays on one line), with `https://orcid.org` replaced by `PUBLIC_BASE_URL`.
`issuer` is that URL exactly, with no trailing slash, and every endpoint is built from it, so a path prefix is kept.
Nothing is read from the `Host` header.

The document advertises the `id_token` and `id_token token` response types and the `implicit` grant, as ORCID's does, but this mock implements only the code flow.
The authorize endpoint answers those response types with `redirect_uri#error=unsupported_response_type`.
Keeping the document identical to ORCID's, rather than consistent with what the mock serves, is deliberate: a client that configures itself from it should see what it would see against ORCID.

### JWKS

`GET /oauth/jwks` returns the JWKS with one RS256 key (2048-bit RSA, exponent `AQAB`) in ORCID's compact shape and key order, `{"keys":[{"kty":"RSA","e":"AQAB","use":"sig","kid":"...","n":"..."}]}`, with no `alg` member.
It is sent with `cache-control: no-cache, no-store, max-age=0, must-revalidate` and `pragma: no-cache`.
The `kid` reads `orcid-mock-` and 32 lowercase letters and digits, in the pattern of ORCID's `<env>-orcid-org-<32>`.
The key is generated on the first request that needs it, once per server, and survives `POST /__admin/reset`, so a client that cached the JWKS stays valid; a new process has a new key.

### The ID token

`POST /oauth/token` with `grant_type=authorization_code` adds `id_token` to the response when the granted scope includes `openid`, after `name` and before `orcid`, a place that is inferred and not observed ([OAuth: where ORCID is undocumented or unobserved](#oauth-where-orcid-is-undocumented-or-unobserved)).
A refresh and a client-credentials grant never carry one.

```bash
CODE=$(curl -si "$BASE/oauth/authorize?client_id=APP-ORCIDMOCK000002&response_type=code&scope=openid&nonce=n1&redirect_uri=http://localhost:3000/callback&login_as=$ORCID" | sed -n 's/^[Ll]ocation:.*[?&]code=\([0-9A-Za-z]*\).*/\1/p')
curl -s -X POST $BASE/oauth/token \
  -d grant_type=authorization_code -d code=$CODE \
  -d client_id=APP-ORCIDMOCK000002 -d client_secret=orcid-mock-secret \
  --data-urlencode redirect_uri=http://localhost:3000/callback
# {"access_token":"...","refresh_token":"...","scope":"openid","name":"A. Fennimore","id_token":"eyJraWQi...","orcid":"0009-9814-3544-3504","token_type":"bearer","expires_in":631138518}
```

Any library for JSON Object Signing and Encryption (JOSE) verifies it against the published key:

```ts
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwks = createRemoteJWKSet(new URL(`${BASE}/oauth/jwks`));
const { payload } = await jwtVerify(idToken, jwks, {
  issuer: BASE, // PUBLIC_BASE_URL
  audience: "APP-ORCIDMOCK000002",
  algorithms: ["RS256"],
});
```

The `algorithms` option is there because the JWKS has no `alg` member, as ORCID's has none, so nothing binds the key to an algorithm: pin RS256, the only one the discovery document advertises.
The protected header is exactly `{"kid": ..., "alg": "RS256"}`, with no `typ`, as in ORCID's examples.
The claims are written in this order:

| Claim | Value |
|---|---|
| `aud` | The client id, as a string (not an array). |
| `sub` | The bare iD. |
| `auth_time` | When the user signed in, in seconds. |
| `amr` | The string `pwd`, and only for a member client; ORCID returns it to the Member API only. |
| `iss` | `PUBLIC_BASE_URL`, equal to the discovery `issuer`. |
| `exp`, `iat` | Seconds; `exp` is `iat` plus 24 hours. |
| `nonce` | The authorize request's `nonce`, and only when it had one. |
| `jti` | A random universally unique identifier (UUID). |
| `at_hash` | The base64url of the left half of the access token's SHA-256. |
| `given_name`, `family_name`, `name` | The fields of a public name that exist (`name` is the credit name); none at all when the name is `limited` or `private`. |

There is no `email`, `email_verified`, or `locale`.
`iat`, `exp`, and `auth_time` are wall-clock time: `POST /__admin/clock` moves only what the server checks (codes, sessions, tokens), never what it emits, so a client library comparing them with its own clock accepts the token.

**The 24-hour lifetime is orcid-mock's choice.**
ORCID's own sources disagree: its 2017 example expires after 600 seconds, its 2019 token-delegation example after about twenty years (as long as an access token), and its 2020 text and the removed legacy implementation after 24 hours.
What ORCID's current authorization server issues was not observed.
A day outlasts any test run and is still a real, finite lifetime.

### Userinfo

`GET /oauth/userinfo` reads `Authorization: Bearer <access token>`.
`POST /oauth/userinfo` reads an `access_token` parameter first, from the query string or a form body (the query string wins, as a servlet's `getParameter` returns the first value), and then the header; a parameter that is no good does not hide a good header, as in ORCID's controller.
The token must be a live access token with the `/authenticate` or the `openid` scope; `/read-limited` and `/read-public` tokens do not qualify.

```json
{"id":"http://127.0.0.1:9700/0009-9814-3544-3504","sub":"0009-9814-3544-3504","name":"A. Fennimore","family_name":"Fennimore","given_name":"Alder"}
```

`id` is the iD under `PUBLIC_BASE_URL`, `sub` the bare iD.
A name that is not public, and any field that does not exist, is `null`, not left out.
Everything else, including no token, an unknown, revoked, or expired token, a refresh token, a token without the scope, and a token whose user was deleted, locked, or deactivated (an orcid-mock choice), is ORCID's single answer: `403` with `{"error":"access_denied","error-description":"access_token is invalid"}`.
The key is hyphenated, unlike the underscore in every other ORCID error body, and there is no `WWW-Authenticate` header.

### OpenID Connect: where ORCID is undocumented or unobserved

- The 24-hour ID token lifetime, above.
- The preflight answer copies ORCID's allowed methods and headers.
  What ORCID answers to an `OPTIONS` request that has no `Access-Control-Request-Method` was not observed, so it is a 404 here, as for any unrouted method.
- No success response of ORCID's 2026 authorization server was captured, so the ID token's claims follow its documentation and its removed legacy implementation, and the userinfo body, with `id` and the nulls, follows ORCID's source.
- A userinfo token whose user was deleted, locked, or deactivated answers 403, as an unknown token does.

## Record API

`GET /v3.0/...` serves the public read endpoints of ORCID's v3.0 record API, in JSON, from the users in the file.
The shapes, key order, `null` versus `[]`, error bodies, and headers are ORCID's, from its source and from live reads of `pub.orcid.org/v3.0` on 2026-10-01, so a client written against ORCID works unchanged except for the host in a URI.
[ADR 0007](.context/decisions/0007-record-api-fidelity-and-deviations.md) records the decisions below; every behavior has a permalink in the source, and every choice is marked "orcid-mock choice".

### Endpoints

All are `GET`, and `HEAD` and a trailing slash work on each; `{pc}` is a put-code.

| Path under `/v3.0/{iD}` | Answer |
|---|---|
| (the iD alone), `/record` | The whole record: `orcid-identifier`, `preferences`, `history`, `person`, `activities-summary`, `path`. |
| `/person`, `/personal-details`, `/activities` | A composition of the sections below; each section is byte for byte what its own endpoint serves. |
| `/email`, `/address`, `/other-names`, `/keywords`, `/external-identifiers`, `/researcher-urls`, `/biography` | Person-level sections. `/email` is `email` and `/address` is `address`, but `person` nests them as `emails` and `addresses`. |
| `/employments`, `/educations`, `/qualifications`, `/fundings`, `/peer-reviews`, `/works` | Activity sections, grouped. |
| `/distinctions`, `/invited-positions`, `/memberships`, `/services`, `/research-resources` | Always empty: a fixture has no such sections; their item paths (`/distinction/{pc}` and so on) answer 404 / 9016, or 400 / 9006 for the put-code of an employment, education, or qualification. |
| `/work/{pc}`, `/employment/{pc}`, `/education/{pc}`, `/qualification/{pc}`, `/funding/{pc}`, `/peer-review/{pc}` | One full item. |
| `/other-names/{pc}`, `/keywords/{pc}`, `/researcher-urls/{pc}`, `/external-identifiers/{pc}`, `/address/{pc}` | One person-level item. |
| `/works/{pc,pc,...}` | Up to 100 full works: `{"bulk": [{"work": ...}, {"error": ...}]}`. |

Every section is a container, `{"last-modified-date", <items>, "path"}`, with `[]` and a null date when empty.
Item paths are singular for activities and plural for person-level items, `display-index` is a number on person-level items and a string on activity summaries, and put-codes are numbers.
Not served: search, the unversioned redirects, the member API host, XML, the `summary` and `citation` variants of single items, and ORCID's two other representations (`application/ld+json` for the record, a citation style for a work), which are a 406 here.

### `Accept`

`application/json` is compact, and `application/orcid+json` and `application/vnd.orcid+json` are pretty-printed in Jackson's layout (`"key" : value`, `[ ]` for an empty array).
The `Content-Type` echoes the type as the client wrote it, with `;charset=UTF-8` added only when it gave no charset (and without any `q` or `qs`); errors follow the same style.
Ranges are tried by the client's q-value, then ORCID's own weight (`qs`) for each type, then specificity, then the order written, as ORCID does:
`application/json, text/plain, */*` is JSON, and `application/json, application/vnd.orcid+xml` is JSON in either order.
A header that does not parse (`application/json;q=abc`, a leading comma) is ORCID's 400 with an HTML page, which orcid-mock sends in a minimal form.

**Deviation, until XML exists:** real ORCID answers XML to a missing `Accept`, to `*/*` and `application/*`, to an XML type, and to a list that prefers XML.
orcid-mock answers 406 / 9001 with no `Content-Type` and a developer message that says it serves JSON only, that real ORCID would answer XML, and which header to send.
Any other type (`text/csv`, `text/html`, `application/ld+json`) is ORCID's own 406 / 9001.
Send `Accept: application/json` explicitly: Bun's and Node's `fetch` default to `*/*`.

### Who sees what

An item's `visibility` is `public`, `limited`, or `private`.

- **Anonymous, or any token that does not qualify below:** only `public` items.
  Non-public items are removed, not redacted, and a group left empty is removed; a non-public `name` or `biography` is `null`; every container, group, and `person` or `personal-details` date is recomputed from what survives, so none leaks the date of a hidden item (`history.last-modified-date` is the record's own and counts everything).
- **A token with `/read-limited` for the record's own iD, whose client is a member when the read happens:** also `limited` items.
- **`private`:** never served, to anyone.
- **A bad token:** `401 {"error":"invalid_token","error_description":"Invalid access token: <token>"}` on every `/v3.0` path, with no `WWW-Authenticate`.
  The token is read from `Authorization: Bearer` first, then from an `access_token` query parameter; a blank value is no token.
- A single item that exists but is hidden is 403 / 9039, not 404; `/biography` is 403 / 9039 for a hidden biography and 404 / 9041 for none.

### Record states and errors

Every record-scoped read checks, in this order: unknown iD (404 / 9016, with no checksum check), deprecated (301 with `Location` at the same path on the primary record, built from `PUBLIC_BASE_URL`, and a 9007 body), unclaimed (409 / 9036), locked (409 / 9018), deactivated (409 / 9044).
Bulk works checks only that the record exists.
In a bulk read, more than 100 put-codes is 400 / 9042 (checked first), an element that is not a number is 400 / 9006, and a put-code that is not the record's is a 9034 element after the works, with HTTP 200.
A put-code in a single-item path is read before the record's state is checked: a non-number is 404 / 9001 for a work, funding, education, employment, or peer review (ORCID declares those as numbers in the path), and 400 / 9006 for every other kind.
An affiliation put-code that belongs to another kind is 400 / 9006 (`Given affiliation <pc> doesn't match the desired type <kind>`), because ORCID keeps affiliations in one table.
A wrong method on a read path is 405 / 9001, `GET /v3.0/` is 406 / 9001 (`OPTIONS` is 200 and other methods 405), `/v3.0` with no slash is a 302 to `/v3.0/v3.0` for any method (ORCID's unversioned-path rule applied to the iD `v3.0`), and any other unrouted path is 404 / 9001.
ORCID's own root-level resources (`search`, `csv-search`, `expanded-search`, `group-id-record`, `client`, `identifiers`, `statistics`, `status`, `pubStatus`) are not served and are never read as an iD: they answer 404 / 9001, not 404 / 9016.
Error bodies have ORCID's five keys in order, `response-code`, `developer-message`, `user-message`, `error-code`, `more-info`.
Every response, errors included, carries `access-control-allow-origin: *`, `cache-control: no-cache, no-store, max-age=0, must-revalidate`, `pragma: no-cache`, `expires: 0`, `x-content-type-options: nosniff`, and `x-frame-options: DENY`.

### Record API: where ORCID is undocumented, unobserved, or cannot be copied

- Every URI is built from `PUBLIC_BASE_URL`: `orcid-identifier.uri` is `PUBLIC_BASE_URL/{iD}`, and `host` is that URL's host, port included, where ORCID writes `https://orcid.org/{iD}` and `orcid.org`.
- Every item is self-asserted: `source-orcid` is the user, `source-client-id` and the three `assertion-origin-*` keys are null, and `source-name` is the user's public display name, or null when the name is not public.
- A valid token for another iD, a public client's token, a client-credentials token, and a token whose client has stopped being a member get the public view, not an error; ORCID serves `limited` reads from its member host, which was not observed.
- `history` is orcid-mock's: `WEBSITE`, no `completion-date`, `submission-date` from the name, `last-modified-date` the latest edit of anything, `claimed` from the fixture, and `verified-email` and `verified-primary-email` computed from every email whatever its visibility, as ORCID does; `preferences` is `{"locale": "en"}`.
- An unclaimed record is always 409 / 9036; ORCID blocks it only while younger than a ten-day claim wait period.
- Normalization: work, affiliation, and peer-review ids carry `{"value", "transient": true}`; only a Digital Object Identifier (DOI) is changed (lowercased and reduced to its `10.<registrant>/<suffix>` part, with ORCID's 8001 error when that fails); funding ids carry null, as observed.
- Groups merge transitively on external ids that are not `part-of` or `funded-by`, among visible items only, and a merged group stays where its earliest member's group was formed.
  Works are ordered by publication date, title, then type; affiliations by ORCID's start and end date strings; fundings and person-level lists by display index, then creation date; peer reviews by completion date, newest first, with a missing part first because ORCID's database is PostgreSQL (source only).
- Bulk works returns found works in put-code order, which is what pub.orcid.org returned for a request in another order; the source leaves it to the database.
  In a 9034 message, `${clientName}` is filled with the reader's client name when the token has one (source only) and left as is for an anonymous reader (observed).
- Emails keep the fixture's order, since ORCID's has no `order by`.
- Source only, because no such record or item could be found to observe: 403 / 9039 for a single hidden item, 404 / 9041 for a record with no biography, 409 / 9018 for a locked record, and 409 / 9036 for an unclaimed one.
- The parameters of an echoed `Content-Type` keep the order the client wrote, where ORCID's follow a hash map's, and the 400 page for a malformed `Accept` is shorter than Tomcat's.
- `OPTIONS` answers 200 with `Allow: HEAD,GET,OPTIONS`, and the CORS lists only when the request is a preflight.

### Example

```bash
BASE=http://127.0.0.1:9700
ORCID=$(curl -s $BASE/__admin/users | grep -o '"orcid":"[^"]*"' | head -1 | cut -d'"' -f4)

# What NEMAR reads: the public name.
curl -s -H 'Accept: application/json' $BASE/v3.0/$ORCID/personal-details | grep -o '"given-names":{[^}]*}'
# "given-names":{"value":"Alder"}

# Pretty-printed, as application/vnd.orcid+json asks for it.
curl -s -H 'Accept: application/vnd.orcid+json' $BASE/v3.0/$ORCID/keywords

# No Accept means XML at ORCID, which orcid-mock answers with a 406 that says so.
curl -s -H 'Accept:' $BASE/v3.0/$ORCID/email
# {"response-code":406,"developer-message":"406 Not Acceptable: orcid-mock serves JSON only, ...","error-code":9001,...}
```

## Conformance

[`conformance/`](conformance) is one test suite that runs unchanged against this mock and against ORCID's sandbox (`sandbox.orcid.org`).
A client that passes it works against either, and a place where the mock differs from ORCID shows up as a failing case here instead of a surprise in production.
The client under test, [`conformance/client.ts`](conformance/client.ts), is plain `fetch` with nothing specific to the mock:
a client-credentials token request, record reads, and the raw requests the error cases need.
The cases are listed at the top of [`conformance/conformance.test.ts`](conformance/conformance.test.ts).

| Group | Cases |
|---|---|
| `T` token endpoint | A client-credentials grant for `/read-public`: ORCID's keys in ORCID's order, with no `refresh_token`; `token_type` `bearer`, `orcid` the empty string, no `name`, and a lifetime over ten years. |
| `A` anonymous reads | `personal-details`, `person`, `record`, `works`, `employments`, and `email` of one public record: status, `application/json`, every container's keys in order, every `path`, and the keys and value types of any item present. |
| `B` reads with a token | The same six reads with the client-credentials bearer token. |
| `E` error shapes | A wrong client secret (401), a JSON body at the token endpoint (415), a bad bearer (401, the token echoed, no `WWW-Authenticate`), an unknown iD and an iD with a wrong check character (404, error 9016), `Accept: text/csv` (406, error 9001, no `Content-Type`), and 101 put-codes on bulk works (400, error 9042). |

The assertions are structural: keys, order, and the kind of each value, never a count or a value, because a fixture and a real record hold different data.
Where the mock differs from ORCID on purpose, the suite avoids the case or checks only what both satisfy, with a comment naming the decision record:
it always sends `Accept` (ORCID answers XML to none, the mock a 406, [ADR 0007](.context/decisions/0007-record-api-fidelity-and-deviations.md)),
it checks that `orcid-identifier` agrees with itself and not that it names `orcid.org`,
and it looks for the 415 sentence inside the body, which ORCID wraps in a web server's error page and the mock sends alone (recorded under [OAuth, where ORCID is undocumented or unobserved](#oauth-where-orcid-is-undocumented-or-unobserved)).
No assertion branches on the target.

The target comes from the environment, and a missing or malformed variable stops the run with one message that names it (never its value):

| Variable | Meaning |
|---|---|
| `CONFORMANCE_TARGET` | `mock` or `sandbox`. |
| `ORCID_API_BASE` | The OAuth host: the mock's base URL, or `https://sandbox.orcid.org`. |
| `ORCID_PUB_API_BASE` | The record API host: the same base for the mock, or `https://pub.sandbox.orcid.org`. |
| `ORCID_CLIENT_ID`, `ORCID_CLIENT_SECRET` | A registered client. Not needed with `CONFORMANCE_ANONYMOUS_ONLY=1`. |
| `ORCID_PUBLIC_ID` | An iD whose record is public and whose name is public. |
| `CONFORMANCE_ANONYMOUS_ONLY` | `1` runs only the cases that need no registered client (groups `A` and `E`) and skips `T` and `B` with a message in the output. |
| `CONFORMANCE_REQUIRE_ITEMS` | `1` fails a run whose works, employments, or email container is empty, so a record with nothing in it cannot pass as full coverage. |
| `CONFORMANCE_DELAY_MS` | The least time between two requests; the default is 400 for the sandbox and 0 for the mock. |
| `ORCID_MOCK_ADMIN_TOKEN` | The admin token of a mock started with `ADMIN_TOKEN` or `--admin-token-file`; the round trip sends it as `Authorization: Bearer <token>` on its admin calls. Unset for a mock without a token and for the sandbox. |

Every read prints how many items it checked, for example `A4 works: 3 groups, 4 summaries checked`, so the output shows what a pass covered.
The client retries a request once after a 429, 502, 503, or 504, waiting for `Retry-After` (at most 30 seconds), and says so when it does.

### Against the mock

```bash
bun run src/main.ts serve --port 0 > ready.json &     # one line on stdout: {"event":"listening","url":"http://127.0.0.1:...","port":...}
until [ -s ready.json ]; do sleep 0.1; done            # the readiness line
export CONFORMANCE_TARGET=mock
export ORCID_API_BASE="$(jq -r .url ready.json)" ORCID_PUB_API_BASE="$(jq -r .url ready.json)"
export ORCID_CLIENT_ID=APP-ORCIDMOCK000001 ORCID_CLIENT_SECRET=orcid-mock-secret   # the starter fixture's public client
export ORCID_PUBLIC_ID="$(curl -s "$ORCID_API_BASE/__admin/users" | jq -er '[.[] | select(.name.visibility == "public")][0].orcid')"
bun run conformance
kill $!                                                # stop the server
```

The starter users' iDs are minted, so the iD is read from the admin API rather than written down.
The round trip (below) calls `POST /__admin/reset`, which resets the whole mock, so run the suite against a mock you own and not one that holds data you want to keep.
A container works the same way: start it with [the Action](#as-a-github-action) or `docker run`, and point the two bases at its `PUBLIC_BASE_URL`.
Every pull request, and every push to `main`, does exactly that in the `e2e` job of [`ci.yml`](.github/workflows/ci.yml):
it builds the image from the `Dockerfile`, starts it with this repository's Action, and runs the suite against it with `CONFORMANCE_REQUIRE_ITEMS=1`, using the public client and a user chosen by what it holds (a public name and at least one public work, employment, and email) rather than by position.

`bun run conformance` runs `bun test ./conformance`.
The plain `bun test` and `bun run test` run only the server's own tests under `tests/`, because `bunfig.toml` sets the test root to `tests`.

### Against the sandbox

```bash
export CONFORMANCE_TARGET=sandbox
export ORCID_API_BASE=https://sandbox.orcid.org ORCID_PUB_API_BASE=https://pub.sandbox.orcid.org
export ORCID_CLIENT_ID=... ORCID_CLIENT_SECRET=...      # a client you registered in the sandbox
export ORCID_PUBLIC_ID=...                              # a sandbox record with a public name
bun run conformance
```

The suite spaces its requests 400 ms apart and sends about twenty in a run, far below ORCID's anonymous limit of 12 a second.
The sandbox is shared and cannot be reset, so it is not an environment to hammer.
Without a sandbox client you can still run the half that needs no credentials, the anonymous reads and the error shapes, with `CONFORMANCE_ANONYMOUS_ONLY=1` and no client variables:

```bash
CONFORMANCE_TARGET=sandbox CONFORMANCE_ANONYMOUS_ONLY=1 \
  ORCID_API_BASE=https://sandbox.orcid.org ORCID_PUB_API_BASE=https://pub.sandbox.orcid.org \
  ORCID_PUBLIC_ID=... bun run conformance
```

The `T` and `B` cases are then skipped, and say so in the output.
The one `E` case that names a client, a wrong secret, uses an unregistered placeholder client id and gets `invalid_client`, as it does for a real client with a wrong secret.
The record `0000-0001-6919-3953` is a public sandbox record with a public name that this was checked against; it is nearly empty and not under our control, so use your own.
Nothing in CI uses `CONFORMANCE_ANONYMOUS_ONLY`.

The sandbox half runs weekly (Mondays, 05:23 UTC) and on demand from [`conformance.yml`](.github/workflows/conformance.yml), job `sandbox`; a manual run has an input `job` (`sandbox`, `services-smoke`, or `both`, default `sandbox`).
The job does not require items, and appends the items each read checked to the job summary.
The job needs a sandbox client and a public sandbox record, which the repository owner configures once ([`RELEASING.md`](RELEASING.md#owner-checklist-for-100), item 9).
Until they exist, the job prints a `::warning::` naming what is missing, writes the same to the job summary, and succeeds without running, so a skip is visible and not silent.
A failing case on the sandbox means the mock is wrong about ORCID or ORCID changed: find out which, and fix the mock or the assertion, never by weakening the check to pass.

### Sign-in is checked on the mock only

Real ORCID needs a person to sign in (a browser, a password, a consent click), so the sandbox run covers the token endpoint and the record API and cannot cover sign-in.
[`conformance/round-trip.test.ts`](conformance/round-trip.test.ts) covers it on the mock, as the definition of done for a brand-new sign-up with no browser, and is skipped with a message when `CONFORMANCE_TARGET` is not `mock`.
It registers a client and creates a user through the admin API, signs in with `login_as`, exchanges the code for an ID token,
verifies the token against the discovery document's `jwks_uri` (RS256 pinned, with `exp`, `iat`, `sub`, `aud`, and `iss` required),
reads the user through userinfo and the record API, calls `POST /__admin/reset`, and checks that the user and the test's client are gone (404, error 9016, and `invalid_client`) while the fixture's own users remain.

### The services container check

The `services-smoke` job in [`conformance.yml`](.github/workflows/conformance.yml) runs the published image as a `services:` container with no `--health-cmd`.
Its first step asserts that Docker reports the service container `healthy`, and the next reaches `/__admin/health` once, with no retry.
What that proves is that the image carries a `HEALTHCHECK` which a real runner accepts and reports healthy; it does not prove that the runner would wait for a slow start.
It runs only on a manual dispatch (input `job` set to `services-smoke` or `both`, and input `image`, default `ghcr.io/nemarorg/orcid-mock:1`) and can pass only against a published image whose package is public.

## What comes after MVP1

The second minimum viable product (MVP2) is planned to add member-API writes for works and employments, XML and other representations, webhooks, and rate-limit emulation; the hosted multi-tenant service, also first planned for MVP2, is part of 1.2.0 as [path 4](#hosted-service).

## Versioning

orcid-mock follows semantic versioning from `1.0.0`.
`1.0.0` froze this public surface, and an item that a later version added says since when:

- the command-line commands, flags, and environment variables ([Run it from a checkout](#run-it-from-a-checkout));
- the admin API ([The admin API](#the-admin-api));
- the users-file schema, [`fixtures/users.schema.json`](fixtures/users.schema.json), with its limits;
- the package exports in [`package.json`](package.json) (`orcid-mock`, `orcid-mock/bootstrap`, `orcid-mock/server`, the two fixture files, and, from `1.2.0` on, `orcid-mock/worker`);
- the image tags ([As a container](#as-a-container));
- the GitHub Action's inputs and outputs ([`action.yml`](action.yml));
- the public interfaces of the two helpers, `orcid-mock-testing` on npm and on PyPI ([Test helpers](#test-helpers));
- from `1.1.0` on, the self-hosted Worker's binding `TENANT`, its Durable Object class `OrcidMockTenant`, and the SQLite-backed storage it writes ([ADR 0011](.context/decisions/0011-cloudflare-durable-objects-hosting.md), [ADR 0012](.context/decisions/0012-durable-object-store.md)), and from `1.2.0` on, its optional binding `BASELINE_JSON` ([ADR 0030](.context/decisions/0030-deploy-time-baseline.md)).

The [hosted service](#hosted-service) is not part of that surface: its limits, who may create tenants, and whether it runs at all follow its own policy, which may change without notice ([ADR 0015](.context/decisions/0015-hosted-policy.md); [`SECURITY.md`, "Hosted service"](SECURITY.md#hosted-service)).
What the runtime answers to a malformed request, before orcid-mock sees it, is not part of that surface.

An additive change to that surface is a minor version.
A fidelity correction, which makes the mock answer more like ORCID does, is also a minor version, and the release notes call it out, because a test that relied on the old answer may need a change.
Refusing a value that an earlier version accepted but could not serve safely is a defect fix: it may come in a minor version, and the release notes call it out ([ADR 0031](.context/decisions/0031-put-code-maximum.md)).
Anything that breaks the named surface is a major version.
[`SECURITY.md`](SECURITY.md) says which versions get security fixes, and [`RELEASING.md`](RELEASING.md) how a release is cut.

### Upgrading to 1.2.0

1.2.0 adds the hosted service (path 4), users at deploy time for the self-hosted Worker (path 3), and that Worker as a package export; the binaries and the image are smaller.
It has no fidelity correction.
The OAuth, OpenID Connect, and record answers to a well-formed request are those of 1.1.0, apart from the sign-in page and the `HEAD` and `Connection` headers below; the admin API and the users file also refuse very large put-codes.
The image tag `1` and the Action's `@v1` move to it on their own.

What is new:

- **The hosted service** gives a GitHub Actions job a tenant of its own with nothing to install ([Hosted service](#hosted-service)).
  It opens with the production deploy that follows this release, only GitHub owners on its allowlist create tenants, and its policy governs it ([ADR 0015](.context/decisions/0015-hosted-policy.md)).
- **`BASELINE_JSON`**, an optional secret, gives the self-hosted Worker its users and clients at deploy time ([Self-hosted on Cloudflare](#self-hosted-on-cloudflare)).
  An earlier Worker ignores it without a word, so deploy from `v1.2.0` or later.
  Without it the Worker keeps the users it has, and 1.2.0 does not migrate its storage.
- **`orcid-mock/worker`** exports that Worker for a Wrangler project of your own.
  A TypeScript project needs `"moduleResolution": "bundler"` and must leave three stricter options off ([From your own Wrangler project](#from-your-own-wrangler-project)).
- `createMockApp` from `orcid-mock/bootstrap` takes two more options, both off by default: `fixtureLimits`, the most users and clients the store may hold, and `redirectInterstitial`, the page of [ADR 0025](.context/decisions/0025-hosted-redirect-interstitial.md) in place of a redirect to another machine.
  It also exports `FixtureLimitError`, which the store throws when a write would pass one of those limits.

What can change for you:

- **A put-code above 2^52** (4503599627370496) is refused, in a users file and in the admin API, as any other invalid field is.
  1.1.0 accepted one up to 2^53 - 1, but near the end of that range it assigned the same put-code twice, and adding a user could hang the server, so this is a defect fix ([ADR 0031](.context/decisions/0031-put-code-maximum.md)).
  ORCID's own are far smaller.
- **The sign-in page** opens with a banner that says it is a test service and not ORCID, and is sent with `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`.
  Its buttons and form are unchanged, so only a test that compares the whole page needs a change.
- **The binaries and the image run on Bun 1.5.0**, and so does the package if your Bun is 1.5.0; under Bun 1.4, which it still supports, the package answers these as 1.1.0 did:
  - a request with two `Host` headers is a bare `400` with no body on every route, where the admin API answered `403 {"error":"forbidden_host"}` and other routes, `GET /__admin/health` included, served it;
  - an unknown request method, such as `FOO` or a lowercase `get`, is a `501`, where the connection closed with no answer;
  - a `HEAD` answer no longer carries a wrong `Content-Length: 0`, on any route that sent one, and carries a `Date`;
  - a request with `Connection: close` gets that header back.
- **Smaller downloads:** a binary is 72 to 94 MB, where it was 89 to 116 MB, and the image is about 52 MB compressed, where it was 62 MB.
  They no longer contain Bun's own command line, so `BUN_BE_BUN=1` does not turn a binary into `bun`.

The helpers have no change of their own; as always, each starts the image of its own version by default.

### Upgrading to 1.1.0

1.1.0 adds the self-hosted Worker (path 3) and an optional admin token; paths 1 and 2 behave as before unless you set the token, with two exceptions, both below:
the 2,000-character cap on `nonce`, which is a fidelity correction ([Versioning](#versioning));
and the bounds on `redirect_uri` and on stored codes, sessions, and tokens, which are orcid-mock choices.

- The admin token is optional for local and CI use: without `ADMIN_TOKEN` or `--admin-token-file`, the admin API needs none, as in 1.0.0.
  The Worker requires it.
- A `401 {"error":"unauthorized"}` from the admin API means the mock you reach has a token: set `ORCID_MOCK_ADMIN_TOKEN` to it, and the helpers and the conformance suite send it.
  The helpers send it from `1.1.0` on, so an earlier helper cannot manage a mock that has a token.
- `/oauth/authorize` now refuses a `nonce` or a `redirect_uri` longer than 2,000 characters.
  The cap on `nonce` matches ORCID's `nonce` column, which holds 2,000 characters, so it is a fidelity correction.
  The cap on `redirect_uri` is the mock's own bound, above ORCID's `redirect_uri` column of 355 characters, so it refuses no `redirect_uri` that ORCID can store.
  Such a `nonce` goes back to the redirect URI as `#error=invalid_request`, and such a `redirect_uri` is the `400` of an unregistered one.
- In every mode, expired codes and sessions are deleted as new ones are written, and each client keeps its newest 10,000 tokens, so a mock that has issued more since its last reset has deleted that client's oldest ([OAuth: where ORCID is undocumented or unobserved](#oauth-where-orcid-is-undocumented-or-unobserved)).
- The Worker entry is no longer a portability check: `src/worker.ts` and `wrangler.toml` are the self-hosted mode, and the binding `TENANT`, the class `OrcidMockTenant`, and the storage it writes are part of the public surface from 1.1.0 on ([ADR 0011](.context/decisions/0011-cloudflare-durable-objects-hosting.md)).

## Contributing

Report a vulnerability privately, as [`SECURITY.md`](SECURITY.md) describes.
Maintainers cut releases as [`RELEASING.md`](RELEASING.md) describes.

Bun for JavaScript and TypeScript and `uv` for Python, never `npm`, `npx`, or `pip`, except the npm command line in the Release workflow's `npm` job, which publishes through npm trusted publishing ([ADR 0010](.context/decisions/0010-npm-trusted-publishing.md)), and the owner's npm commands run by hand through npm's web login with no token: a new package's first publish, a deprecation, or a dist-tag move the `npm` job prints ([ADR 0021](.context/decisions/0021-npm-hand-publish.md)).
Each gate is green before a commit:

| Where | Gates |
|---|---|
| the server (repository root) | `bun install`, `bun run lint`, `bun run typecheck`, `bun run test` (which runs only `tests/`; the helpers have their own, and [the conformance suite](#conformance) needs a running server) |
| the Node helper (`clients/node`) | `bun install`, `bun run lint`, `bun run typecheck`, `bun run build`, `bun run test` (which also builds, packs, and loads the package under Node, so Node 22 or later must be on `PATH`) |
| the Python helper (`clients/python`) | `uv sync`, `uv run ruff check`, `uv run ruff format --check`, `uv run ty check`, `uv run pytest --cov` |
| the workflows (`.github/`) | `actionlint .github/workflows/*.yml`, and `uvx zizmor@<version> --offline .github/workflows action.yml` with the version pinned in `ci.yml` (the `check` job runs the second) |

The helpers' tests start a real mock, so they need Docker, a local build of the image, and (for the Node helper's browser tests) Chromium:

```bash
docker build -t orcid-mock:local .
export ORCID_MOCK_IMAGE=orcid-mock:local
(cd clients/node && bun x playwright install chromium)
```

They also start the server from this checkout (`bun run src/main.ts serve --port 0`) to test `ORCID_MOCK_URL` mode, so run `bun install` at the repository root first.
Python files are linted and formatted by a pre-commit hook that runs `ruff` through the Python helper's project on the staged files only; enable it once per clone with:

```bash
git config core.hooksPath .githooks
```

## License

MIT. Copyright The Regents of the University of California.
