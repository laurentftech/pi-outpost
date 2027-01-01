# Design

1. **The page is registered, never returned.** A tool result holds `details.outpostApp = { id, data }`.
   The page comes from the extension's registration, code the user already trusts. So tool output
   stays inert, a session file holds no page, and an old conversation draws the current one.
2. **pi's event bus, no import.** `pi.events.emit("pi-outpost:app-register:v1", registration)` does
   nothing in the pi terminal, so one extension serves both. The answer is set on the object,
   synchronously. Our listener is on the bus before any extension loads.
3. **MCP Apps between page and host.** Offered: `tools/call`, `ui/message`, size, theme. The host is
   hand-written (the SDK's bridge brings zod and the MCP SDK into the main bundle) and tested against
   the SDK's own client.
4. **The frame.** `sandbox="allow-scripts allow-forms"`, and a policy with no connection. A policy
   cannot stop a frame from navigating: a second load closes the line.
5. **`ui/message` fills the draft.** A page never speaks for the user. An extension that wants a turn
   already has `pi.sendMessage`.
6. **RPC: our extension, first.** pi's RPC has no command for extensions. pi loads `--extension` paths
   in order, before those it discovers, so a relay given first hears every registration. It connects
   over a local pipe with a token it removes from the environment, since the agent's commands inherit
   that. Loaded last instead, it would need every extension to register twice. Left out: an extension
   named in `agentRuntime.args`, which pi loads before the relay.
7. **Folding hides.** Removing the frame would lose the reader's selection.
