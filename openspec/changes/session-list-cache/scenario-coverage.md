# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/session-list-cache/` (3 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheListIsTheSdksList | covered | `server/test/sessionList.test.ts`, "lists what SessionManager.list lists, in its order, filtering another project's sessions out" and "lists what SessionManager.list lists in the project's own directory, where nothing is filtered": `deepEqual` against `SessionManager.list` on twelve fixture files covering every branch of `buildSessionInfo`. The first test lists twice, the second time from the cache; the second covers the default directory and the project's own directory given explicitly. "answers an empty list for a directory that does not exist, as the SDK does". |
| OnlyChangedFilesAreRead | covered | `server/test/sessionList.test.ts`, "reads a file again only when its size or modification time moved": a file rewritten with the same size and a restored whole-second mtime still lists its old name, which proves it was not read again; appended to, it lists two messages and the list equals the SDK's. Stable over eight runs. |
| CreatedAndDeletedSessionsAreSeenAtOnce | covered | `server/test/sessionList.test.ts`, "sees a session created or deleted at once": a new file is listed, a deleted one is not, and the list equals the SDK's. The server's session suites (127 tests, listing, search, rename, delete and switch over the wire) pass through it. |
