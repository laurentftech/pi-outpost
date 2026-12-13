## Why

The sandbox's tools are given to the session pi-outpost creates. An extension may create sessions of its own in the server — that is how sub-agents work (`@tintinweb/pi-subagents`, and the foreground children of `pi-subagents`) — and those got pi's own `bash`, `read` and `write`, unconfined. Reproduced on v0.77.0: the parent's `bash` was refused outside the project, its sub-agent's read a file there and wrote one, under a status bar saying "shell confined".

The same child loads extensions itself, so one the project brings and the user had not allowed, withheld from the parent, ran through it. Reproduced too.

## What Changes

- A session an extension creates in the server has, under the built-in names, the project's own sandboxed tools; a name the sandbox withholds is absent, whoever supplies it.
- A child started in another directory than the project's keeps the tools, which refuse and say why. One that belongs to no known project gets no built-in tool.
- Its extensions are held to the user's approvals at each load, and the project's MCP servers are left out of it while one of them is not allowed.
- Without a sandbox, a child keeps pi's tools; the approvals apply either way.

## Not covered

A child in a process of its own: background runs of `pi-subagents`, or any extension that starts `pi`. Said in `docs/sandboxing.md`; to be handled separately.

## Capabilities

### New Capabilities

- `sandbox-child-sessions`

## Impact

`server/src/childSessions.ts` (new), `server/src/extensionApproval.ts`, `server/src/index.ts`, `docs/sandboxing.md`. It wraps two methods of the SDK (`AgentSession`, `DefaultResourceLoader`); a version without them refuses to start the session.
