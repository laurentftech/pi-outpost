# Tasks

- [x] 1. `server/src/sessionList.ts`: a per-file cache checked by size and modification time, with the SDK's directory and cwd filter and a port of its file reading.
- [x] 2. Use it for the session scan and the session allowlist in `server/src/index.ts`.
- [x] 3. Tests: `server/test/sessionList.test.ts`, compared with `SessionManager.list`; the server's session suites.
