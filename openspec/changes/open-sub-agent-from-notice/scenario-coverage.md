# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/open-sub-agent-from-notice/` (1 scenario).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ANoticeOpensItsSubAgentsConversation | covered | `server/test/subAgents.test.ts`: the message carries that sub-agent's id, the renderer is not given the path, the details keep it; another's transcript, odd details and an emptied list leave the message alone. `ui/src/App.test.tsx`: the button opens that sub-agent's conversation, and goes with the sub-agent |

In the running app, `scripts/probes/subagent-sandbox/activity.mts`: with `@gotgenes/pi-subagents` 27.0.0, four notices with the button and no path, the one clicked opening its own sub-agent, and the button there again after a reload. With `@tintinweb/pi-subagents` 0.26.3, no button, the notices as before.
