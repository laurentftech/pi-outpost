## Why

An extension may run its sub-agents in a process of their own: the background runs of `pi-subagents`, its default, and any extension that starts `pi`. Such a process loads pi's SDK for itself, with pi's own unconfined tools. Measured with a real model: from a sandboxed project, one read a file outside it and created two, while the status bar said the agent's shell was confined. `sandbox-child-sessions` holds only the sessions made in the server's process.

## What Changes

- A Node process an extension starts, if it loads pi's SDK, gets the tools of the project's sandbox, run by the server. Files and commands refused to the agent are refused to it.
- It loads no extension and no MCP server of the project the user has not allowed.
- Once its server has stopped, or when its pi is one whose sessions cannot be held, it has no tool, or does not start.
- Programs the user runs themselves, in a terminal or with `!`, are not concerned.

Not covered: such a sub-agent is not listed among the sub-agents at work; a pi that does not run on the user's Node (its standalone executable) is not held.

## Capabilities

### Modified Capabilities

- `sandbox-child-sessions`: holds the sessions of the processes extensions start, not only those made in the server.

## Impact

`server/src/childGuard.mjs` (new, also copied under the agent directory), `server/src/childChannel.ts` (new), `childSessions.ts`, `extensionApproval.ts`, the builds, which inline the guard; `docs/sandboxing.md`.
