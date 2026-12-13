# Spec Delta

## ADDED Requirements

### Requirement: ReleaseNotesAreGrouped

A GitHub Release's notes SHALL begin with the release's changelog section, followed by where to
get the release — every file the release workflow attaches, linked at this version, the npm
package, the published images, and how to verify a file — and by the pull requests merged since
the previous release, grouped by the conventional-commit type of their title. The release's own
`chore(release)` pull request SHALL NOT be listed; no other line of GitHub's generated list SHALL
be dropped.

#### Scenario: ThePullRequestsAreGroupedByKind
- **GIVEN** GitHub's generated list of the pull requests merged since the previous release
- **WHEN** the release's notes are built
- **THEN** `feat`, `fix` and `docs` pull requests are listed under Features, Fixes and Documentation, the other conventional types under Maintenance, any other title or unrecognised line under Other, the release's own pull request nowhere, and the other sections and the comparison link as GitHub wrote them

#### Scenario: TheNotesSayWhereToGetIt
- **WHEN** the release's notes are built
- **THEN** they begin with the changelog section, then link exactly the files the release workflow attaches at this version, name the npm install command and each published image at this version, and say how to verify a download
