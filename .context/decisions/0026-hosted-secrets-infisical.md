# Architecture Decision Record (ADR) 0026: Hosted secrets in Infisical, and one-year deploy tokens

**Status:** accepted; amends [ADR 0015](0015-hosted-policy.md); amended by [ADR 0027](0027-hosted-deploys-without-approval.md), under which neither hosted environment needs a reviewer's approval, so `main`'s pull-request rule and GitHub's deployment policies, not an approval, guard what a deploy job runs
**Date:** 2026-12-02
**Owner:** Seyed Yahya Shirazi

## Context

The hosted mode (path 4) of this mock of the Open Researcher and Contributor ID (ORCID) service deploys two Cloudflare Workers from `.github/workflows/deploy-hosted.yml`, each with its own account-owned Cloudflare token limited to that one Worker ([ADR 0015](0015-hosted-policy.md)).
ADR 0015 kept each token and the account id as secrets of the Worker's GitHub environment, `hosted-staging` or `hosted-production`, behind a required reviewer, with tokens that expire within 90 days.
On 2026-12-02 the owner decided two amendments (the production board's log, Decisions):
the deploy tokens expire one year after their creation,
and the hosted secrets move out of GitHub to the owner's Infisical, which the owner judges more secure.
No GitHub secret had been set yet (step C6 was on hold before its secrets), so nothing migrates.
The owner's answers of the same day settle the setting:
a self-hosted Infisical instance that answers from the internet (QI1, QI1c);
the existing Neuroelectromagnetic Data Archive and Tools Resource (NEMAR) project, with its default environments `dev` and `prod`, for the Worker secrets, and a project of their own for the deploy values (QI2, QI2b, QI11), which QI11 first made one project per hosted environment and the owner's decision of 2026-12-02 after it made one project, `orcid-mock-hosted`, for both;
a new machine identity, not the OpenID Connect (OIDC) identity another application already has (QI3, QI3b), which QI3 first made one per hosted environment and the owner's later decision of 2026-12-02 made one, `orcid-mock`, for both;
the owner and NEMAR's project administrators as the readers of the Worker secrets (QI4);
and, as the emergency stop, a zone firewall rule (QI8).
The deploy values have a project of their own because the instance runs Infisical's Free plan, which offers only the built-in project roles Admin, Member, Viewer, and No Access, and refused a custom role that would read one folder alone (the owner's finding of 2026-12-02; custom roles need Infisical Enterprise), so the boundary between what a deploy reads and everything else is project membership.
Whatever reads the secrets must keep what the environments give today: nothing is released until the environment's reviewer approves, and the workflow's gate, a job with no environment and no secret, still checks each environment before any deploy.

## Decision

**What lives in Infisical.**
One Infisical project, `orcid-mock-hosted`, is dedicated to the hosted deploys; the production Worker has the same name, so this record calls it the Infisical project `orcid-mock-hosted` or the deploy project.
Its environment `dev` holds staging's folder `/orcid-mock-hosted/deploy`, with `CLOUDFLARE_API_TOKEN`, that Worker's own `Editor` token, and `CLOUDFLARE_ACCOUNT_ID`, which a deploy reads; its environment `prod` holds production's, in the same folder.
The deploy project holds nothing else in any environment: no other secret, folder, import, or reference.
Both GitHub environments' `INFISICAL_PROJECT_SLUG` hold its slug; the repository names the project but not its slug.
The NEMAR project holds, in its environments `dev` (for `hosted-staging`) and `prod` (for `hosted-production`), the folder `/orcid-mock-hosted/worker` with `TENANT_ID_KEY` and `ADMIN_TOKEN`, for which Infisical is now the source of record, and which the owner pushes to the Worker by hand with `wrangler secret put` (steps C6 and C9).
No identity of this repository's continuous integration (CI) is a member of the NEMAR project, so none can read the Worker secrets.
At run time `TENANT_ID_KEY` and `ADMIN_TOKEN` are still each Worker's secrets, so what ADRs 0013, 0014, and 0015 say of them stays true.

