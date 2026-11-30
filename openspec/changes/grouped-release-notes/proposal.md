# Proposal

## Why

A GitHub Release's notes were the release's changelog section followed by GitHub's generated
"What's Changed": one flat list of every merged PR, the release's own `chore(release)` PR
included, with fixes, features, dependency bumps and CI changes mixed. Nothing in the notes said
which file to download for which platform, how to install from npm or Docker, or how to verify a
download — that lived in `docs/sea-packaging.md` and `docs/docker.md` only. GitHub's own
categories (`.github/release.yml`) read labels, and this repository's PRs carry none; their titles
do follow conventional commits.

## What Changes

- `scripts/release-notes.mjs` builds the notes: the changelog section first (unchanged), then a
  *Downloads* section — each attached file linked at this version, the npm install command, both
  ghcr images, `chmod +x`, and `gh attestation verify` with the attached Sigstore bundle — then the
  merged PRs from GitHub's generated list, grouped by the type in their title: Features, Fixes,
  Documentation, Maintenance (the other conventional types), Other. The release's own PR is left
  out; a line not recognised is kept under Other; "New Contributors" and "Full Changelog" stay.
- `.github/workflows/release.yml` (*attach*): the generated list comes from
  `POST /repos/{owner}/{repo}/releases/generate-notes` (the same range `--generate-notes` used),
  and the release is created with the built notes only.
- `docs/development.md` § Releasing: the notes described; how to rebuild a published release's.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `update-changelog`: `ReleaseNotesAreGrouped` added.

## Impact

- `scripts/release-notes.mjs`, `scripts/release-notes.test.mjs` (new);
  `.github/workflows/release.yml`; `docs/development.md`.
- v0.69.0, already published with the flat list, is rebuilt by hand with the documented command.
