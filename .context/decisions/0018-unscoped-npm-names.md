# Architecture Decision Record (ADR) 0018: Unscoped npm names

**Status:** accepted; supersedes [ADR 0017](0017-npm-scope.md); amends [ADR 0005](0005-distribution-and-release.md), [ADR 0008](0008-client-helpers.md), and [ADR 0010](0010-npm-trusted-publishing.md)
**Date:** 2026-11-30
**Owner:** Seyed Yahya Shirazi

## Context

This mock of the Open Researcher and Contributor ID (ORCID) service ships two npm packages: the server and the Node helper.
ADR 0017 put them under the scope of the npm account `nemar-org`, and on 2026-11-30 both tarballs of release dry run [46336345376](https://github.com/nemarOrg/orcid-mock/actions/runs/46336345376) were published by hand under that scope with `script -q /dev/null npm publish TARBALL --tag next --auth-type=web`, after the owner's npm web login, with two-factor authentication (2FA) approved with a security key.
npm accepted both, then held each new package as a staged release: its page showed a "Temporary Holding Version" `0.0.0-stage` while the registry answered Not found; the testing package went live about three minutes later, and the server package was still held when both were deleted.
The owner then chose unscoped names, as nemar-cli is published, and had both scoped packages deleted on npmjs.com (about 06:40 Coordinated Universal Time (UTC)); no tag was pushed.
npm never lets a name and version be used twice, so the scoped `1.0.0-rc.1` versions cannot return; under the unscoped names that version was never used, and `orcid-mock`, `orcid-mock-testing`, and their punctuation look-alikes answered 404.

## Decision

The packages are `orcid-mock` and `orcid-mock-testing`, unscoped, owned by the npm account `nemar-org`, as nemar-cli is, so `bun pm pack` names their tarballs `orcid-mock-VERSION.tgz` and `orcid-mock-testing-VERSION.tgz`.
The GitHub organization `nemarOrg`, the repository, the image `ghcr.io/nemarorg/orcid-mock`, the Action `nemarOrg/orcid-mock`, and the Python Package Index (PyPI) project `orcid-mock-testing` keep their names.
The package names are part of the public surface that `1.0.0` freezes.
ADR 0017 and the earlier ADRs 0005, 0008, and 0010 keep their text, and their status lines point here.

## Consequences

The Node helper on npm and the Python helper on PyPI share the name `orcid-mock-testing`, so documentation names the registry beside it.
An unscoped name says nothing about its owner.
npm refuses a later name that differs from an existing one only by punctuation ("If the names are identical without punctuation, we do not allow the package to be created", [npm's package moniker rules](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules), 2017-12-26, read 2026-11-30), so the look-alikes were checked free before the rename (Receipts), but a typo name such as `orcid-mok` stays open to anyone.
The packages' `repository` field and, from `1.0.0-rc.2` on, the provenance of trusted publishing are what tie a version to this repository.
The first hand publish of each package needs no access token created by hand, only the owner's web login and 2FA; the login's session token is revoked by `npm logout` (`RELEASING.md`, owner checklist item 4).
Each first publish waits out npm's staged release before the tag is pushed.

## Alternatives considered

- **Keep the scope of ADR 0017:** rejected by the owner on 2026-11-30 in favor of the naming that nemar-cli uses.
- **A prefixed unscoped name such as `nemar-orcid-mock`:** passed over; it names the owner, but differs from the repository, the image, the Action, and the PyPI project.
- **An npm organization `nemarorg`:** rejected in ADR 0017, because it is a second npm identity to secure.

## Receipts

- On 2026-11-30, the registry answered 404 for `orcid-mock`, `orcid-mock-testing`, `orcidmock`, `orcid_mock`, `orcid.mock`, `orcidmocktesting`, and `orcid_mock_testing`, and `curl -s https://registry.npmjs.org/-/user/nemar-org/package` listed only `nemar-cli`.
- Release dry run [46336345376](https://github.com/nemarOrg/orcid-mock/actions/runs/46336345376), whose tarballs the scoped publish used.
- The owner's decision of 2026-11-30, as recorded in the production board's decision log, chose the unscoped names.
- npm's [package moniker rules](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules) (2017-12-26, read 2026-11-30), which refuse a new name equal to an existing one without punctuation.
- npm's [unpublish policy](https://docs.npmjs.com/policies/unpublish) (read 2026-11-30): "Once `package@version` has been used, you can never use it again".
- npm's [staged publishing](https://docs.npmjs.com/staged-publishing) (read 2026-11-30) describes staging only for `npm stage publish`, which is not what was run, so the holding version above is recorded as observed.
- Pull request #115 settles this ADR; its release dry run [46369696049](https://github.com/nemarOrg/orcid-mock/actions/runs/46369696049) uploaded the artifacts `server-dist` and `node-dist`, carrying `orcid-mock-1.0.0-rc.1.tgz` and `orcid-mock-testing-1.0.0-rc.1.tgz`.