**How a deploy reads them, with no third-party action.**
Each environment job has `permissions: id-token: write` besides `contents: read`; the gate and the dry run keep `contents: read` alone.
The job's last step does everything in its own shell:
it requests the job's GitHub Actions OIDC token for the audience `orcid-mock-hosted-deploy`, written in the workflow, which is neither the repository's default audience nor a Worker's name;
logs in at the instance's `POST /api/v1/auth/oidc-auth/login` with the identity id that the environment names;
checks that the access token lives at most 10 minutes;
reads exactly `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from `/orcid-mock-hosted/deploy` of its environment (`dev` or `prod`) in the deploy project through `GET /api/v3/secrets/raw/{secretName}`, with imports and references off;
masks each value with `::add-mask::` before anything else is printed;
runs Wrangler with the two in its environment;
and revokes the access token through `POST /api/v1/auth/token/revoke` whatever the deploy's result, failing the step when it cannot, with a message that says whether the deploy itself succeeded.
Every credential reaches `curl` on standard input, never on a command line, and none goes to `GITHUB_ENV`, `GITHUB_OUTPUT`, or a file, so no later step or post action can see one.
The two install steps run without the variables that let a step request an OIDC token, as defense in depth and not as a boundary: the earlier steps (checkout, Bun's and Node's setup, and their post steps) receive those variables, a process an install leaves running can outlive its step, and unsetting a variable in the deploy step's shell does not change the environment that `/proc` shows to Wrangler and its children, which run as the same user.
The real limits are the identity's bound claims, its membership, as a Viewer, of the deploy project alone, which holds the two hosted environments' deploy values and nothing else, and the environment's reviewer approval.
A token minted by any such step reaches both environments' deploy values: one minted in a production job also reaches staging's deploy token, and one minted in a staging job production's (the cross-read, below).

**The instance's address is a constant** of the deploy step, `https://infisical.nemar.org`, as is the audience; no variable names either, so no setting can send the job's OIDC token elsewhere.
The environment variables `INFISICAL_IDENTITY_ID` and `INFISICAL_PROJECT_SLUG` name the identity and the deploy project, and the deploy step refuses a value of the wrong shape.

**One dedicated machine identity**, `orcid-mock`, serves both hosted environments, with only the OIDC authentication method, and `INFISICAL_IDENTITY_ID` holds its id in both GitHub environments:
the issuer and discovery address `https://token.actions.githubusercontent.com`;
the audience `orcid-mock-hosted-deploy`;
the subject that GitHub's immutable-subject format gives this repository's job in a hosted environment, the prefix that `gh api repos/nemarOrg/orcid-mock/actions/oidc/customization/sub` reports, copied, never typed, followed by `:environment:hosted-*`, a glob over the environment name only, never over the ids;
the bound claims `repository_id`, `environment` exactly `hosted-staging` or `hosted-production`, with no glob, so this claim, not the subject, refuses any other `hosted-` environment, `job_workflow_ref` (`nemarOrg/orcid-mock/.github/workflows/deploy-hosted.yml@` and any ref), `event_name` (`workflow_dispatch` or `push`), `ref` (`refs/heads/main`, the Epic C branch `refs/heads/feature/issue-137-epic-hosted`, or `refs/tags/v*`), and `runner_environment` (`github-hosted`);
an access token lifetime and maximum lifetime of 600 seconds, which the deploy step checks;
a limit of 2 uses, the two reads, because the instance's revoke route is unauthenticated (its interface document gives it no security) and so uses none, and a third use would be a spare read for a stolen access token;
and membership, with the built-in Viewer role, of the Infisical project `orcid-mock-hosted` only, and of no other project, the NEMAR project included, with the organization role No Access, as the instance's existing application identity has (QI7).
Viewer reads every environment and folder of its project, which is why the deploy project holds nothing but the two environments' deploy values, and why the identity reads both environments' deploy tokens wherever it logs in.
GitHub names an environment in a token's subject only for a job that declares that environment, and runs such a job only after the environment's reviewer approves, so the identity reproduces the reviewer gate: no job before approval, and no other job, workflow, or repository, can log in.
Reusing the other application's identity would either break its binding or let either application's jobs read the other's secrets.

**The widening, accepted.**
The identity's claims are the union of both environments', so they admit pairs that two identities refused, such as `hosted-production` on a branch or `hosted-staging` on a tag.
Which ref reaches which environment is now decided by GitHub's deployment policies and required reviewers alone, which the workflow's gate checks as defense in depth.
Loosening either environment's deployment policies would let its jobs log in with no change in Infisical.
The owner accepted this on 2026-12-02, in place of an identity per environment (Alternatives considered).

**The cross-read, accepted.**
The one identity reads both environments' deploy values, so an approved staging deploy job can read production's deploy token.
Such a job, running from `main` or the Epic C branch rather than a release tag, or any step of it, its pinned actions and the Worker's dependencies included, could therefore read that token and deploy production.
Production's token is then guarded by either environment's reviewer approval, not by the release-tags ruleset alone.
The owner accepted this residual on 2026-12-02 (risk R27), in place of a deploy project per environment (Alternatives considered).
Both tokens are rotated whenever the identity's binding changes, and removing the Epic C branch from its `ref` claim once Epic C merges is such a change.

