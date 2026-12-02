# Architecture Decision Record (ADR) 0026: Hosted secrets in Infisical, and one-year deploy tokens

**Status:** accepted; amends [ADR 0015](0015-hosted-policy.md)
**Date:** 2026-12-02
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode (path 4) of this mock of the Open Researcher and Contributor ID (ORCID) service deploys two Cloudflare Workers from `.github/workflows/deploy-hosted.yml`, each with its own account-owned Cloudflare token limited to that one Worker ([ADR 0015](0015-hosted-policy.md)).
ADR 0015 kept each token and the account id as secrets of the Worker's GitHub environment, `hosted-staging` or `hosted-production`, behind a required reviewer, with tokens that expire within 90 days.
On 2026-12-02 the owner decided two amendments (the production board's log, Decisions):
the deploy tokens expire one year after their creation,
and the hosted secrets move out of GitHub to the Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) project in the owner's Infisical, which the owner judges more secure.
No GitHub secret had been set yet (step C6 was on hold before its secrets), so nothing migrates.
The owner's answers of the same day settle the setting:
a self-hosted Infisical instance that answers from the internet (QI1, QI1c);
the existing NEMAR project with its default environments `dev` and `prod` (QI2, QI2b);
two new machine identities, one per hosted environment, and not the OpenID Connect (OIDC) identity another application already has (QI3, QI3b);
the owner and NEMAR's project administrators as the readers (QI4);
and, as the emergency stop, a zone firewall rule (QI8).
Whatever reads the secrets must keep what the environments give today: nothing is released until the environment's reviewer approves, and the workflow's gate, a job with no environment and no secret, still checks each environment before any deploy.

## Decision

**What lives in Infisical.**
The NEMAR project holds, in each of its environments `dev` (for `hosted-staging`) and `prod` (for `hosted-production`), two folders:
`/orcid-mock-hosted/deploy` holds `CLOUDFLARE_API_TOKEN`, that Worker's own `Editor` token, and `CLOUDFLARE_ACCOUNT_ID`, which a deploy reads;
`/orcid-mock-hosted/worker` holds `TENANT_ID_KEY` and `ADMIN_TOKEN`, for which Infisical is now the source of record, and which the owner pushes to the Worker by hand with `wrangler secret put` (steps C6 and C9).
No identity that continuous integration (CI) uses can read the worker folder.
At run time `TENANT_ID_KEY` and `ADMIN_TOKEN` are still each Worker's secrets, so what ADRs 0013, 0014, and 0015 say of them stays true.

**How a deploy reads them, with no third-party action.**
Each environment job has `permissions: id-token: write` besides `contents: read`; the gate and the dry run keep `contents: read` alone.
The job's last step does everything in its own shell:
it requests the job's GitHub Actions OIDC token for the audience `orcid-mock-hosted-deploy`, written in the workflow, which is neither the repository's default audience nor a Worker's name;
logs in at the instance's `POST /api/v1/auth/oidc-auth/login` with the environment's identity id;
checks that the access token lives at most 10 minutes;
reads exactly `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from `/orcid-mock-hosted/deploy` of that environment through `GET /api/v3/secrets/raw/{secretName}`, with imports and references off;
masks each value with `::add-mask::` before anything else is printed;
runs Wrangler with the two in its environment;
and revokes the access token through `POST /api/v1/auth/token/revoke` whatever the deploy's result, failing the step when it cannot.
Every credential reaches `curl` on standard input, never on a command line, and none goes to `GITHUB_ENV`, `GITHUB_OUTPUT`, or a file, so no later step or post action can see one.
The two install steps run without the variables that let a step request an OIDC token.

**The instance's address is a constant** of the deploy step, `https://infisical.nemar.org`, as is the audience; no variable names either, so no setting can send the job's OIDC token elsewhere.
The environment variables `INFISICAL_IDENTITY_ID` and `INFISICAL_PROJECT_SLUG` name the identity and the project, and the deploy step refuses a value of the wrong shape.

**Two dedicated machine identities**, one per hosted environment, each with only the OIDC authentication method:
the issuer and discovery address `https://token.actions.githubusercontent.com`;
the audience `orcid-mock-hosted-deploy`;
the subject that GitHub's immutable-subject format gives this repository's job in that environment, the prefix that `gh api repos/nemarOrg/orcid-mock/actions/oidc/customization/sub` reports followed by `:environment:hosted-staging` or `:environment:hosted-production`, copied, never typed, and with no glob;
the bound claims `repository_id`, `environment`, `job_workflow_ref` (`nemarOrg/orcid-mock/.github/workflows/deploy-hosted.yml@` and any ref), `event_name` (staging: `workflow_dispatch`; production: `push` or `workflow_dispatch`), `ref` (staging: `refs/heads/main` or the Epic C branch; production: `refs/tags/v*`), and `runner_environment` (`github-hosted`);
an access token lifetime and maximum lifetime of 600 seconds, which the deploy step checks;
a limit of 3 uses, the two reads and the revocation;
and a role that reads only its environment's `/orcid-mock-hosted/deploy` folder.
GitHub names an environment in a token's subject only for a job that declares that environment, and runs such a job only after the environment's reviewer approves, so the identities reproduce the reviewer gate: no job before approval, and no other job, workflow, or repository, can log in.
One identity for both environments would let the staging job read production's token; reusing the other application's identity would either break its binding or let either application's jobs read the other's secrets.

