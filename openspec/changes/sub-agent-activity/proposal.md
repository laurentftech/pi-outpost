## Why

An extension's sub-agents do their work out of sight. The conversation shows one tool card with a count ("39 tool uses"), and a background run not even that: what each one is doing, whether it goes the right way, whether it is stuck, cannot be seen.

## What Changes

- While sub-agents work, a strip above the message box names each one, with its task, its current call, its count of calls, its context and its time.
- A click opens its conversation beside the main one, live and read-only.
- Finished ones fold into a count, and stay readable until the conversation is replaced.

## Not covered

- Sub-agents in a process of their own (background runs of `pi-subagents`), and the RPC runtime: the server does not hold their sessions.
- Steering or stopping a sub-agent: each extension has its own way, and none is common to them.

## Capabilities

### New Capabilities

- `sub-agent-activity`

## Impact

`server/src/subAgents.ts` (new), `server/src/childSessions.ts`, `server/src/workspace.ts`, `server/src/index.ts`, `shared/src/protocol.ts`, `ui/src/components/SubAgents.tsx` (new), `ui/src/App.tsx`, `ui/src/useAgent.ts`, `docs/features.md`.
