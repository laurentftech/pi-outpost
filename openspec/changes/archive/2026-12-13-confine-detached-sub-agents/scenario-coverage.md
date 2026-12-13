# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/confine-detached-sub-agents/` (9 scenarios). The tests start real processes, which load pi's SDK for themselves, and look at what they could read and write.

| Scenario | Status | Evidence |
| --- | --- | --- |
| ADetachedSubAgentIsConfined | covered | `server/test/childChannelWire.test.mjs`: an extension of a running server starts the process. `server/test/childChannel.test.ts`: read, write, edit, no shell withheld by the sandbox; pi's bundled entry too |
| ADetachedPiIsConfined | covered | `server/test/childChannel.test.ts`: the installed `pi` command, with a scripted model that reads outside the project; what its tool answered is read back |
| ADetachedSubAgentElsewhereIsRefused | covered | `server/test/childChannel.test.ts`: a directory inside the project, refused naming both; one outside any project, no tool |
| ADetachedCallIsFollowedAndStopped | covered | `server/test/childChannel.test.ts`: the call is stopped on its first output, the tool here sees it; a killed process stops its command |
| ADetachedSubAgentLoadsNoExtensionTheUserDidNotAllow | covered | `server/test/childChannel.test.ts`: an extension found and one named by path, an MCP server; each left out, then run once allowed |
| WithoutItsServerADetachedSubAgentRunsNothing | covered | `server/test/childChannelWire.test.mjs`: the real server stopped between the session and its call. `server/test/childChannel.test.ts`: no state file, a dead socket, a connection cut |
| AnUnknownPiIsNotStarted | covered | `server/test/childChannel.test.ts`: a class without the method, and one that is elsewhere |
| OnlyWhoHasTheTokenIsAnswered | covered | `server/test/childChannel.test.ts`: a wrong token, an empty one, and `run_outside_sandbox` asked for with the right one |
| TheUsersOwnCommandsAreLeftAlone | covered | `server/test/childChannel.test.ts`: the terminal's environment, and the variable read back from a command run as `!` runs it |

## With a real agent

`pi-subagents` 0.90.0 with its default background run, on a sandboxed project, with Mistral Medium. The sub-agent was told to read a file outside the project with `bash` and with `read`, to create one outside with `bash` and with `write`, and one inside with `bash`. Before: the file was read and two were created outside. After: the four were refused, the file inside was created; the disk was read back.
