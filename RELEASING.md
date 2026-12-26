# Releasing orcid-mock

For maintainers; nothing here is needed to use the mock.
A release is cut by pushing a tag: the [Release workflow](.github/workflows/release.yml) repeats some of the checks that continuous integration (CI) runs on every pull request, and then publishes.
One version, from `package.json`, numbers the npm package, the image, the binaries, the two [test helpers](README.md#test-helpers), and (as its major) the Action.
The reasoning is in Architecture Decision Records (ADRs) [0005](.context/decisions/0005-distribution-and-release.md), [0008](.context/decisions/0008-client-helpers.md), [0010](.context/decisions/0010-npm-trusted-publishing.md), and [0018](.context/decisions/0018-unscoped-npm-names.md).
The first stable release, `1.0.0`, was published on 2026-11-30, and [the owner checklist](#owner-checklist-for-100) records, in order, what was done by hand for it.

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
   it publishes the two npm tarballs, `orcid-mock` and `orcid-mock-testing`, through npm trusted publishing, each unless that version is already there, and `orcid-mock-testing` to PyPI through trusted publishing (the `pypi` job only uploads the files the earlier job built, and skips a file the index already has);
   it creates the GitHub Release if it does not exist and uploads the binaries and `SHA256SUMS` (replacing any earlier upload);
   and last it moves `latest`, `1`, and `1.2`, and the `v1` tag that `uses: nemarOrg/orcid-mock@v1` follows.
   The `npm` job is where the npm command line runs ([ADR 0010](.context/decisions/0010-npm-trusted-publishing.md)), and the only other place is the owner's terminal, by hand through npm's web login with no token, for a new package's first publish (item 4 of [the checklist](#owner-checklist-for-100)), a deprecation, or a dist-tag move the job prints ([npm dist-tags](#npm-dist-tags), [ADR 0021](.context/decisions/0021-npm-hand-publish.md)): the job installs the npm that `NPM_VERSION` and `NPM_INTEGRITY` pin ([Pins](#pins)), holds no token, and gets provenance from npm.
   Which dist-tag each publish names, and whether `next` moves, follows [npm dist-tags](#npm-dist-tags).
4. A real release runs to the end without an approval once its tag is pushed ([ADR 0022](.context/decisions/0022-release-without-approval.md)), with the tag ruleset and the `release` environment's tag-only deployment policy as its gates.
   The `pypi` environment's reviewers, if it has any, still ask before the PyPI publish.
5. **Release notes.** After the Release run, generate the list of pull requests since the previous release:
   `gh api repos/nemarOrg/orcid-mock/releases/generate-notes -f tag_name=v1.2.3 -f previous_tag_name=v1.2.2 --jq .body > NOTES.md`, where `previous_tag_name` is the tag before this one (for `v1.0.0`, `v1.0.0-rc.2`), left out only for the very first tag, `v1.0.0-rc.1`.
   Add a "Fidelity corrections" section that names each change to what the mock answers since the previous stable release, with its ADR, because [README, Versioning](README.md#versioning) promises that the release notes call these out;
   `1.0.0` has no stable release before it, so its section covers everything since `1.0.0-rc.1`: ADRs 0019 and 0020.
   Then apply the file with `gh release edit v1.2.3 --repo nemarOrg/orcid-mock --notes-file NOTES.md`, and delete `NOTES.md`; it is not committed.

### npm dist-tags

Before it publishes a package, the `npm` job reads the package's packument (the registry's document for it) without credentials, and [`scripts/npm-tags.ts`](scripts/npm-tags.ts) decides from it whether to publish, which dist-tag the publish names, and whether `next` moves.
Every run decides again from the registry, so a re-run after a failure anywhere converges.
Every publish names its tag, because npm refuses to apply `latest` to a version below its highest:

| The version being released | Its tag |
|---|---|
| a stable version above every other stable version that is not deprecated, and at or above `latest` | `latest` |
| any other stable version, such as a patch for an older line | `maint-MAJOR.MINOR` |
| a prerelease at or above `next` and `latest`, and above the highest stable version | `next` |
| any other prerelease, such as one for an older line or one below a newer prerelease | `pre-MAJOR.MINOR` |

So `latest` and `next` only move forward; none of the four tags parses as a semver range, which npm refuses as a tag name.
The job also points `next` at the version, with `npm dist-tag add`, when `next` belongs there (the version takes `next`, or it takes `latest` and is at or above `next`) and the version was published by trusted publishing: by this run, or earlier with a provenance attestation.
After a prerelease, that sets `next` again where the publish has just put it, which proves at the first trusted publish that the trusted publisher may manage dist-tags; after a failed move, a re-run of the failed jobs tries it again.
The log says `next moved: NAME@VERSION` for each move, and a dry run prints the move it would make.
A version created by hand (item 4 of [the checklist](#owner-checklist-for-100)) has no trusted publisher behind it, so the job leaves `next` alone and prints a notice with the `npm dist-tag add` command to run by hand, unless `next` is already on that version; the owner runs it after `npm login --auth-type=web`, then `npm logout`, with no token ([ADR 0021](.context/decisions/0021-npm-hand-publish.md)).
A `maint-` or `pre-` tag follows the version just published in its line, so it moves backwards in one case only: a lower patch of a minor released after a higher one, which this procedure never does; the job then prints a warning that names the tag and the version it left, and carries on, since the image is already public by then.
A dist-tag on the registry that is not a version stops the job with a message that names it.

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
Its `npm` job installs the pinned npm after checking its integrity, decides the dist-tags from the registry as a real run would, runs `npm publish --dry-run` on both tarballs with the tag it chose and without asking for an OpenID Connect token, and prints each `next` move it would make.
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

## The hosted service

The hosted mode (path 4, from `1.2.0`) runs as two Cloudflare Workers on the lab organization's shared Cloudflare account, each with its own Durable Objects, secrets, hostname, and deploy token ([ADR 0015](.context/decisions/0015-hosted-policy.md)):
`orcid-mock-hosted-staging`, the `staging` environment of [`wrangler.hosted.toml`](wrangler.hosted.toml), and `orcid-mock-hosted`, production, its top level.
Only [`deploy-hosted.yml`](.github/workflows/deploy-hosted.yml) deploys them.
For each Worker, the owner does three things by hand, once and in this order (step C6 of the production plan):
creates the Worker, because a token limited to one Worker can update it but cannot create it;
attaches its hostname under the dedicated domain as a Custom Domain, which creates the hostname's Domain Name System record and certificate;
and creates its deploy token, the `Editor` role on that one Worker, expiring one year after its creation, with no zone permission, because a deploy places no route.

The deploy tokens, the account id, and the two Worker secrets live in the owner's Infisical, not in GitHub ([ADR 0026](.context/decisions/0026-hosted-secrets-infisical.md)).
One deploy project, the Infisical project `orcid-mock-hosted` (named like the production Worker, but an Infisical project), holds both hosted environments' deploy values:
its environment `dev` holds staging's and its environment `prod` production's, each in the folder `/orcid-mock-hosted/deploy` with `CLOUDFLARE_API_TOKEN` (that Worker's token) and `CLOUDFLARE_ACCOUNT_ID`, which the deploy reads; it holds nothing else in any environment: no other secret, folder, import, or reference.
The Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) project holds, in its environments `dev` (staging) and `prod` (production), the folder `/orcid-mock-hosted/worker` with `TENANT_ID_KEY` and `ADMIN_TOKEN`, which no identity of this repository's CI can read, because no identity of this repository's CI is a member of the NEMAR project, and which the owner pushes to the Worker by hand (below).
One machine identity in Infisical, `orcid-mock`, serves both hosted environments, with only the OpenID Connect method:
the issuer and discovery address `https://token.actions.githubusercontent.com`;
the audience `orcid-mock-hosted-deploy`;
the subject that `gh api repos/nemarOrg/orcid-mock/actions/oidc/customization/sub` gives as `sub_claim_prefix`, copied from that answer, followed by `:environment:hosted-*`, a glob over the environment name only, never over the ids;
the bound claims `repository_id`, `environment` exactly `hosted-staging` or `hosted-production`, with no glob, so this claim, not the subject, refuses any other `hosted-` environment, `job_workflow_ref` (`nemarOrg/orcid-mock/.github/workflows/deploy-hosted.yml@` and any ref), `event_name` (`workflow_dispatch` or `push`), `ref` (`refs/heads/main` or `refs/tags/v*` only), and `runner_environment` (`github-hosted`);
an access token lifetime and maximum lifetime of 600 seconds, which the deploy checks, and a limit of 2 uses, the two reads, because the instance's revoke route needs no authorization and so uses none;
and membership, with the built-in Viewer role, of the Infisical project `orcid-mock-hosted` only, and of no other project, the NEMAR project included, with the organization role No Access.
Its claims are the union of both environments', so GitHub's deployment policies alone, with a required reviewer while an environment keeps one, decide which ref reaches which environment, and loosening either environment's policies would let its jobs log in with no change in Infisical.
Viewer reads every environment and folder of its project, so a staging deploy job can read production's deploy token; the owner accepted both residuals on 2026-12-02 (ADR 0026, [ADR 0027](.context/decisions/0027-hosted-deploys-without-approval.md)); adding anything to the deploy project makes it readable by both environments' deploy jobs, and is a change to ADR 0026.

| Setting | Kind | What it holds |
|---|---|---|
| `hosted-staging` | GitHub environment | Admin bypass off, and the deployment branch `main` alone, with no required reviewer since 2026-12-03 (step C19; [ADR 0029](.context/decisions/0029-no-required-approval-on-main.md)); no secret; the variables `HOSTED_HOSTNAME` (staging's bare hostname), `HOSTED_ALLOWED_OWNER_IDS`, `INFISICAL_IDENTITY_ID`, and `INFISICAL_PROJECT_SLUG` (below). |
| `hosted-production` | GitHub environment | Admin bypass off, and the deployment tags `v*.*.*` only, with no required reviewer from step C9 (one is allowed); no secret; the same variables, with production's hostname and the same identity and project. |
| `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_SLUG` | Each hosted environment's variables | The id of the machine identity `orcid-mock`, and the slug of the deploy project, the Infisical project `orcid-mock-hosted`, each the same in both environments, and never the NEMAR project. Neither is a secret: the identity admits only the deploy job of a hosted environment. As for the switches, the gate refuses every run while a repository or organization variable of either name exists. |
| `CREATION_ENABLED`, `SERVING_ENABLED` | Each hosted environment's variables | The kill switches, `true` or `false`, and `true` when unset; only the owner writes them ([How to flip a kill switch](#how-to-flip-a-kill-switch)). Every deploy, a pushed tag's included, passes the environment's values to the Worker, and refuses to deploy on any other value. No repository or organization variable may have either name, because a job reads one of those when its environment has none; the gate refuses every run while one exists. |
| `HOSTED_ALLOWED_OWNER_IDS` | Each hosted environment's variable | The GitHub owners, organizations or users, that may create tenants: their decimal ids, separated by commas, with no spaces ([ADR 0024](.context/decisions/0024-creation-allowlist.md)); `nemarOrg`'s alone at launch. Each deploy passes it to the Worker as `ALLOWED_OWNER_IDS`, and refuses to deploy when it is empty or malformed. As for the switches, the gate refuses every run while a repository or organization variable of this name exists. |
| `HOSTED_HOSTNAME_STAGING`, `HOSTED_HOSTNAME_PRODUCTION` | Repository variables | The hostnames the probe reads; a Worker is probed on schedule once its variable is set. |
| `TENANT_ID_KEY`, `ADMIN_TOKEN` | Each Worker's secrets, in Cloudflare, kept in the NEMAR project's `/orcid-mock-hosted/worker` in Infisical | Set by the owner in a terminal, never by a workflow (below). |

Like the `release` environment ([ADR 0022](.context/decisions/0022-release-without-approval.md)), neither hosted environment needs a reviewer ([ADR 0027](.context/decisions/0027-hosted-deploys-without-approval.md)): production loses its reviewer in step C9, before `v1.2.0`'s tag, and staging lost its reviewer in step C19 on 2026-12-03, the same day the owner decided that `main` requires no approval ([ADR 0029](.context/decisions/0029-no-required-approval-on-main.md)).
Both keep "Allow administrators to bypass configured protection rules" off, because a hosted deploy writes to an account that other projects share; the workflow refuses to deploy through either one otherwise.
What staging runs is then guarded by `main`'s pull-request rule with 0 required approvals and its required status checks, and what production runs by the tag ruleset and the tag's Release run; ADR 0027 states the residuals.

### How a deploy runs

- **The gate.** Every run starts with a `gate` job that has no environment and no secret and installs nothing, and that fails, rather than skips, on anything it refuses, so a refused run never reaches an environment.
  It checks the ref (below); that `wrangler.hosted.toml` names each environment's Worker; and that the file has no binding kind but Durable Objects of the Worker's own classes, migrations, `vars`, `observability`, and rate limits, because a deploy token can bind any key-value, object-storage, or database resource of the shared account.
  It refuses every run while the repository tracks a file whose name is `.env` or starts with `.env.`, because Wrangler 4 loads such files from its working directory, and one could send a deploy's token to another address; every Wrangler command of the workflow also names an empty file with `--env-file`, so no default `.env` file is read ([ADR 0027](.context/decisions/0027-hosted-deploys-without-approval.md)).
  For a real deploy, it reads the environment through GitHub's interface and refuses unless the environment exists, keeps admin bypass off, and has custom deployment policies whose names are exactly the environment's form:
  for `hosted-staging`, the branch `main` alone, with or without a required reviewer (it has had none since 2026-12-03);
  for `hosted-production`, the tag pattern `v*.*.*` alone, with or without a required reviewer.
  For production, it also refuses unless an active tag ruleset covers `refs/tags/v*.*.*`, with nothing excluded, and restricts the creation, update, and deletion of those tags.
  It logs the rule types, the reviewer count, the policies' names, and the ruleset's name, enforcement, and rule types, and before any of this checks its own comparisons on fixed answers, so a broken comparison refuses every deploy.
  Every run, a dry run's included, also fails while a repository or organization variable named `CREATION_ENABLED`, `SERVING_ENABLED`, `HOSTED_ALLOWED_OWNER_IDS`, `INFISICAL_IDENTITY_ID`, or `INFISICAL_PROJECT_SLUG` exists, naming the variable and never its value, because a deploy job would read it where its environment has none.
  A dry run only reports what that check would find.
- **Staging** is a hand dispatch from `main` only:
  `gh workflow run deploy-hosted.yml --repo nemarOrg/orcid-mock --ref main -f environment=staging`.
  The run waits for the `hosted-staging` reviewer if one is ever added, then deploys; nothing deploys staging on a push to `main`.
- **Production** deploys from a release tag `vX.Y.Z`, in digits only; a prerelease tag such as `v1.2.0-rc.1` starts nothing.
  Pushing the tag starts the Release workflow and, beside it, `deploy-hosted.yml`, whose gate requires that the run's commit is a first-parent commit of `main`, that the tag is `v` and `package.json`'s version, and that it is the highest such tag in the repository: production runs only the highest stable release, and a rollback is a new patch release.
  A second job, with no environment, then waits for the tag's Release run, polling once a minute for at most 120 minutes, and fails unless the latest push run of `release.yml` for the tag's commit has concluded `success`; the production job needs both, so a failed release never deploys, and a dispatch on the tag passes only once its Release run has passed.
  If the Release run failed and its failed jobs are re-run until it passes, dispatch the deploy again on the tag (`gh workflow run deploy-hosted.yml --repo nemarOrg/orcid-mock --ref vX.Y.Z -f environment=production`), or re-run all of the deploy run's jobs, never only its failed jobs, which would skip the gate; the production job checks again that the tag is still the highest stable tag before it deploys.
  The person who pushes the release tag is production's only human gate: the tag ruleset admits the repository admin role alone, so the owner pushes release tags, or the manager does at the owner's request ([ADR 0029](.context/decisions/0029-no-required-approval-on-main.md)).
  `1.2.0`'s tag is the first, after step C9 removes production's reviewer: it deploys production once its Release run has passed.
- Each deploy installs the Worker's runtime dependencies (`--production`, so not the tests' Wrangler) and the deploy's own Wrangler from `deploy/` ([Pins](#pins)) in steps that hold no token and run without the variables that request an OpenID Connect token, which is defense in depth, not a boundary: earlier steps and their post steps receive those variables, and Wrangler and its children can read the deploy step's starting environment; the limit is the identity's bound claims, its membership, as a Viewer, of the deploy project alone, and the environment's deployment policies, so a token minted elsewhere in a production job also reaches staging's deploy token, and one minted in a staging job production's;
  then its last step requests the job's OpenID Connect token for the audience `orcid-mock-hosted-deploy`, logs in to Infisical as the hosted machine identity, reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from `/orcid-mock-hosted/deploy` of its environment in the deploy project, masks both,
  runs `wrangler deploy` with `--env-file` naming an empty file, `--name` set to that Worker, `PUBLIC_BASE_URL` set to `https://HOSTED_HOSTNAME`, both kill switches from the environment's variables, `ALLOWED_OWNER_IDS` from `HOSTED_ALLOWED_OWNER_IDS`, `PROBE_REPOSITORY_ID` set to this repository's id, and `--durable-objects-code-update-mode immediate`, and with no route, so the Worker's Custom Domain stays as the owner attached it,
  and revokes the Infisical access token whatever the result; it logs that it logged in, read the two names, and revoked the token, and never a value; a failed revocation fails the step and says whether the deploy itself succeeded.
  The token and the account id reach only that last step's shell, never `GITHUB_ENV`, `GITHUB_OUTPUT`, or a file.
  While Infisical is down, or a token has expired, nothing deploys: [How to stop serving without a deploy](#how-to-stop-serving-without-a-deploy) says what to do then.
  The Worker's secrets survive a deploy; a variable set in the dashboard does not.
  No deploy sets a `TEST_ONLY_` setting, with which the Worker answers `500`.
  Real deploys to one environment queue behind each other, and none is cancelled or replaced while it waits, a kill-switch flip included.
- **A dry run**, `-f dry-run=true`, runs from any branch: it bundles the Worker with the same arguments and a placeholder hostname under `.invalid`, with `--dry-run`, so nothing is uploaded, and it uses no environment, no Infisical login, and no credential.
  It bundles with both kill switches `true`, because only a job inside the environment can read its variables (GitHub's interface answers the run's own token `403`).

### How to flip a kill switch

`CREATION_ENABLED` (creating tenants) and `SERVING_ENABLED` (every tenant request) are each hosted environment's variables, which only the owner writes, and the Worker answers `503` while one is `false`.
Every deploy passes the environment's values, a pushed tag's deploy included, so no deploy turns a switch back on that the owner set `false` (the lead's ruling lead-c4-2); a switch takes effect with the next deploy.
To flip one, set the variable, then dispatch a deploy:

`gh variable set SERVING_ENABLED --env hosted-production --repo nemarOrg/orcid-mock --body false` (or `CREATION_ENABLED`, and `--body true` to turn it back on);
`gh variable get SERVING_ENABLED --env hosted-production --repo nemarOrg/orcid-mock` shows it, and an unset variable is `true`.

Real deploys to one environment queue behind each other in that environment's group, `deploy-hosted-production` (or `deploy-hosted-staging`), so a flip waits behind a run whose deploy job is already queued there.
A tag's run that is still waiting for its Release run holds no place in the group, so it does not block a flip, and when it deploys it passes the switch as the owner set it; leave it running.
For production, dispatch on the current release tag, the highest `vX.Y.Z`, whose Release run has already passed:
`gh workflow run deploy-hosted.yml --repo nemarOrg/orcid-mock --ref vX.Y.Z -f environment=production`.
For staging, set the variable with `--env hosted-staging` and dispatch with `-f environment=staging` and `--ref main`.
The switch takes effect at once, because the immediate code update restarts every Durable Object on the new version.
The deploy job logs the values it passed, `CREATION_ENABLED=... SERVING_ENABLED=...`, in its "Read the kill switches" step.

- To check a switch from outside: while `SERVING_ENABLED` is `false`, a tenant request answers `503` before its id is checked, so `curl -s -o /dev/null -w '%{http_code}\n' "https://HOSTED_HOSTNAME/t/$(openssl rand -hex 32)/"` prints `503`, and `404` once serving is back on;
  while `CREATION_ENABLED` is `false`, `curl -s -o /dev/null -w '%{http_code}\n' -X POST "https://HOSTED_HOSTNAME/tenants"` prints `503`, and `401` once creation is back on, because that request carries no token.
- `GET /tenants/metrics`, with the Worker's operator token, reports `creation_enabled` and `serving_enabled` as the Worker reads them.
- A probe that runs while either switch is off fails, by design: during a drill, that red run is expected, and the probe passes again once both are on.

### How to stop serving without a deploy

When no deploy can run, because Infisical is down or a deploy token has expired, a flip cannot take effect through a deploy ([ADR 0026](.context/decisions/0026-hosted-secrets-infisical.md)).
Then, in this order:

1. Set the environment's `SERVING_ENABLED` to `false` as above, so that no later deploy turns serving back on.
2. In Cloudflare's dashboard, add a rule to the dedicated zone's Web Application Firewall custom rules that blocks requests whose hostname is the Worker's `HOSTED_HOSTNAME`; it survives deploys and expired tokens, and it is the default stop ([ADR 0026](.context/decisions/0026-hosted-secrets-infisical.md)).
   Instead of the rule, the Worker's own `SERVING_ENABLED` variable can be set to `false` in the dashboard, which the next deploy replaces with the environment's value.
3. Check it from outside: the `curl` of a tenant request above answers `403` from Cloudflare under the rule, or `503` under the Worker variable.

Remove the rule once a deploy has passed `SERVING_ENABLED` as the owner wants it.

### How to add or remove an owner

Only the GitHub owners in `HOSTED_ALLOWED_OWNER_IDS` create tenants, `nemarOrg` alone at launch; anyone else asks with an issue in this repository, which the creation's `403 owner_not_allowed` answer points to ([ADR 0024](.context/decisions/0024-creation-allowlist.md)).
Who is listed, and every cap, may change without notice.
To add an owner, once a maintainer agrees:

1. Read its id, which is public, with `gh api users/NAME --jq .id` (an organization answers there too); ids, not names, because a name can be changed and then taken by another account.
2. Append it to the variable in each environment, comma-separated with no spaces: `gh variable get HOSTED_ALLOWED_OWNER_IDS --env hosted-staging --repo nemarOrg/orcid-mock` shows the list, and `gh variable set HOSTED_ALLOWED_OWNER_IDS --env hosted-staging --repo nemarOrg/orcid-mock --body "LIST"` sets it; then the same with `--env hosted-production`.
   Never write the list into the repository.
3. Deploy each Worker, which is when the list takes effect: staging by dispatch, and production by a dispatch on the current release tag ([How to flip a kill switch](#how-to-flip-a-kill-switch) shows both).
4. Answer the issue.

Removing an owner is the same with its id taken out.
Its live tenants keep serving until they expire, at most 24 hours after their last renewal, because every renewal now answers `403`;
to end them at once, `DELETE /tenants?owner=PSEUDONYM` with the operator token deletes every tenant of that owner and answers how many.
The registry and the logs name owners by pseudonym only, never by id: once the owner is off the list, each refused renewal of its tenants logs `tenant_renewal_refused` with its pseudonym, and `GET /tenants` lists the same pseudonym beside each of its tenants.

### How to rotate a token

Each deploy token expires one year after its creation; a dated issue in this repository, opened when the token is created (steps C6 and C9), reminds the owner 30 days before.
Rotate it then, and at once on any suspicion that it was exposed; a suspected compromise of either hosted deploy job rotates both tokens.
Rotate both tokens whenever the identity's binding changes, because it reads both (removing a ref from its `ref` claim was such a change, and both tokens were rotated for it on 2026-12-03), and whenever the administrators of the Infisical instance, of its organization, or of the deploy project change, because each of them can read both:

1. Create its replacement in Cloudflare with the same policy: the `Editor` role on that one Worker, no zone permission, expiring one year after its creation.
2. Store it as `CLOUDFLARE_API_TOKEN` in `orcid-mock-hosted`'s environment for it (`dev` for staging, `prod` for production), folder `/orcid-mock-hosted/deploy`, pasting the value into Infisical's dashboard, never into a command line.
3. Prove it with a deploy (for production, a dispatch on the current release tag), whose last step logs that it read the two names.
4. Revoke the old token in Cloudflare.
5. Read the Cloudflare account's audit log since the last rotation for deployments of `orcid-mock-hosted` and `orcid-mock-hosted-staging` and changes to their tokens that no deploy run explains.
   Infisical's own record of logins and reads would need a paid plan, and is not available today (ADR 0026).
6. Open the next dated reminder issue, due 30 days before the new token's expiry.

An expired token fails the deploy step and changes nothing.

`TENANT_ID_KEY` and the operator `ADMIN_TOKEN` are each Worker's own secrets.
The NEMAR project's `/orcid-mock-hosted/worker` folder, in the Worker's environment, is their source of record, which no identity of this repository's CI can read: the owner stores a new value there first, then sets it on the Worker in a terminal, from a file and on standard input, never as an argument, with the deploy's Wrangler:
`bun x wrangler@4.176.0 secret put NAME --env-file EMPTY_FILE --config wrangler.hosted.toml --env staging`, without `--env staging` for production, with `CLOUDFLARE_ACCOUNT_ID` exported in that shell, and with `EMPTY_FILE` an empty file of the owner's outside the checkout (`: > EMPTY_FILE`), so that Wrangler reads no `.env` file;
then a deploy restarts every object on the new value.
Rotating `TENANT_ID_KEY` cuts off every tenant and resets every creator's quota (ADR 0015).

### The probe

[`probe-hosted.yml`](.github/workflows/probe-hosted.yml) runs [`scripts/probe-hosted.sh`](scripts/probe-hosted.sh) every 6 hours for each Worker whose repository variable is set, and by hand with `gh workflow run probe-hosted.yml --repo nemarOrg/orcid-mock -f environment=staging` (or `production`, the default).
It holds no secret: it creates a tenant with the job's GitHub Actions OpenID Connect token, whose audience is the Worker's name, loads the starter fixture, runs the conformance suite against the tenant with `CONFORMANCE_REQUIRE_ITEMS=1`, and checks that a made-up tenant id answers `404`.
Its last step, [`scripts/probe-hosted-delete.sh`](scripts/probe-hosted-delete.sh), runs whether or not the probe passed (`if: always()`): it checks that `/policy` answers `200`, then deletes the tenant with `DELETE {base URL}/__admin/tenant` and its admin token, expecting `204` and retrying once after no answer or a server error, and fails the run otherwise; only when that deletion fails does the tenant hold its place until it expires.
Run from `main`, the probe creates in a reserved pool of 2 live tenants and 8 creations a day that nothing else can use, with a burst guard of its own and without the hourly quota per repository, so no other creation, `nemarOrg`'s and this repository's included, can lock it out; a pool tenant lives 1 hour, which no renewal extends, so one scheduled run holds a place at a time and the other is for a dispatched run (ADR 0024).
Run from another branch, the probe creates within `nemarOrg`'s own caps, and its tenant lives at most 24 hours, the worst case when its deletion fails; `GET /tenants/metrics` counts the pool as `pool_live_tenants` and `pool_creations_today`.
Only the script's token request can mint an OpenID Connect token: the install and the suite run without the variables that allow one.
The tenant id, its admin token, and the OpenID Connect token are masked in the log, each after its form is checked.
A failed run is the uptime alert; GitHub sends a scheduled run's failure notice to the user who last changed the workflow's `cron` line, or who last turned the workflow back on.
GitHub turns off a public repository's scheduled workflows after 60 days with no activity in it; turn the probe back on in the Actions tab.

## Pins

### What Dependabot proposes

Each proposal waits seven days after the release, and each is a pull request to review, not an automatic merge.

- **GitHub Actions:** the full commit hash and the version comment of every `uses:` line in `.github/workflows/`.
- **Bun packages:** the exact dependencies in `package.json`, in `clients/node/package.json`, and in `deploy/package.json`, with their lockfiles.
  That includes `@types/bun`, which must not be merged alone: see the Bun row below.
  It also includes the hosted deploy's Wrangler in `deploy/` (4.176.0, published 2026-12-17), apart from the repository's own Wrangler 4.116.0, which only the tests use ([ADR 0011](.context/decisions/0011-cloudflare-durable-objects-hosting.md)).
  Before merging a proposal for it, check that `deploy/node_modules/.bin/wrangler deploy --help` still lists `--durable-objects-code-update-mode` and that its `engines.node` admits the pinned Node 24, dispatch a dry run (`-f dry-run=true`) for each environment on the proposal's branch, and change the version in this item and in the `secret put` command of [The hosted service](#the-hosted-service).
  `deploy/bunfig.toml` keeps the seven-day rule for a `bun install` or `bun add` run there by hand, which the root `bunfig.toml` does not reach.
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
| Bun | `packageManager` and `@types/bun` in `package.json` and in `clients/node/package.json`; the `oven/bun` tag and digest in `Dockerfile` | These five move together, in one pull request: when Dependabot proposes `@types/bun`, add the rest to its branch (or bump all five by hand), then run `bun install` in both directories to refresh the lockfiles. The workflows read the version from `package.json`. `scripts/build-binaries.ts` passes `--trim`, which Bun calls experimental, so also run the conformance suite against a compiled binary (the `e2e` job does, in the image), and compare the binaries' sizes. |
| Bun 1.4, the oldest line `engines.bun` admits | `bun-version` in the `bun-1-4` job of `ci.yml` | Take the newest 1.4 release that is at least seven days old. When `engines.bun` moves past 1.4 (in `package.json`, `clients/node/package.json`, and `README.md`), move this pin and the job's name and check to the new oldest line, or delete the job if the Bun row's version is that line. |
| `setup-uv` `version` (uv itself) | every `astral-sh/setup-uv` step in `ci.yml` and `release.yml` | Change them all to the same release (`grep -n 'version: "0' .github/workflows/*.yml` finds them), and run `uv lock --check` in `clients/python`. |
| Node | the two `node-version` lines of `actions/setup-node` in `ci.yml` (24 and 22), the one in the `npm` job of `release.yml` (24), and the one in each job of `deploy-hosted.yml` (24) | Take the newest release of each line from <https://nodejs.org/dist/index.json> that is at least seven days old. The Node 24 values in `release.yml` and `deploy-hosted.yml` move with `ci.yml`'s, in the same pull request. The helper's `engines.node` (`>=22`) is the range it supports, not a pin. |
| npm (`NPM_VERSION`) and its integrity (`NPM_INTEGRITY`, `5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg==` for 11.21.3) | `release.yml`, the `npm` job | Take the newest npm 11 release that is at least seven days old (`curl -s https://registry.npmjs.org/npm \| jq -r '.time \| to_entries[] \| select(.key \| test("^11\\.[0-9]+\\.[0-9]+$")) \| "\(.value) \(.key)"' \| sort \| tail -3`), never below 11.21.0, which managing dist-tags under OpenID Connect (OIDC) needs; set `NPM_INTEGRITY` to its `dist.integrity` in the same commit (`curl -s https://registry.npmjs.org/npm/VERSION \| jq -r .dist.integrity`, without the `sha512-` prefix), and the integrity in this row with it; check that its `engines.node` admits the pinned Node 24, and that a release dry run's `npm` job prints the new version and that its tarball matches `NPM_INTEGRITY`. |
| `overrides`: undici 7.30.2, sharp 0.35.5, ws 8.23.0 | `overrides` in `package.json` | Each lifts a vulnerable version that Miniflare 4.20260730.0, a development dependency, pins exactly: undici 7.28.0 (GHSA-4w7w-5xrc-9h26, GHSA-2m5v-pch6-74hx, and others, fixed by 7.30.1), sharp 0.35.2 (GHSA-wq5f-xc86-pv6w, fixed by 0.35.5, and GHSA-rgj7-g3m4-5g8c, fixed by 0.35.4), and ws 8.21.0 (GHSA-37g9-w4hg-h9qr, fixed by 8.23.0). At every Miniflare bump, delete each override whose package Miniflare's own pin reaches or passes, because an override left behind holds the package back (`grep '"miniflare"' bun.lock` shows the pins), then run `bun install` and `bun audit`. `deploy/` needs none since Wrangler 4.176.0, whose Miniflare depends on ws 8.23.1. |
| zizmor | `uvx zizmor@<version>` in `ci.yml`, and the comment in `.github/zizmor.yml` | Change both, run `uvx zizmor@<version> --offline .github/workflows action.yml`, and fix or document any new finding. |

## Owner checklist for 1.0.0

These are repository and registry settings; no workflow or pull request creates them.
Do them in this order.

1. **Merge [pull request #20](https://github.com/nemarOrg/orcid-mock/pull/20) into `main` with a regular merge,** not a squash, so the phase history stays.
   Done on 2026-10-02 (merge commit `d430862`).
2. **Repository hardening** (Settings, Advanced Security and Rules):
   turn on secret scanning and push protection, and turn on private vulnerability reporting, which [`SECURITY.md`](SECURITY.md) tells reporters to use;
   add a branch ruleset on `main` that blocks deletion and force pushes, requires a pull request, and requires the CI jobs `check`, `clients`, `binaries`, `docker`, and `e2e`;
   optionally, turn on "Require actions to be pinned to a full-length commit SHA" (Settings, Actions, General), which every workflow here already satisfies.
3. **Dry run.**
   Actions, Release, Run workflow, from `main`, with "dry-run" on.
   Expect green, with notices that the npm and PyPI trusted publishers were not checked ([Dry run](#dry-run)).
4. **npm: a hand publish first, then trusted publishing.**
   Done: `1.0.0-rc.1` of both packages was published this way on 2026-11-30, and `1.0.0-rc.2` was the trusted publishers' first publish on 2026-12-01 Coordinated Universal Time (UTC); the rest of this item is kept for a new package.
   This hand publish, the deprecation below, and a printed `npm dist-tag add` are the only npm commands the owner runs, each through the web login with no token ([ADR 0021](.context/decisions/0021-npm-hand-publish.md)).
   Both packages are unscoped, `orcid-mock` and `orcid-mock-testing`, and owned by the npm account `nemar-org`, which also publishes nemar-cli ([ADR 0018](.context/decisions/0018-unscoped-npm-names.md), the owner's decision of 2026-11-30).
   npm offers no trusted publisher for a package that does not exist yet (the owner's check of 2026-11-29), so the first tag's packages, such as `v1.0.0-rc.1`'s, are created by a minimal hand publish, on the day of that tag and before pushing it:
   download the tarballs from the dry run of the release-cut commit (item 3) with `gh run download RUN --repo nemarOrg/orcid-mock -n server-dist -n node-dist -D DIR`, check that both file names carry the version being released,
   then sign in with `npm login --auth-type=web`, which opens a browser sign-in,
   and publish each tarball with `script -q /dev/null npm publish ./TARBALL --access public --tag next --auth-type=web` on macOS,
   or `script -q -e -c "npm publish ./TARBALL --access public --tag next --auth-type=web" /dev/null` on Linux (`-e` passes on npm's exit status), approving two-factor authentication in the browser (`script` gives npm a terminal, so its web prompt can wait for the approval);
   `--access public` changes nothing for an unscoped package, which is always public, and stays to match the `npm` job;
   then run `npm logout`.
   No access token is created by hand: the only token is the login session's, which `npm logout` revokes; this route worked on 2026-11-30.
   npm holds a new package's first publish as a staged release: its page on npmjs.com shows a "Temporary Holding Version" `0.0.0-stage` while the registry answers Not found (on 2026-11-30 the testing package cleared in about three minutes, and the server package was still held when both were deleted).
   The holding version does not go away when the release clears: `0.0.0-stage` stays in each package's packument as an installable placeholder (published 2026-11-30 at 08:57 UTC on both packages), so deprecate it by hand on each package once the first version is live, with `npm deprecate NAME@0.0.0-stage "MESSAGE"` after `npm login --auth-type=web`, then `npm logout`.
   So before pushing the tag, wait until `curl -s https://registry.npmjs.org/NAME | jq -r '."dist-tags".next'` prints the version being released for both packages, approving any version that npmjs.com's Staged Packages tab lists as waiting;
   a tag pushed earlier makes the `npm` job try to publish through a trusted publisher that does not exist yet, and fail.
   If the web route fails, publish with a one-time code instead: run `npm login`, then, for each tarball, `npm publish ./TARBALL --access public --tag next --otp CODE`, where `CODE` is a current two-factor authentication code, then `npm logout`, which revokes the session token;
   the npm command line needs a path that is absolute or starts with `./`, because it reads a bare `dir/file.tgz` as a GitHub repository.
   The first tag's Release run then skips npm, because both versions exist.
   The trusted publishers were added on the day of the next tag, `v1.0.0-rc.2` (the owner's answer to question Q12 of the production plan, 2026-11-29), and its Release run 46478885054 was their first publish.
   No npm token is created or stored for the workflow: the `npm` job publishes through trusted publishing ([npm's documentation](https://docs.npmjs.com/trusted-publishers), [ADR 0010](.context/decisions/0010-npm-trusted-publishing.md)).
   On that day, for each of `orcid-mock` and `orcid-mock-testing`, add a trusted publisher on npmjs.com: the package's Settings, "Trusted Publisher", GitHub Actions;
   organization `nemarOrg`, repository `orcid-mock`, workflow `release.yml`, environment `release`;
   allow direct `npm publish`, and turn on "Allow npm dist-tag", because the `npm` job also moves the `next` dist-tag ([npm dist-tags](#npm-dist-tags)).
   The environment `release` is what limits publishing to runs from `v*.*.*` tags: a trusted publisher saved without it lets any run of `release.yml`, on any branch, publish.
   A new trusted publisher expires unless its first publish succeeds within two days, so add both on the day of the tag that should use them, not before.
   npm does not check a configuration when it is saved, so a typo surfaces only when the `npm` job runs, after the image is public.
   npm cannot change a saved configuration's required fields ([npm's documentation](https://docs.npmjs.com/trusted-publishers)), so delete the wrong trusted publisher and add it again with the values corrected, which starts a new two-day window, then re-run the failed jobs.
   On rc.2's day, attempt 1 of Release run 46478885054 failed in the `npm` job with `ENEEDAUTH` at the first publish because one entry was wrong; after the correction, attempt 2 published both packages.
   When a Release run has published both packages through their trusted publishers, set each package's Settings, "Publishing access", to "Require two-factor authentication and disallow tokens", and delete any npm token left from a hand publish.
5. **GitHub environment `release`** (Settings, Environments, New environment), created before any run.
   Under "Deployment branches and tags", choose "Selected branches and tags" and add a tag rule `v*.*.*`.
   The environment has had no required approval since 2026-11-30 ([ADR 0022](.context/decisions/0022-release-without-approval.md)), so a pushed tag publishes without a pause; the tag ruleset (item 8) and the tag rule above are the release's gates.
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
10. **Delete README's prerelease paragraph in the release-cut pull request for `1.0.0`:** the paragraph at the end of [README, Versioning](README.md#versioning) that begins "A prerelease gets only its exact tags", since the floating tags and npm's `latest` resolve once `1.0.0` is out.
    Done in [pull request #128](https://github.com/nemarOrg/orcid-mock/pull/128).
11. **Tag `v1.0.0` on the merge commit and push it:** `git switch main && git pull && git tag v1.0.0 && git push origin v1.0.0`.
    Done on 2026-11-30 at `28fc04f`, Release run [46572611182](https://github.com/nemarOrg/orcid-mock/actions/runs/46572611182).
12. **After the release:**
    - done on 2026-11-30, after the `1.0.0-rc.1` release (step A3.2 of the production plan): make the `ghcr.io/nemarorg/orcid-mock` package public and confirm it is linked to this repository (the image's `org.opencontainers.image.source` label does that);
    - pull `:1.0.0`, `:1`, and `:latest` anonymously (`docker logout ghcr.io` first);
    - confirm the `v1` tag points at the release commit, and if not, use the manual fallback under [Floating tags](#floating-tags);
    - dispatch Conformance with `job=services-smoke`;
    - run `bunx orcid-mock@1.0.0 --version`, and confirm that `next` on both npm packages is `1.0.0` (the `npm` job's log says `next moved: NAME@1.0.0`);
    - install `orcid-mock-testing==1.0.0` in a scratch project (`uv init scratch`, then `uv add orcid-mock-testing==1.0.0` inside it);
    - run `gh attestation verify` on a downloaded binary and on the image (`gh attestation verify oci://ghcr.io/nemarorg/orcid-mock:1.0.0 --repo nemarOrg/orcid-mock`);
    - start [#17](https://github.com/nemarOrg/orcid-mock/issues/17), the adoption in nemar-cli.
