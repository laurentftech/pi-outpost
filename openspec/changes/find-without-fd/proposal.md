# The agent's find works without fd

## Why

pi's `find` tool runs fd, and downloads it when it is missing. On an air-gapped machine it then fails on every call:
"fd is not available and could not be downloaded". Models fall back on the shell, at the cost of turns, and one was
seen searching the user's whole home directory. `grep` has the same need of ripgrep, and nothing says so.

## What Changes

- In the sandboxed toolset, `find` searches by itself once pi has said it has no fd, under the same rules.
- `pi-outpost doctor` says whether ripgrep is found, and where to put it.

Not covered: the RPC runtime, and a configuration without `sandbox`, where the tool is pi's own.

## Impact

- `server/src/findFiles.ts`, `sandbox.ts`, `doctor.ts`; `ignore` and `minimatch`, which pi already brings, become
  dependencies of the server, bundled in the package.
