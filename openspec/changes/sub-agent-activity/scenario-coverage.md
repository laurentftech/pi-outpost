# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/sub-agent-activity/` (6 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| SubAgentsAtWorkAreShown | covered | `server/test/subAgentsWire.test.mjs`: a real session an extension starts and does not wait for; the client is told its name, task, call and subject, and a client that connects later has it in its snapshot. `server/test/subAgents.test.ts`: count, context, model. `ui/src/components/SubAgents.test.tsx`: shown without opening anything |
| ASubAgentIsListedInItsOwnConversation | covered | `server/test/subAgentsWire.test.mjs`: a main and a side session on one project, each starting one; neither is told of the other's |
| ASubAgentsEndIsTold | covered | `server/test/subAgents.test.ts`: finished, failed, stopped, disposed of while running, running again. `server/test/subAgentsWire.test.mjs`: finished, for a real one |
| FinishedSubAgentsAreFolded | covered | `ui/src/components/SubAgents.test.tsx`: counted, unfolded, put away, back with a new one. `server/test/subAgents.test.ts`: twenty kept, none in a new conversation; `server/test/subAgentsWire.test.mjs`: none in the new session's snapshot |
| ASubAgentsConversationIsReadLive | covered | `server/test/subAgentsWire.test.mjs`: the reply is received while partial, then whole, then read by a late client after the session was disposed of; nothing is sent once no longer watched. `ui/src/components/SubAgents.test.tsx`: no text box, no edit button |
| AnOpenConversationSurvivesAReconnection | covered | `ui/src/App.test.tsx`: asked for again once reconnected, not after closing |

## In the running app

`scripts/probes/subagent-sandbox/activity.mts`, with `@gotgenes/pi-subagents` 27.0.0 and `@tintinweb/pi-subagents` 0.26.3 and a scripted model: two background sub-agents; their conversation opened on a desktop and a phone page, rows clicked in bursts while they ran, the plan opened over it and back, the connection closed under an open conversation (read to its end afterwards), a reload, a new session. No page error.

Safari left the rows scrolled out of sight at their old place once the panel closed. Seen by the user in Safari 27.2 and gone for them with the fix. It is not covered by a test: the positions WebKit computes are right, only its painting is stale, and a Playwright screenshot repaints the page.
