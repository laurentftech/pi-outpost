## Decisions

**A notice is tied to a sub-agent by the transcript it names.** The extension puts the path in the message's `details`, and the server knows each child session's file. No message type and no field name is looked for, so another extension that names the session's file gets the button too. `@tintinweb/pi-subagents` does not: it writes a transcript of its own, elsewhere.

**The path is withheld from the renderer, not cut out of what it drew.** The extension's renderer is handed the details without that field, and leaves the line out itself. The recorded details are sent whole, and unfolding the card shows them.
