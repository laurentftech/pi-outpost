| Scenario | Status | Evidence |
| --- | --- | --- |
| HardTasksComeOnlyWhenNamed | covered | `server/test/bench.test.ts`: the ids selected by default, by criterion, by tag, by id and by both |
| HardResultsAreRankedApart | covered | `server/test/bench.test.ts`: `report` and `compare` with and without `--tasks hard`, on a folder holding both |
| EveryHardTaskHasAReferenceAnswer | covered | `server/test/bench.test.ts`: each task graded on its own files, then with its reference |
