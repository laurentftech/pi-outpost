# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| ThePullRequestsAreGroupedByKind | covered | `scripts/release-notes.test.mjs`: `ThePullRequestsAreGroupedByKind: each pull request under its kind, the release's own left out, nothing else dropped` — v0.68.1's published body plus one title of each kind: each heading's exact content and their order, `chore(release)` absent, every other PR listed once, an unrecognised line under Other, "New Contributors" and "Full Changelog" kept, CRLF input identical. `a release with no pull request but its own keeps the comparison link alone`. |
| TheNotesSayWhereToGetIt | covered | `scripts/release-notes.test.mjs`: `TheNotesSayWhereToGetIt: every file the workflow attaches, at this version, the npm package, both images and how to verify` — the linked files equal those derived from `release.yml`'s executables matrix and attached `.mcpb` names, each ghcr image the workflow pushes is named at the version, the attestation command, the Sigstore bundle and an anchor that exists in `docs/sea-packaging.md`. `the notes begin with the changelog section, then the downloads, then the pull requests`. |
