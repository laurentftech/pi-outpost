## Why

The session menu, each keystroke of a session search, and every switch to a saved session list the project's sessions. They do it with `SessionManager.list`, which reads every session file to the end, transcripts included, every time. Its cost grows with the number and size of the sessions: about a second for 500 sessions (200 MB) here, more where an antivirus reads each file opened. Between two listings almost nothing changes, usually only the conversation being had.

## What Changes

- `server/src/sessionList.ts` keeps each file's summary with the size and modification time it was read at, and reads a file again only when one of them moved. The directory is read and every file stat'ed on each call, so a session created, deleted or appended to is seen at once.
- The directory and the working-directory filter are the SDK's own functions. Reading one file is a port of the SDK's private `buildSessionInfo`. A test compares the result with `SessionManager.list` on the same files, so a change in the SDK shows there first.
- The server's two listings, the menu or search scan and the allowlist checked before a switch, rename or delete, use it.

Measured on 500 copies of real sessions (200 MB): `SessionManager.list` 1 077 ms; the cached list 1 004 ms the first time, then 12 ms with nothing changed and 19 ms after a message was added to one session. It holds about 9 MB: the conversations' text, which search reads.

## Capabilities

### Modified Capabilities

- `session-search`: adds `SessionListReadsWhatChanged`.

## Impact

`server/src/sessionList.ts` (new), `server/src/index.ts`. No change to what is listed, or in what order.
