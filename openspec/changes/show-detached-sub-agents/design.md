## Decisions

**Follow the session, over the channel it already has.** The guard that confines such a process (`confine-detached-sub-agents`) holds its sessions and is connected to the server. It tells their events; the server rebuilds a session from them (`RemoteChild`) under the shape the roster already listens to. Reading the state each extension publishes would cover one extension, and not the conversation.

**A message being written is told whole, at most four times a second.** The messages before it are sent once, when a run starts, so that nothing drifts when a compaction has changed them.

**The end of a process is an end.** A sub-agent whose process is gone while it worked is stopped. If its last message was complete, it is done: the last event may not have left a process that was exiting.

**Widgets for programs are recognised by their first line**, a name ending in `_JSON:`. `pi-subagents` documents that hosts must not render them.
