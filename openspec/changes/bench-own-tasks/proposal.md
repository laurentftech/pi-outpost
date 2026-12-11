## Why

Teams want to measure models on their own office work, next to the shipped suite. Until now
`--tasks-dir` replaced the shipped tasks, so a team had to copy them to add one of its own, and a
`report` run without that folder dropped the team's results without a word.

## What Changes

- `--tasks-dir <dir>` adds a folder of tasks to the shipped ones, and may be given more than once.
  A single executable without its `bench-tasks` folder runs the given folders alone.
- Two tasks with the same id are refused, naming both folders: results are kept by id, so one
  would stand in for the other.
- `report` and `compare` name on stderr the tasks whose results they left out because the suite
  does not hold them.
- The criteria stay fixed (C1–C6).

## Impact

- `server/src/bench/tasks.ts` (`loadTasks` takes several folders), `server/src/bench/command.ts`.
- `docs/local-model-bench.md`.
