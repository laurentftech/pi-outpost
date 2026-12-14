## Why

On Windows, a background sub-agent of `pi-subagents` that had finished its work was shown as stopped, and its last reply was missing from its conversation: its process ends the moment the work is done, and what it was still writing to the server's pipe is lost with it.

Sub-agents of the three known extensions also have no shell there: their lists of tools name `bash`, and the project's shell is PowerShell. That is for the extensions to change; the way around it is written down.

## What Changes

- In a process of its own, a sub-agent's run is over for whoever started it once the server has been told of its end, or two seconds have passed.
- `docs/sandboxing.md` says how to give a sub-agent the project's PowerShell.

## Capabilities

### Modified Capabilities

- `sub-agent-activity`: the last word of a sub-agent in a process of its own is kept.

## Impact

`server/src/childGuard.mjs`; `docs/sandboxing.md`.
