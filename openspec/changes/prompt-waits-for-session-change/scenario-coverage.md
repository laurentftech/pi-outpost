# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| PromptDuringNavigation | covered | `server/test/promptDuringSessionChange.test.mjs`: `PromptDuringNavigation: a prompt sent the moment session_replaced arrives runs once the switch has finished, and is never refused` — eight switches, the prompt sent synchronously on `session_replaced` with the switch held open; never refused, each turn ran its prompt; fails without the fix. `server/test/agentResourcesWire.test.mjs`: a prompt during a resource update is held, not started before it ends. |
| ConcurrentEdits | covered | `server/test/promptDuringSessionChange.test.mjs`: `ConcurrentEdits: a second edit of a past prompt, sent while the first rewinds, is refused; the first goes through` — two clients, back to back, the rewind held open: the second gets "Session change already in progress", the first's edited text is the one asked, the second's is nowhere. |
