# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/stop-a-sub-agent/` (2 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ASubAgentIsStopped | covered | `server/test/subAgentsWire.test.mjs`: over a real server, asked twice, in the server and in a process of its own; its text stays cut short, and stopping it once ended is no error. `ui/src/components/SubAgents.test.tsx`: from the row and from the conversation, and no button once it has ended |
| AStoppedSubAgentIsNotTakenForAFinishedOne | covered | `server/test/subAgentsWire.test.mjs`: the extension's own `prompt` fails with the reason, which the interrupted message carries too |

## With a real model

`scripts/probes/subagent-sandbox/stop.mts`, Mistral Medium, the sub-agent stopped in its first command.
