# Architecture Decision Record (ADR) 0010: npm trusted publishing through the npm command line

**Status:** accepted; amends [ADR 0005](0005-distribution-and-release.md); amended by [ADR 0017](0017-npm-scope.md), which publishes both packages under the `@nemar-org` scope; amended by [ADR 0018](0018-unscoped-npm-names.md), which publishes both packages unscoped; amended by [ADR 0021](0021-npm-hand-publish.md), which lets the owner run the npm command line by hand, through the web login, for a first publish, a deprecation, or a printed dist-tag move; amended by [ADR 0022](0022-release-without-approval.md), which removes the release environment's required reviewer
**Date:** 2026-11-28
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service publishes two npm packages, `@nemarorg/orcid-mock` and `@nemarorg/orcid-mock-testing`.
ADR 0005 published them with `bun publish` and a granular token that bypasses two-factor authentication (2FA), stored in the `release` environment, without provenance, and recorded that this path has a deadline.
npm targets around January 2027 to remove direct publishing with such tokens, which leaves trusted publishing through OpenID Connect (OIDC) and staged publishing with a human approval.
`bun publish` has neither OIDC nor provenance, so every automated route needs the npm command line, which the project's Bun-only rule excludes.
The release also moves the `next` dist-tag, and managing dist-tags under OIDC needs npm 11.21.0 or later, which no stable Node release bundles yet (only Node 27 alphas, with npm 12.2.x).

## Decision

**The npm command line runs in one place: the Release workflow's `npm` job, for `npm publish` and `npm dist-tag` through trusted publishing.**
The job holds no npm token: its OIDC identity, in the `release` environment, is the credential, and npm attaches provenance itself.
It publishes only tarballs that Bun packed (`bun pm pack`) in the `server-dist` and `node-dist` jobs, which hold no credentials, so npm builds nothing and runs no package script.
Each package's trusted publisher, on npmjs.com, names the repository `nemarOrg/orcid-mock`, the workflow `release.yml`, and the environment `release`, and allows direct publishing and "Allow npm dist-tag".
The `preflight` job, whose only duty was checking the token, is removed.

**The dist-tags only move forward, and every run decides them again from the registry.**
Before each publish, the job reads the package's packument without credentials, and `scripts/npm-tags.ts`, which imports only Bun and `node:` built-ins, decides whether to publish, the tag the publish names, and whether `next` moves.
Every publish names a tag, since npm refuses to apply `latest` to a version below its highest: a stable version above every other stable version that is not deprecated, and at or above `latest`, takes `latest`, and any other stable version `maint-MAJOR.MINOR`; a prerelease at or above `next` and `latest`, and above the highest stable version, takes `next`, and any other prerelease `pre-MAJOR.MINOR`.
A stable version that takes `latest` also moves `next` to itself, unless the public `next` is already above it (if `next` is already on it, setting it again changes nothing); a prerelease that takes `next` sets it again after its publish, which proves the dist-tag permission at the first trusted publish.
`next` moves only for a version published by trusted publishing, by this run or earlier with a provenance attestation, so a re-run after a failed move tries it again, and a version created by hand gets a notice instead, unless `next` is already on it.
A `maint-` or `pre-` tag moves backwards only when a lower patch of a minor is released after a higher one, with a warning, because by then the image is public and failing would help nobody.

**npm itself is installed at an exact version in that job.**
The job sets up the Node 24 release that `ci.yml` pins, downloads npm 11.21.3's tarball, refuses it unless its sha512 equals the pinned `NPM_INTEGRITY` (the registry's `dist.integrity`), installs that file with `npm install --global --ignore-scripts --no-audit --no-fund`, and fails unless `npm --version` prints exactly that version, because no stable Node release bundles npm 11.21.0 or later yet.
The version and its integrity are pinned like an action's commit hash and bumped together by hand, never a range or `latest`.

**A package is created by hand only if npm cannot take a trusted publisher before it exists.**
In that case the owner publishes the first version of each package once, from the tarballs a dry run of the release-cut commit uploaded, with `bun publish` and interactive 2FA; that version's Release run skips npm because both versions exist, and the trusted publishers are added on the day of the next tag.

Everything else (install, build, test, pack, and the hand publish) stays Bun.

## Consequences

- No npm secret exists to leak, rotate, or let expire, and the January 2027 removal no longer touches the release; each published version carries a provenance attestation tied to the workflow run.
- After the first publish through the trusted publishers, each package can be set to "Require two-factor authentication and disallow tokens", so a stray token cannot publish it.
- A real release asks the `release` environment's reviewer once, before `npm`, instead of twice.
- More pins are bumped by hand (`RELEASING.md`, "Pins"): `NPM_VERSION` with `NPM_INTEGRITY`, and the `npm` job's Node, which moves with `ci.yml`'s.
  When a Node release that the workflows pin bundles npm 11.21.0 or later, the install step can go.
