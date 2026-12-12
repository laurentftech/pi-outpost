# Design

## Wait for the conversation, rather than carry the text over

The text typed early could have been moved into the project's draft when the answer arrived. But the
page does not yet show which project and conversation the message is for, nor whether the agent is
running, and an early `!` or `/` would be read without the session's shell and commands. Disabled,
with the placeholder already used while disconnected, the composer claims nothing it cannot do.

## A state of its own

`connected` keeps meaning "the socket is open": the header, the file tree and the Outcome panel act
on it. `conversationReady` is set by any session snapshot and cleared when a socket opens, closes or
is refused. Clearing on open covers a reconnection, where the previous snapshot is still displayed.

A project whose agent fails to start sends no snapshot: its composer stays disabled beside the error. Before,
it took a message that the server queued for an agent that never came.
