# Inventories that overlap share their git questions

## Why

On a Windows machine where git is slow, a start logged two resource inventories of 49.7 s and 45.1 s: one for the start and one for the extensions' late binding, running the same git commands side by side. The log did not name the slow command, and printed `extensions bound after …` and the skills twice, as if the start itself had happened twice.

## What Changes

- A git question an inventory asks while the same one is pending joins it. Finished answers are never kept.
- A slow inventory's log line names the git command it waited longest for, and where.
- A late extension start is logged once, and the skills again only when they changed.

## Impact

- `server`: `resourceRepositories.ts`, `index.ts`. The checks made before updating or removing a repository still ask git afresh.
- `docs/how-to.md`.
