# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/stop-a-sub-agent/` (2 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ASubAgentIsStopped | covered | `server/test/subAgentsWire.test.mjs`: over a real server, asked twice, in the server and in a process of its own; its text stays cut short, and stopping it once ended is no error. `ui/src/components/SubAgents.test.tsx`: from the row and from the conversation, and no button once it has ended |
| AStoppedSubAgentIsNotTakenForAFinishedOne | covered | `server/test/subAgentsWire.test.mjs`: the extension's own `prompt` fails with the reason, which the interrupted message carries too |

## With a real model, in the running app

`scripts/probes/subagent-sandbox/stop.mts`, Mistral Medium, a sub-agent stopped in its first command: `@gotgenes/pi-subagents` and `pi-subagents`, in the foreground and in the background, and `@tintinweb/pi-subagents` in the background. Each was interrupted in about a quarter of a second, wrote nothing afterwards, and the agent was told that the user stopped it.

`scripts/probes/subagent-sandbox/stop-ui.mts`: two at work, one stopped from its row with a double click and the other from its conversation, with `@gotgenes/pi-subagents` and `pi-subagents`, and the strip at a phone's width.
