# Releasing orcid-mock

For maintainers; nothing here is needed to use the mock.
A release is cut by pushing a tag: the [Release workflow](.github/workflows/release.yml) repeats some of the checks that continuous integration (CI) runs on every pull request, and then publishes.
One version, from `package.json`, numbers the npm package, the image, the binaries, the two [test helpers](README.md#test-helpers), and (as its major) the Action.
The reasoning is in Architecture Decision Records (ADRs) [0005](.context/decisions/0005-distribution-and-release.md), [0008](.context/decisions/0008-client-helpers.md), and [0010](.context/decisions/0010-npm-trusted-publishing.md).
The first release is `1.0.0`, and [the owner checklist](#owner-checklist-for-100) lists, in order, everything that has to be done by hand for it.

## Cutting a release

1. Bump `version` in `package.json`, `clients/node/package.json`, and `clients/python/pyproject.toml` to the same string, in a pull request, and merge it to `main`.
   Run `uv lock` in `clients/python` afterwards, since the lockfile records the project's own version: the workflow refuses a stale one (`uv lock --check`).
   The workflow also refuses a tag that differs from any of the three, and the helpers' tests fail until the three agree.
   The Action defaults to the image tag `1`, and the workflow refuses a stable release whose major differs from that default in `action.yml`, so a `2.0.0` needs that default changed first.
   A prerelease is `1.2.3-rc.1`: it gets only its exact image tag, the `next` tag on npm, a prerelease GitHub Release, and no change to any floating tag.
   Write it `-alpha.N`, `-beta.N`, or `-rc.N` and nothing else, because the Python helper needs a form that Python Enhancement Proposal (PEP) 440 can spell (`1.2.3-rc.1` is `1.2.3rc1` on the Python Package Index (PyPI)).
2. Tag the merge commit and push the tag: `git tag v1.2.3 && git push origin v1.2.3`.
3. The Release workflow then works in this order, so that a failure leaves nothing public and a re-run converges:
   it refuses a tag that differs from `package.json` or is not on `main`, and runs lint, type checking, and the tests;
   it builds every binary once and runs all eight ([which binaries CI executes](#which-binaries-ci-executes)), and builds the packages in jobs that hold no credentials: `server-dist` and `node-dist` pack the server's and the Node helper's npm tarballs with Bun, and `pypi-dist` builds the Python helper's wheel and source distribution;
   it builds the image, smoke-tests the amd64 image and runs the arm64 image once, and only then pushes the exact tag `1.2.3`, tests what it pushed, and attests it;
   it publishes the two npm tarballs, `@nemarorg/orcid-mock` and `@nemarorg/orcid-mock-testing`, through npm trusted publishing, each unless that version is already there, and `orcid-mock-testing` to PyPI through trusted publishing (the `pypi` job only uploads the files the earlier job built, and skips a file the index already has);
   it creates the GitHub Release if it does not exist and uploads the binaries and `SHA256SUMS` (replacing any earlier upload);
   and last it moves `latest`, `1`, and `1.2`, and the `v1` tag that `uses: nemarOrg/orcid-mock@v1` follows.
   The `npm` job is the one place the npm command line runs ([ADR 0010](.context/decisions/0010-npm-trusted-publishing.md)): it installs npm at the version in `NPM_VERSION` ([Pins](#pins)), holds no token, and gets provenance from npm.
   A prerelease is published under the `next` dist-tag, and the job sets `next` again right after, which proves the trusted publisher may manage dist-tags at the first release that uses it.
   A stable release that is the highest stable version moves `next` to itself too, whoever published it, unless `next` already points at it or above, so `next` never stays behind `latest`; the log says `next moved: NAME@VERSION` for each move.
4. A real release asks the `release` environment's reviewer once, before the npm publish, and it asks the `pypi` environment's reviewers, if it has any, before the PyPI publish.

### Floating tags

Floating tags only move forward: each moves only when the released version is the highest stable version in its scope (`latest` against all, `1` against 1.x.y, `1.2` against 1.2.z), so a patch for an old line never takes `latest`.
An exact image tag is never overwritten: if it already exists and was built from another commit, the workflow stops.

The `v1` tag is the one the Action is used by, and the `promote` job force-pushes it with the workflow's token after each stable release.
The tag ruleset (item 8 of [the checklist](#owner-checklist-for-100)) protects `v*.*.*`, which matches every exact version tag and does not match `v1`, so `promote` can move `v1` and nothing needs to bypass the ruleset.
If `promote` did not move it, or moved it wrongly, set it by hand to the released commit:

```bash
git tag -f v1 <sha> && git push -f origin v1
```

### Re-running a failed release

After a partial failure, re-run the workflow's failed jobs (or all of them); each step skips what is already done.
The build artifacts (the binaries, the two npm tarballs, the Python wheel and source distribution) are kept for 30 days, and GitHub allows a re-run for the same 30 days after the first run, so a re-run converges within that window.
After it, repair a half-finished release by releasing the next patch version.

### Dry run

To rehearse, run the workflow by hand (Actions, Release, Run workflow) with "dry-run" on.
GitHub offers that button only for a workflow that is on `main`, so a rehearsal is possible once `release.yml` has been merged there; "Use workflow from" picks the branch to rehearse.
A dry run does every build and check, and does not push the image, publish, create the release, or move a tag.
It does not use the `release` or `pypi` environments, so it cannot check the npm or PyPI trusted publishers, and says so in a notice.
Its `npm` job installs the pinned npm, runs `npm publish --dry-run` on both tarballs without asking for an OpenID Connect token, and prints each `next` move it would make.
Its `server-dist` and `node-dist` artifacts are the two npm tarballs, kept for 30 days; a hand publish (item 4 of [the checklist](#owner-checklist-for-100)) takes them from the dry run of the release-cut commit.

## Which binaries CI executes

All eight binaries are executed on every change to a packaging file and again by the Release workflow before anything is public ([`smoke-binaries.yml`](.github/workflows/smoke-binaries.yml)).
Each is checked against `SHA256SUMS`, asked for its version, and asked to mint an iD:

| Binary | Where it runs |
|---|---|
| `orcid-mock-linux-x64`, `orcid-mock-linux-arm64` | `ubuntu-latest`, `ubuntu-24.04-arm` |
| `orcid-mock-linux-x64-musl`, `orcid-mock-linux-arm64-musl` | an `alpine` container (after `apk add libstdc++ libgcc`) on the same two Linux runners |
| `orcid-mock-darwin-x64` | `macos-15-intel` |
| `orcid-mock-darwin-arm64` | `macos-latest` |
| `orcid-mock-windows-x64.exe`, `orcid-mock-windows-arm64.exe` | `windows-latest`, `windows-11-arm` |

Only the linux x64 binary is also started as a server, asked for its health, and stopped with `SIGTERM` (the `binaries` job in [`ci.yml`](.github/workflows/ci.yml)); the other seven are not served in CI.
A `coverage` job in the same workflow compares the names in `SHA256SUMS` with the smoke matrix and fails when a built binary has no smoke job, so a new target cannot ship without being run.

`macos-15-intel` is the last x86_64 macOS image GitHub offers, and GitHub's announcement ends it in August 2027 ([actions/runner-images#13045](https://github.com/actions/runner-images/issues/13045)).
Before then, remove its matrix entry from `smoke-binaries.yml` and put `orcid-mock-darwin-x64` in the `UNEXECUTED` variable of the `coverage` job, or every release and every packaging change will queue on a runner label that no longer exists.
Add the same fact to [ADR 0005](.context/decisions/0005-distribution-and-release.md), whose amendment already says that nothing can execute the darwin x64 binary in CI after that date.

## Pins

### What Dependabot proposes

Each proposal waits seven days after the release, and each is a pull request to review, not an automatic merge.

- **GitHub Actions:** the full commit hash and the version comment of every `uses:` line in `.github/workflows/`.
- **Bun packages:** the exact dependencies in `package.json` and in `clients/node/package.json`, with their lockfiles.
  That includes `@types/bun`, which must not be merged alone: see the Bun row below.
- **Python packages:** the dependencies of `clients/python` and `uv.lock`.

### What stays manual

Dependabot cannot see these, because they are plain text in files it does not read.
Its Docker updater reads the Dockerfile's two `FROM image:tag@digest` lines and proposes new tags and digests for both base images; an `oven/bun` proposal must still move together with the Bun version (below).
Prefer a release that is at least seven days old, as the cooldown does, and let CI prove the bump.
For the Docker Hub images (every pinned image except distroless), `curl -s https://hub.docker.com/v2/repositories/NAMESPACE/NAME/tags/TAG | jq -r .tag_last_pushed` prints when a tag was pushed, with the namespace `library` for an official image such as `alpine`.

| Pin | Where | How to bump |
|---|---|---|
| Base images, with their digests | `Dockerfile`: the two `FROM` lines (`oven/bun` and distroless); Dependabot proposes these | Find the new index digest with `docker buildx imagetools inspect <image>:<tag> --format '{{.Manifest.Digest}}'`, and change the tag and the digest together; the `oven/bun` tag follows the Bun version (next row). |
| BuildKit image (`BUILDKIT_IMAGE`), with its digest | `ci.yml`, `release.yml` | The same, for `moby/buildkit:<tag>`, in both files. |
| QEMU registration image (`BINFMT_IMAGE`), with its digest | `release.yml` | The same, for `tonistiigi/binfmt:<tag>`. |
| Alpine image (`ALPINE_IMAGE`), with its digest | `smoke-binaries.yml` | The same, for `alpine:<tag>`. |
| Bun | `packageManager` and `@types/bun` in `package.json` and in `clients/node/package.json`; the `oven/bun` tag and digest in `Dockerfile` | These five move together, in one pull request: when Dependabot proposes `@types/bun`, add the rest to its branch (or bump all five by hand), then run `bun install` in both directories to refresh the lockfiles. The workflows read the version from `package.json`. |
| `setup-uv` `version` (uv itself) | every `astral-sh/setup-uv` step in `ci.yml` and `release.yml` | Change them all to the same release (`grep -n 'version: "0' .github/workflows/*.yml` finds them), and run `uv lock --check` in `clients/python`. |
| Node | the two `node-version` lines of `actions/setup-node` in `ci.yml` (24 and 22), and the one in the `npm` job of `release.yml` (24) | Take the newest release of each line from <https://nodejs.org/dist/index.json> that is at least seven days old. The Node 24 value in `release.yml` moves with `ci.yml`'s, in the same pull request. The helper's `engines.node` (`>=22`) is the range it supports, not a pin. |
| npm (`NPM_VERSION`) | `release.yml`, the `npm` job | Take the newest npm 11 release that is at least seven days old (`curl -s https://registry.npmjs.org/npm \| jq -r '.time \| to_entries[] \| select(.key \| test("^11\\.[0-9]+\\.[0-9]+$")) \| "\(.value) \(.key)"' \| sort \| tail -3`), never below 11.21.0, which managing dist-tags under OpenID Connect (OIDC) needs; check that its `engines.node` admits the pinned Node 24, and that a release dry run's `npm` job prints the new version. |
| zizmor | `uvx zizmor@<version>` in `ci.yml`, and the comment in `.github/zizmor.yml` | Change both, run `uvx zizmor@<version> --offline .github/workflows action.yml`, and fix or document any new finding. |

## Owner checklist for 1.0.0

These are repository and registry settings; no workflow or pull request creates them.
Do them in this order.

1. **Merge [pull request #20](https://github.com/nemarOrg/orcid-mock/pull/20) into `main` with a regular merge,** not a squash, so the phase history stays.
2. **Repository hardening** (Settings, Advanced Security and Rules):
   turn on secret scanning and push protection, and turn on private vulnerability reporting, which [`SECURITY.md`](SECURITY.md) tells reporters to use;
   add a branch ruleset on `main` that blocks deletion and force pushes, requires a pull request, and requires the CI jobs `check`, `clients`, `binaries`, `docker`, and `e2e`;
   optionally, turn on "Require actions to be pinned to a full-length commit SHA" (Settings, Actions, General), which every workflow here already satisfies.
3. **Dry run.**
   Actions, Release, Run workflow, from `main`, with "dry-run" on.
   Expect green, with notices that the npm and PyPI trusted publishers were not checked ([Dry run](#dry-run)).
4. **npm trusted publishing.**
   The `@nemarorg` scope must exist, owned by the npm account that publishes nemar-cli.
   No npm token is created or stored for the workflow: the `npm` job publishes through trusted publishing ([npm's documentation](https://docs.npmjs.com/trusted-publishers), [ADR 0010](.context/decisions/0010-npm-trusted-publishing.md)).
   For each of `@nemarorg/orcid-mock` and `@nemarorg/orcid-mock-testing`, add a trusted publisher on npmjs.com: the package's Settings, "Trusted Publisher", GitHub Actions;
   organization `nemarOrg`, repository `orcid-mock`, workflow `release.yml`, environment `release`;
   allow direct `npm publish`, and turn on "Allow npm dist-tag", because the `npm` job also moves the `next` dist-tag.
   A new trusted publisher expires unless its first publish succeeds within two days, so add both on the day of the first tag that should use them, not before.
   That is the first tag, such as `v1.0.0-rc.1`, if npm lets you add a trusted publisher before the package exists.
   If it does not, create both packages first with a minimal hand publish, on the day of the first tag and before pushing it:
   download the tarballs from the dry run of the release-cut commit (item 3) with `gh run download RUN --repo nemarOrg/orcid-mock -n server-dist -n node-dist -D DIR`, check that both file names carry the version being released,
   and publish each with `bun publish TARBALL --access public --tag next`, where `TARBALL` is an absolute path or starts with `./` (the npm command line reads a bare `dir/file.tgz` as a GitHub repository), approving its interactive two-factor authentication prompt (`bun publish` signs in with a short-lived granular token that does not bypass two-factor authentication, passed only through the `NPM_CONFIG_TOKEN` variable and deleted right after);
   the first tag's Release run then skips npm, because both versions exist, and the trusted publishers follow on the day of the next tag, such as `v1.0.0-rc.2`, whose run is their first publish.
   npm does not check a configuration when it is saved, so a typo surfaces only when the `npm` job runs, after the image is public; correct it and re-run the failed jobs within the two days.
   When a Release run has published both packages through their trusted publishers, set each package's Settings, "Publishing access", to "Require two-factor authentication and disallow tokens", and delete any npm token left from a hand publish.
5. **GitHub environment `release`** (Settings, Environments, New environment), created before any run.
   Under "Deployment branches and tags", choose "Selected branches and tags" and add a tag rule `v*.*.*`.
   Turn on "Required reviewers" and add yourself, so every real release waits for an approval.
   It holds no secret: the npm trusted publishers of item 4 name it, and only the `npm` job uses it, on real runs only.
6. **PyPI.**
   The name `orcid-mock-testing` was free on PyPI on 2026-10-01.
   The first release creates the project, through a pending trusted publisher, so create that before tagging:
   sign in at pypi.org, open Your account, Publishing, and add a pending publisher for the project `orcid-mock-testing` with owner `nemarOrg`, repository `orcid-mock`, workflow `release.yml`, and environment `pypi` ([PyPI's documentation](https://docs.pypi.org/trusted-publishers/creating-a-project-through-oidc/)).
   There is no token to create or rotate; the `pypi` job's OpenID Connect identity is the credential.
   Nothing can check this setup before it is used:
   a mistyped repository, workflow, or environment name in the pending publisher surfaces only when the `pypi` job runs, which is after the image and the npm packages are public.
   A re-run converges (the image tag, the npm versions, and the files already published are skipped),
   so the repair is to fix the publisher on pypi.org and re-run the failed job; but check the four values twice before tagging.
   Then create the **GitHub environment `pypi`** (Settings, Environments, New environment) with the same tag rule `v*.*.*`;
   "Required reviewers" is optional, and it needs no secret.
   The environment's name must match the one in the pending publisher.
7. **Package settings.**
   In the organization's package settings on GitHub, allow public packages, so that the image's package can be made public after its first push (a new package starts private).
8. **Tag ruleset** (Settings, Rules, Rulesets, New ruleset, New tag ruleset).
   Name it `release tags`, set enforcement to Active, and target tags matching `v*.*.*`.
   Turn on "Restrict creations", "Restrict updates", and "Restrict deletions".
   Add the Repository admin role to the bypass list, with bypass mode "Always", so that you can push release tags.
   The floating `v1` tag is outside the pattern on purpose, so the `promote` job can move it ([Floating tags](#floating-tags)).
9. **Optional: the sandbox conformance job** ([Conformance](README.md#against-the-sandbox) describes what it does).
   Create a GitHub environment named `conformance` (Settings, Environments), with a deployment rule that restricts it to the `main` branch, and store two secrets there, so no other branch can read them: `ORCID_SANDBOX_CLIENT_ID` and `ORCID_SANDBOX_CLIENT_SECRET`, a client registered under Developer tools at `sandbox.orcid.org`.
   The job names that environment; repository secrets of the same names work too until it exists.
   Add the repository variable `ORCID_SANDBOX_PUBLIC_ID`: the iD of a sandbox record with a public name, and ideally some public works and employments, so item shapes are checked too.
   Then dispatch the Conformance workflow with `job=sandbox`.
   Until all three exist, the job prints a warning naming what is missing and succeeds without running.
10. **Tag `v1.0.0` on the merge commit and push it:** `git switch main && git pull && git tag v1.0.0 && git push origin v1.0.0`.
    Approve the `release` environment once, before `npm`, and watch the `pypi` and `promote` jobs.
11. **After the release:**
    - make the `ghcr.io/nemarorg/orcid-mock` package public and confirm it is linked to this repository (the image's `org.opencontainers.image.source` label does that);
    - pull `:1.0.0`, `:1`, and `:latest` anonymously (`docker logout ghcr.io` first);
    - confirm the `v1` tag points at the release commit, and if not, use the manual fallback under [Floating tags](#floating-tags);
    - dispatch Conformance with `job=services-smoke`;
    - run `bunx @nemarorg/orcid-mock@1.0.0 --version`, and confirm that `next` on both npm packages is `1.0.0` (the `npm` job's log says `next moved: NAME@1.0.0`);
    - install `orcid-mock-testing==1.0.0` in a scratch project (`uv init scratch`, then `uv add orcid-mock-testing==1.0.0` inside it);
    - run `gh attestation verify` on a downloaded binary and on the image (`gh attestation verify oci://ghcr.io/nemarorg/orcid-mock:1.0.0 --repo nemarOrg/orcid-mock`);
    - start [#17](https://github.com/nemarOrg/orcid-mock/issues/17), the adoption in nemar-cli.
