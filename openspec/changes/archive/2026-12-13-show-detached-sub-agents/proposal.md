## Why

A sub-agent that an extension runs in a process of its own, as `pi-subagents` does by default, was not among the sub-agents at work. What was shown instead was a block of raw JSON: the state that extension publishes for programs to read.

## What Changes

- Such a sub-agent is listed above the message box and its conversation read live, like those that run in the server.
- A widget written for programs is no longer shown.
- A sub-agent that names no parent goes to the project's main conversation. It went to the one opened last.

## Capabilities

### Modified Capabilities

- `sub-agent-activity`: follows the sub-agents of other processes; leaves out widgets written for programs.

## Impact

`server/src/childGuard.mjs` and `childChannel.ts` (what those sessions do is told over the channel their tools already use), `remoteChild.ts` (new), `childSessions.ts`, `index.ts`, `ExtensionWidgets.tsx`, `docs/features.md`.
