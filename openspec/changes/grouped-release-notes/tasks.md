# Tasks

## 1. Notes

- [x] 1.1 `scripts/release-notes.mjs`: changelog section, downloads, PRs grouped by title type.
- [x] 1.2 `.github/workflows/release.yml` (*attach*): generated list from the API, release created with the built notes.

## 2. Tests

- [x] 2.1 `scripts/release-notes.test.mjs`: grouping (from v0.68.1's published body), downloads against the workflow's own matrix, bundles and images, order of the notes.
- [x] 2.2 `server/test/release-workflow.test.mjs`: the attach job asks for GitHub's list, builds the notes from it, then creates the release with them, without `--generate-notes`.

## 3. Documentation

- [x] 3.1 `docs/development.md` § Releasing: what the notes hold; rebuilding a published release's notes.

## 4. After merge

- [x] 4.1 The notes of v0.69.0 replaced, by hand on GitHub, with the text this script builds.
