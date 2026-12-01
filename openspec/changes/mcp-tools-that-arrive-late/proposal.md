## Why

A user's global MCP servers seemed to disappear during a session, after switching projects, and to come back when pi-outpost restarted. They were connected all along. Two things said otherwise:

- **Settings' tool list.** MCP servers connect in the background, after `session_start`. The list is sent with a snapshot (`hello`, `workspace_switched`, `session_replaced`) that comes first, and nothing sent it again: `extensions_bound` follows only a slow binding, and says nothing of what connects after it. A project opened, a project shown again after it was retired, or a new session listed no MCP tool until something else sent a snapshot.
- **`tool_search`.** Pi searches only the tools that are not active. Searched for again in the same conversation, a tool it had loaded was answered with "No matching tools found.", which a model reads as the tool being gone although it can call it. Reported upstream on earendil-works/pi#11921, with a reproduction on pi alone.

## What Changes

- The embedded runtime says when the session's tools, or which are active, change. The server sends that project's clients the new list in a narrow message, `tools_changed`.
- A `tool_search` result names the matching tools that are already loaded, and says to call them directly, in both runtimes. What the search finds and loads is unchanged.

## Capabilities

### Modified Capabilities

- `agent`: adds "The tool list follows the session" and "A search names the loaded tools it leaves out".

## Impact

- `shared/src/protocol.ts` (`tools_changed`), `ui/src/useAgent.ts`.
- `server/src/agentRuntime.ts`, `embeddedRuntime.ts`, `index.ts`.
- `server/src/toolSearchLoaded.ts` (new), also loaded by the RPC child (`piOutpostTools.ts`).
- The RPC runtime still reports no tool list, so it sends no `tools_changed`.
