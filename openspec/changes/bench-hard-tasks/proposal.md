# Hard tasks, apart from the suite

## Why

Four models passed nearly all of the fifteen tasks, three of them all: the suite no longer tells the best apart.
Adding harder tasks to it would move every ranking already made.

## What Changes

- Eight tasks tagged `hard`: four of code, four of office work.
- `run`, `report` and `compare` leave them out unless `--tasks` names them, by id or with `hard`.
- `--tasks` also narrows `report` and `compare`; `--tasks all` is every task.

## Impact

- `server/src/bench/tasks.ts`, `server/src/bench/command.ts`, `bench/tasks`, `bench/references`, `docs/local-model-bench.md`
