## Where the tools are replaced

Extensions are given the server's own SDK by pi's loader, so each in-process session is an `AgentSession` of the one class. Its tool registry is built by one method, wrapped once. Alternatives considered:

- **Replacing the extension's `Agent` tool**: one extension at a time, and nothing for the next one.
- **Refusing sub-agents under a sandbox**: safe, and it takes the feature away from everyone who confines.
- **An OS sandbox around the whole child**: it would need the model provider's keys and network inside, where the child's own shell could reach them. Each command is confined instead, as in the parent.

## Whose child it is

By the model runtime it was given, which most extensions pass on from the parent; else by its directory, the deepest known project holding it; else nobody's, and it gets no built-in tool. The sandbox is on or off for the whole server, so with none anywhere nothing is changed.

## Private methods

`_refreshToolRegistry` is private to the SDK. Its absence refuses the session; a change of its behaviour is caught by tests that run the tools of real sessions.