**What stays in GitHub.**
Both environments, their required reviewers, their branch and tag policies, administrators' bypass off, and their variables: `HOSTED_HOSTNAME`, `HOSTED_ALLOWED_OWNER_IDS`, `CREATION_ENABLED`, `SERVING_ENABLED`, `INFISICAL_IDENTITY_ID`, and `INFISICAL_PROJECT_SLUG`.
No environment, repository, or organization secret.
The gate checks what it checked before, and also refuses every run while a repository or organization variable named `INFISICAL_IDENTITY_ID` or `INFISICAL_PROJECT_SLUG` exists, because a deploy job would read it where its environment has none; its self-check runs each of the five refused names on fixed values first.

**Tokens last one year.**
Each Worker's deploy token expires one year after its creation, in place of ADR 0015's 90 days.
A dated GitHub issue, opened by C6 for staging's token and by C9 for production's, reminds the owner 30 days before each expiry (risk R26).
A token is rotated at once on any exposure, and a suspected compromise of either hosted deploy job rotates both tokens; both tokens are rotated whenever the identity's binding changes, and whenever the administrators of the instance, of its organization, or of the deploy project change, as `RELEASING.md` describes.
At each rotation the owner reads the Cloudflare account's audit log since the last rotation for deployments of `orcid-mock-hosted` and `orcid-mock-hosted-staging` and for changes to their tokens that no approved deploy explains; that is the review that remains, because Infisical's cannot be read (below).

**The trust base widens.**
Not only through the environment's reviewer: a deploy token is now readable by the approved deploy job of either hosted environment (the cross-read, above), by the deploy project's human members (the owner alone), who read both deploy tokens, and by every administrator of the Infisical organization and of the instance, who can join any project.
The Worker secrets are, as before, also readable by the NEMAR project's members (the owner among them, QI4).
Both are also readable by an organization-Admin machine identity, which the owner keeps by decision (QI9) as the operator credential of NEMAR's Infisical scripts, in a file of mode 0600 on an operations host, used by no running service: it can read the deploy project and the NEMAR project, so both deploy tokens and both Worker secrets; the Free plan cannot pin it to an address; and its use leaves no record.
The deploy tokens are rotated if that identity's credential may have leaked or changes hands.
The owner kept the one-year lifetime with that identity unnarrowed (QI10).
The instance reports audit log storage on (`/api/status`, `auditLogStorageDisabled` false, read 2026-12-02), but it is on Infisical's Free plan, whose organization Audit Logs page is not available (QI6): identity logins, secret reads, and identity edits cannot be reviewed today, and reviewing them needs a paid plan.
The review that remains is the Cloudflare account's audit log at each rotation, for the hosted Workers' deployments and token changes.
The instance's retention and its administrators are the owner's to keep, outside the repository.

**The emergency stop when a deploy cannot run**, such as during an Infisical outage or with an expired token:
first set the GitHub environment's `SERVING_ENABLED` to `false`, so no later deploy turns serving back on;
then add a zone firewall rule that blocks the hosted hostname, which survives deploys and expired tokens (QI8);
or, instead of the rule, set the Worker's `SERVING_ENABLED` to `false` in Cloudflare's dashboard, which the next deploy replaces with the environment's value;
then check that a tenant request answers Cloudflare's `403` under the rule, or `503` under the dashboard variable.

## Consequences

- GitHub holds no hosted secret: a leak of the repository's or the organization's secrets reveals no deploy token, and, within GitHub, no deploy token reaches a job that no hosted environment's reviewer has approved.
  Any approved hosted deploy job can read both tokens, so the stronger promise, that a token reaches only jobs at least as guarded as its own environment's, now holds of staging's token only: production's deploy token also reaches an approved staging job, which needs no release tag.
- The one identity reads both environments' deploy values, so an approved staging deploy job, or any step of it, its pinned actions and the Worker's dependencies included, could read production's deploy token and deploy production; production's token is guarded by either environment's reviewer approval, not by the release-tags ruleset alone.
  The owner accepted this residual on 2026-12-02 (risk R27); both tokens are rotated whenever the identity's binding changes.
