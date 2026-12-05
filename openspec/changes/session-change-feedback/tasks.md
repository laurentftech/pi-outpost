# Tasks

- [x] 1. A `sessionChange` state in `ui/src/useAgent.ts`, set by `switchSession` and `newSession`, cleared by a snapshot, an error or a disconnect; a change in flight drops further ones.
- [x] 2. The status and the fade in `ui/src/App.tsx`; the session menu passes the title and skips the current session (`ui/src/components/Header.tsx`).
- [x] 3. The server answers a vetoed switch or new session, and a failed change that leaves no agent, with an error (`server/src/index.ts`).
- [x] 4. Tests: `ui/src/useAgent.test.ts`, `ui/src/components/Header.test.tsx`, `server/test/sessionChangeAnswered.test.mjs`; exercised in the running app.
- [x] 5. Documentation: `docs/how-to.md`.
