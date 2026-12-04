# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/project-mcp-keeps-global/` (1 scenario). With the change reverted, both tests below fail.

| Scenario | Status | Evidence |
| --- | --- | --- |
| AProjectServerNotAllowedLeavesTheUsersOwn | covered | `server/test/extensionApproval.test.ts`, "AProjectServerNotAllowedLeavesTheUsersOwn: …": the configuration given to pi holds the global `tools` (its command, not the project's) while the project's is undecided and once it is refused, holds no server only the project defines, still asks about both of the project's, and holds the project's `tools` once allowed. `server/test/mcpApprovalWire.test.mjs`, "a project server that replaces the user's global one, not allowed, leaves the user's own running": a real server; the project's server is asked about, the global server's process starts, and the project's process has not started five seconds later. |
