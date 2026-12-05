## Why

Opening another session, or a new one, rebuilds the agent on the server: the previous session's extensions stop, every extension is loaded and evaluated again, MCP servers restart. With many extensions this takes seconds. Nothing on the page said so: the session menu closed, the old conversation stayed as it was, and a user who clicked again got "Session change already in progress", which only made the wait feel broken. Clicking the session already open rebuilt it all for nothing. And a change an extension vetoed was answered with nothing at all.

## What Changes

- The page shows a wait from the click until the server answers: the conversation fades and a status line names what is being opened ("Opening “…”…", "Starting a new session…"), saying that extensions reload with it.
- While one change is in flight, further session changes from that page are not sent.
- Clicking the session already open closes the menu without a change.
- The server answers a change it did not make: an extension veto, or a failure that leaves no agent, is sent to the page as an error. The wait ends with a snapshot, an error, or a lost connection.

## Capabilities

### New Capabilities

- `session-change-feedback`: what the page shows while a session change is in flight, and the answer the server owes it.

## Impact

`ui/src/useAgent.ts`, `ui/src/App.tsx`, `ui/src/components/Header.tsx`, `server/src/index.ts`; `docs/how-to.md`. Nothing changes in how long the rebuild takes: that is the SDK's session replacement.
