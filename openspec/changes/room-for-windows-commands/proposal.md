## Why

On Windows, two sandboxed commands running at once stopped the server from reading any file: the page no longer loaded, a third command did not start, and the server stayed so until they ended. Sub-agents made it an everyday case. MXC's SDK reads a command's stdout and stderr with blocking reads there, one thread of Node's pool each, and the pool has four.

## What Changes

- On Windows, the server starts with a pool of 24 threads, unless `UV_THREADPOOL_SIZE` names a size. What it starts does not inherit it.

## Capabilities

### Modified Capabilities

- `sandbox-runner-bash`: commands running do not keep the server from its files.

## Impact

`server/src/threadPool.mjs`, imported first by `server/src/index.ts`, and before `tsx` where the server runs from source; `docs/sandboxing.md`. Windows commits 8 MB for each thread, 160 MB more in all. No limit is put on the commands themselves: a dozen at once fill the pool again, until the SDK reads without holding a thread.
