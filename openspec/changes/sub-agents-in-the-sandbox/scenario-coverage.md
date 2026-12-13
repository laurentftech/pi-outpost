# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/sub-agents-in-the-sandbox/` (8 scenarios).

All tests but the wire one create real SDK sessions as an extension does and run their tools. Each guard was removed in turn, and the tests it should hold failed.

| Scenario | Status | Evidence |
| --- | --- | --- |
| ASubAgentIsConfinedLikeItsParent | covered | `server/test/childSessions.test.ts`, "it reads and writes the project, and nothing outside" (the file outside is not read, and none is created) and "created with a model runtime of its own, it is known by its directory"; `server/test/childSessionsWire.test.mjs`, the same through a real server. The shell: `scripts/probes/subagent-sandbox/probe.mts`, with the real extensions under Seatbelt. |
| ASubAgentGetsNoToolTheSandboxWithholds | covered | `server/test/childSessions.test.ts`, "no shell, and no writing in a read-only project" and "not even one handed to it, or registered by an extension". |
| ASubAgentOfNoKnownProjectGetsNoBuiltIn | covered | `server/test/childSessions.test.ts`: the child has no tool. |
| ASubAgentKeepsItsOwnToolChoice | covered | `server/test/childSessions.test.ts`: the exact tools, listed and by default. |
| WithoutASandboxASubAgentKeepsPisTools | covered | `server/test/childSessions.test.ts`: pi's `read` reads outside the project, and its `bash` is there. |
| ASubAgentInAnotherDirectoryIsRefused | covered | `server/test/childSessions.test.ts`: the message, and no file in either directory. |
| ASubAgentLoadsNoExtensionTheUserDidNotAllow | covered | `server/test/childSessions.test.ts`, "found in the project or handed by its path" and "once allowed it loads, and changed, no longer does": the extension leaves a trace when it runs; `server/test/childSessionsWire.test.mjs`, through a real server. |
| ASubAgentStartsNoMcpServerTheUserDidNotAllow | covered | `server/test/childSessions.test.ts`: the server's process leaves a trace; an allowed one, started after, is the clock. |
