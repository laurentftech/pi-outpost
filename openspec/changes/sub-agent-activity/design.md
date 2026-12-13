## Decisions

**Follow the sessions, not an extension.** Each extension reports its sub-agents its own way (events, widgets, tool results), and none reports their conversation. The server already meets every session an extension creates in it, to confine it (`sandbox-child-sessions`); it subscribes to the same sessions. Any extension that creates its sub-agents in the server is covered, background runs included, without a word of its own.

**Two conversations of one project are told apart by the parent the child names.** pi writes the parent's file in a child's header; `@gotgenes/pi-subagents` writes its id. Both are read. A child that names neither goes to the project's conversation.

**The list is sent to all, the conversation to who reads it.** The list is short and restated at most four times a second. A conversation can be large: only a client that asked for one gets it, its last 60 messages, restated as it changes. Restating is simpler than a stream of changes, and cannot drift.

**Held in memory.** The last twenty finished stay readable, though their extension has disposed of them. Their transcripts, when the extension keeps them, are on disk already.

`record_decision` was unavailable (OpenLore's native binding failed to load); this file is the record.
