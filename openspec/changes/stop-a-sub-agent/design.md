## Decisions

**Stopping makes the extension's `prompt` fail.** An interrupted session's `prompt` returns as it does when the work is done. Read from their code, `@gotgenes/pi-subagents` and `@tintinweb/pi-subagents` record that as completed. Each has its own way to stop, through a service, an event or a command, and none is shared, so the session is where all three meet. The interrupted message carries the same reason, for an extension that reports the message's error rather than the prompt's, as `pi-subagents` does.

**No confirmation.** As for the agent's own Stop. What was done stays, and the agent can start another.

**Any client of the conversation may stop.** It may already stop the agent.

`record_decision` is unavailable here (OpenLore's native binding does not load), so the decision is recorded in this file.