- The install is a registry download inside the job that holds the OIDC identity; the tarball must match its pinned sha512, it bundles its dependencies and declares no install script, and it is installed with `--ignore-scripts`, so zizmor's `adhoc-packages` finding is accepted inline.
- npm publishes without running the package's scripts (`--ignore-scripts`), and the dist-tag rules live in a tested script rather than in shell, so the cases that cannot be rehearsed against the real registry (a backport, an older prerelease, a re-run after a failed move) are covered by `tests/npm-tags.test.ts`.
- npm does not check a trusted publisher when it is saved, and a new configuration expires unless its first publish succeeds within two days, so the owner adds them on the day of the tag; a typo surfaces in the `npm` job, after the image is public, and a re-run of the failed jobs converges.
- A dry run uses no environment and asks for no OIDC token (the two token-request variables are unset for `npm publish --dry-run`), so it checks the tarballs but not the trusted publishers, and prints the `next` move instead of making it.
- Any other use of the npm command line needs its own ADR.

## Alternatives considered

- **Stage-only tokens with `npm stage publish`:** still the npm command line, plus a 90-day secret to rotate and the owner's 2FA approval on every release.
- **A bypass token in the workflow, as ADR 0005 had it:** npm removes direct publishing with it around January 2027, and it gives no provenance.
- **Waiting for `bun publish` to gain OIDC:** no date is announced, and automated publishing would stop at the deadline.
- **Publishing every release from a laptop:** a human step with 2FA on every release, and no provenance tying a version to the workflow that tested it.
- **The npm that Node bundles, with the owner moving `next` by hand after each stable release:** no install step, and 11.19.x is enough to publish, but it adds a hand step to every stable release and leaves `next` behind `latest` whenever that step is forgotten.
- **Waiting for a Node 24 release that bundles npm 11.21.0 or later:** no date, and the first release candidate is due before then.

## Receipts

- npm's trusted publishing documentation, read 2026-11-28 (npm 11.5.1 and Node 22.14.0 or later; dist-tags under OIDC need npm 11.21.0 or 12.2.0 or later and "Allow npm dist-tag"; the command line detects OIDC before any token; automatic provenance from a public repository; the first publish within two days; `repository.url` must match exactly; the environment name is an optional field): https://docs.npmjs.com/trusted-publishers
- GitHub changelog, 2026-07-08, fetched 2026-11-28 ("We expect this change to take effect around January 2027"): https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/
- GitHub changelog, 2026-09-18, fetched 2026-11-28 ("npm is targeting January 2027 to remove direct publishing through bypass-2FA tokens"): https://github.blog/changelog/2026-09-18-stage-only-npm-tokens-for-safer-automation
- `bun publish` and OIDC or provenance, both open on 2026-11-28: https://github.com/oven-sh/bun/issues/22423 and https://github.com/oven-sh/bun/issues/15601
- Node releases and the npm each bundles, read 2026-11-28 at https://nodejs.org/dist/index.json: 24.22.3 (2026-11-10) bundles npm 11.19.1, 24.21.0 bundles 11.19.0, 26.13.1 bundles 11.20.0, and only Node 27 alphas bundle 12.2.x.
- npm 11.21.3, read 2026-11-28 at https://registry.npmjs.org/npm: published 2026-11-18, `engines.node` `^20.17.0 || >=22.9.0`, no install script, all 65 dependencies bundled, and `dist.integrity` `sha512-5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg==`, which the downloaded tarball matched on 2026-11-29.
- Precedent in the same organization: nemarOrg/nemar-cli's `.github/workflows/npm-publish.yml` publishes `nemar-cli` with `npm publish` through trusted publishing, with `id-token: write` in an `npm` environment, and its latest version carries a provenance attestation (checked 2026-11-28); it installs `npm@latest` and uses actions by tag, where this repository pins npm's exact version and every action by commit hash.
- The owner's answers of 2026-11-28, as recorded in the production board's decision log: Q2 ("I make OIDC for it", on which the hand-publish fallback rests), Q3 (yes to the npm command line in the `npm` job), and Q11 (the exception also covers installing exactly npm 11.21.3 in that job).
- npm 11.21.3's own rules, read in its `lib/commands/publish.js` on 2026-11-29: a prerelease needs `--tag`, an implicit `latest` is refused when the highest stable version that is not deprecated is at or above the new one, and a tag that parses as a semver range is refused (also in `lib/commands/dist-tag.js`).
- `.github/workflows/release.yml` (the `server-dist`, `node-dist`, and `npm` jobs), `scripts/npm-tags.ts` with `tests/npm-tags.test.ts`, and `RELEASING.md` implement this decision.
