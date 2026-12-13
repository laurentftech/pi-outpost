# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/show-detached-sub-agents/` (3 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ADetachedSubAgentIsFollowed | covered | `server/test/subAgentsWire.test.mjs`: the tests of sub-agents in the server, run again with one in a process of its own: listed, read while it writes, then by a late client; in its own conversation and not the project's other one |
| ADetachedSubAgentsDeathIsTold | covered | `server/test/subAgentsWire.test.mjs`: its process is killed while it writes |
| AWidgetForProgramsIsNotShown | covered | `ui/src/components/ExtensionWidgets.test.tsx`: left out, beside one that only holds JSON and is shown |

## In the running app

`pi-subagents` 0.90.0, its default background run, with Mistral Medium: the sub-agent was listed, its conversation opened while it worked, with the calls the sandbox refused, and no JSON above the message box.
