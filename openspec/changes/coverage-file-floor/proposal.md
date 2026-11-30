# Proposal

## Why

Each coverage scope has thresholds on its total (`server/src` 97/92/97% for lines, branches,
functions), and the totals hold. They hide files far below them: the per-file table showed files
around 50% of branches. A total over hundreds of files lets one file go half untested without
moving it.

## What Changes

- `scripts/coverage-report.mjs` fails the run when any file of any scope is below 75%
  (`FILE_FLOOR` in `scripts/coverage-config.mjs`) for lines, branches or functions, naming the
  file, the measure and its covered/total. A measure the file has nothing in is not held to it.
- `FLOOR_EXCEPTIONS` holds files that cannot reach the floor yet, each with its reason. An entry
  whose file reached the floor, or is no longer reported, fails the run until it is removed: the
  list only shrinks.
- The CI summary states the floor and lists the exceptions.
- A shared file's branches are counted from one side, the one covering most of them. The first run
  of the floor showed the merge adding the server's and the UI's branch lists rather than uniting
  them: `mentions.ts`, every line run and 25 of 26 branches on the server, read 28 of 52. Lines and
  functions merge correctly and are unchanged. Measured on CI, `shared/src` branches go from 81.7%
  to 95.4% and no shared file is below the floor; the scope's branch threshold rises from 80% to
  94%, a point under, as the others were set.
- The files below the floor are lifted by tests (#615 and this change), not excepted, except
  where a reason is given.

## Capabilities

### Modified Capabilities

- `test-coverage`: `EveryFileReachesTheFloor` and `SharedBranchesAreCountedOnce` added.

## Impact

- `scripts/coverage-config.mjs`, `scripts/coverage-report.mjs`, `scripts/coverage-summary.mjs`.
- Tests: `scripts/coverage-report.test.mjs`.
- Docs: `docs/development.md` § Coverage, `docs/quality.md`.
