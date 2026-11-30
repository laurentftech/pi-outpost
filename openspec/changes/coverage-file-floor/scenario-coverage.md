# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/coverage-file-floor/` (2 scenarios, `test-coverage`). The report is built from real V8 data of two processes over a fixture `shared/src` (`scripts/coverage-report.test.mjs`): `both.mjs`, every function run by one side or the other, and `never.mjs`, loaded by none.

| Scenario | Status | Evidence |
| --- | --- | --- |
| AFileBelowTheFloorFailsCi | covered | `scripts/coverage-report.test.mjs`, "AFileBelowTheFloorFailsCi: a file under the floor fails the run by its path and measure, though its scope passes": with scope thresholds the fixture meets and the floor at 75%, the failures are exactly `never.mjs` lines and functions with their covered/total (`0.00% (0/N)`), and `both.mjs`, fully run, is not named. "a measure with nothing to count is not held to the floor": a file with no branch passes; 2/3 branches fails as `66.67% (2/3)`. |
| AnExceptionOnlyShrinks | covered | `scripts/coverage-report.test.mjs`, "AnExceptionOnlyShrinks: an excepted file is not failed while below, and fails the run once it reaches the floor or leaves": `never.mjs` excepted leaves no failure; `both.mjs` excepted at full coverage fails with "reached 75%: remove it from FLOOR_EXCEPTIONS"; an exception for a file not in the report fails with "not in the report: remove it". |