**What stays in GitHub.**
Both environments, their required reviewers, their branch and tag policies, administrators' bypass off, and their variables: `HOSTED_HOSTNAME`, `HOSTED_ALLOWED_OWNER_IDS`, `CREATION_ENABLED`, `SERVING_ENABLED`, `INFISICAL_IDENTITY_ID`, and `INFISICAL_PROJECT_SLUG`.
No environment, repository, or organization secret.
The gate checks what it checked before, and also refuses every run while a repository or organization variable named `INFISICAL_IDENTITY_ID` or `INFISICAL_PROJECT_SLUG` exists, because a deploy job would read it where its environment has none; its self-check runs each of the five refused names on fixed values first.

**Tokens last one year.**
Each Worker's deploy token expires one year after its creation, in place of ADR 0015's 90 days.
A dated GitHub issue, opened by C6 for staging's token and by C9 for production's, reminds the owner 30 days before each expiry (risk R26).
A token is rotated at once on any exposure, and whenever Infisical's membership changes, as `RELEASING.md` describes.

**The trust base widens.**
A deploy token is now readable by the approved environment job and by every administrator of the Infisical instance and of the NEMAR project (the owner and NEMAR's project administrators, QI4), not only through the environment's reviewer.
The instance reports audit log storage on (`/api/status`, `auditLogStorageDisabled` false, read 2026-12-02), but it is on Infisical's Free plan, whose organization Audit Logs page is not available (QI6): identity logins, secret reads, and identity edits cannot be reviewed today, and reviewing them needs a paid plan.
The instance's retention and its administrators are the owner's to keep, outside the repository.

**The emergency stop when a deploy cannot run**, such as during an Infisical outage or with an expired token:
first set the GitHub environment's `SERVING_ENABLED` to `false`, so no later deploy turns serving back on;
then add a zone firewall rule that blocks the hosted hostname, which survives deploys and expired tokens (QI8);
or, instead of the rule, set the Worker's `SERVING_ENABLED` to `false` in Cloudflare's dashboard, which the next deploy replaces with the environment's value;
then check that a tenant request answers `503` (the variable) or is blocked (the rule).

## Consequences

- GitHub holds no hosted secret: a leak of the repository's or the organization's secrets reveals no deploy token, and a token never reaches a job that its environment's reviewer has not approved.
- A deploy depends on the Infisical instance: when it is down, nothing deploys, a kill-switch flip included, which is why the emergency stop above needs no deploy.
- The instance's administrators and NEMAR's project administrators can read both deploy tokens and both Worker secrets, and with no audit log review on the Free plan, such a read leaves no record the owner can see; rotation on a membership change is the remedy.
- `id-token: write` holds for the whole job, so any step of an approved deploy job, the actions pinned by commit hash and their post steps included, could request an OIDC token and log in; the install steps run without the means to, and every other step is this workflow's own code or a pinned action.
- A deploy token that lasts one year is exposed longer than one of 90 days; the dated reminder, rotation on exposure or membership change, and the token's reach of one Worker bound that.
- The deploy step refuses an identity whose access token lives longer than 10 minutes, so a loosened identity fails the deploy rather than going unnoticed.
- C6 creates the folders, the identities, and the environment variables, and opens the staging token's reminder; its staging deploy is the first real fetch.

## Alternatives considered

- **GitHub environment secrets** (ADR 0015 as it stood): the owner judges Infisical more secure, and keeping the Worker secrets beside the deploy tokens in one place gives them one source of record.
- **Infisical's own GitHub Action** (`Infisical/secrets-action`): a third-party action would handle the access token and write the values where later steps, post actions included, could read them; one `run` step keeps them in one shell (the advisor's item 3).
- **The instance's address in a variable** (`INFISICAL_DOMAIN`): a variable could send the job's OIDC token to another server, which could log in to the real instance with it.
- **One identity for both environments, or the other application's identity:** the staging job could read production's token, or the two applications' jobs each other's secrets.
- **One folder for all four values:** CI could then read `TENANT_ID_KEY` and `ADMIN_TOKEN`, which no deploy needs.
- **Universal Auth with a client secret in GitHub:** a long-lived credential in GitHub, the thing this move removes.
- **Tokens that expire within 90 days:** four rotations a year for each Worker; the owner chose one year with a dated reminder.

## Receipts

- The instance's interface document, `https://infisical.nemar.org/api/docs/json`, read 2026-12-02: `POST /api/v1/auth/oidc-auth/login` takes `identityId` and `jwt` and answers `accessToken`, `expiresIn`, `accessTokenMaxTTL`, and `tokenType`; `GET /api/v3/secrets/raw/{secretName}` takes `workspaceSlug`, `environment`, `secretPath`, `type`, `viewSecretValue`, `expandSecretReferences`, and `include_imports`, and answers `secret.secretKey` and `secret.secretValue`; `POST /api/v1/auth/token/revoke` takes `accessToken`; and an identity's OIDC method (`/api/v1/auth/oidc-auth/identities/{identityId}`) has `oidcDiscoveryUrl`, `boundIssuer`, `boundAudiences`, `boundClaims`, `boundSubject`, `accessTokenTTL`, `accessTokenMaxTTL`, and `accessTokenNumUsesLimit`.
  The three routes the deploy uses each answered a made-up identity or token with `404` or `403` on 2026-12-02, so they are live.
- The instance's `/api/status`, read 2026-12-02: `auditLogStorageDisabled` is `false`.
- GitHub's OpenID Connect reference: a job requests a token with `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and an `audience` parameter, both offered only with `id-token: write`, and a job that references an environment gets a subject naming it: https://docs.github.com/en/actions/reference/security/oidc
- The owner's decision of 2026-12-02 and the answers QI1 to QI8, the lead's rulings lead-inf-2 and lead-inf-3, and advisor consult 4 are in `.context/plans/production/plan.md` and the production board's log.
