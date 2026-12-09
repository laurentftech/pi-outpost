# Tasks

- [x] 1. Protocol: `userShell` on the session state and on `extensions_bound` (`shared/src/protocol.ts`).
- [x] 2. The runtime says whether a typed command can run (`server/src/agentRuntime.ts`, `server/src/embeddedRuntime.ts`, `server/src/userShell.ts`); the server passes it on (`server/src/index.ts`).
- [x] 3. The page keeps it (`ui/src/useAgent.ts`) and the composer holds a command it cannot run (`ui/src/App.tsx`, `ui/src/components/Composer.tsx`).
- [x] 4. Tests, scenario coverage, exercised in the running app.
- [x] 5. Documentation.