- The identity's claims are the union of both environments', so GitHub's deployment policies and required reviewers alone pair a ref with an environment; loosening either environment's policies would let its jobs log in with no change in Infisical, which the owner accepted on 2026-12-02.
- A deploy depends on the Infisical instance: when it is down, nothing deploys, a kill-switch flip included, which is why the emergency stop above needs no deploy.
- The administrators of the instance and of its organization, and the organization-Admin machine identity of QI9, can read both deploy tokens and both Worker secrets, and the NEMAR project's members (the owner among them, QI4) can read the Worker secrets; with no audit log review on the Free plan, such a read leaves no record the owner can see; rotation when those administrators or the deploy project's administrators change, or when that identity's credential may have leaked or changes hands, is the remedy, and the Cloudflare account's audit log at each rotation is the review that remains.
- `id-token: write` holds for the whole job, so any step of an approved deploy job, the actions pinned by commit hash and their post steps included, could request an OIDC token and log in; the install steps unset the request variables only as defense in depth, and the limit is the identity's bound claims, its membership, as a Viewer, of the deploy project alone, and the reviewer's approval, so such a token minted in a production job also reaches staging's deploy token, and one minted in a staging job production's.
- A deploy token that lasts one year is exposed longer than one of 90 days; the dated reminder, rotation on exposure, on a change of those administrators, or on a change of the identity's binding, and the token's reach of one Worker bound that.
- The deploy step refuses an identity whose access token lives longer than 10 minutes, so a loosened identity fails the deploy rather than going unnoticed.
- The separation from the Worker secrets holds only while the deploy project holds nothing but the two environments' deploy values and the identity joins no other project: a secret added to the deploy project becomes readable by both environments' approved deploy jobs, so a change to either is a change to this ADR.
- C6 creates one deploy project, the Infisical project `orcid-mock-hosted` with `/orcid-mock-hosted/deploy` in its environments `dev` and `prod`, the Worker folder, one identity, `orcid-mock`, and its membership, and the environment variables, and opens the staging token's reminder; its staging deploy is the first real fetch.

## Alternatives considered

- **GitHub environment secrets** (ADR 0015 as it stood): the owner judges Infisical more secure, and keeping the Worker secrets in the same Infisical instance as the deploy tokens gives them one source of record.
- **Infisical's own GitHub Action** (`Infisical/secrets-action`): a third-party action would handle the access token and write the values where later steps, post actions included, could read them; one `run` step keeps them in one shell (the advisor's item 3).
- **The instance's address in a variable** (`INFISICAL_DOMAIN`): a variable could send the job's OIDC token to another server, which could log in to the real instance with it.
- **Two identities, one per hosted environment** (C15's design): each binding exact, pairing each environment with its own refs and events in Infisical as well as in GitHub; the owner chose one identity on 2026-12-02 and accepted the union of claims.
- **The other application's identity:** reusing it would either break its binding or let the two applications' jobs read each other's secrets.
- **Two deploy projects, one per hosted environment** (C16's layout): with an identity per environment, each would read only its own token; the owner chose one project on 2026-12-02 and accepted the cross-read.
- **One project, or one folder, for all four values:** CI could then read `TENANT_ID_KEY` and `ADMIN_TOKEN`, which no deploy needs.
- **A custom role in the NEMAR project that reads only the deploy folder:** custom roles need Infisical Enterprise, and the instance's Free plan refused one on 2026-12-02.
- **Viewer of the NEMAR project:** the identity would read the Worker secrets and NEMAR's own secrets.
- **Universal Auth with a client secret in GitHub:** a long-lived credential in GitHub, the thing this move removes.
- **Tokens that expire within 90 days:** four rotations a year for each Worker; the owner chose one year with a dated reminder.

## Receipts

- The instance's interface document, `https://infisical.nemar.org/api/docs/json`, read 2026-12-02: `POST /api/v1/auth/oidc-auth/login` takes `identityId` and `jwt` and answers `accessToken`, `expiresIn`, `accessTokenMaxTTL`, and `tokenType`; `GET /api/v3/secrets/raw/{secretName}` takes `workspaceSlug`, `environment`, `secretPath`, `type`, `viewSecretValue`, `expandSecretReferences`, and `include_imports`, and answers `secret.secretKey` and `secret.secretValue`; `POST /api/v1/auth/token/revoke` takes `accessToken` in its body and lists no security, so it needs no authorization; and an identity's OIDC method (`/api/v1/auth/oidc-auth/identities/{identityId}`) has `oidcDiscoveryUrl`, `boundIssuer`, `boundAudiences`, `boundClaims`, `boundSubject`, `accessTokenTTL`, `accessTokenMaxTTL`, and `accessTokenNumUsesLimit`.
  The three routes the deploy uses each answered a made-up identity or token with `404` or `403` on 2026-12-02, so they are live.
- The instance's `/api/status`, read 2026-12-02: `auditLogStorageDisabled` is `false`.
- GitHub's OpenID Connect reference: a job requests a token with `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and an `audience` parameter, both offered only with `id-token: write`, and a job that references an environment gets a subject naming it: https://docs.github.com/en/actions/reference/security/oidc
- The owner's decision of 2026-12-02 and the answers QI1 to QI11, the lead's rulings lead-inf-2 to lead-inf-9, and advisor consult 4 are in `.context/plans/production/plan.md` and the production board's log.
