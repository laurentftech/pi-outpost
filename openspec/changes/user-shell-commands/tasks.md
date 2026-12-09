# Tasks

- [x] 1. Protocol: a `bash` chat item, the client and server messages (`shared/src/protocol.ts`).
- [x] 2. Which shell a typed command runs in (`server/src/userShell.ts`); the sandbox's shell tool carries its operations (`server/src/sandbox.ts`).
- [x] 3. `runUserBash` / `abortUserBash` on the embedded runtime; refused on the RPC runtime (`server/src/agentRuntime.ts`, `server/src/embeddedRuntime.ts`).
- [x] 4. The server handles `user_bash` and `abort_user_bash`, streams the output, broadcasts the result (`server/src/index.ts`); history shows recorded commands (`server/src/convert.ts`).
- [x] 5. The composer's shell mode and the command card (`ui/src/components/Composer.tsx`, `ui/src/components/BashExecutionCard.tsx`, `ui/src/useAgent.ts`, `ui/src/App.tsx`, `ui/src/export/conversationHtml.ts`).
- [x] 6. Tests, scenario coverage, exercised in the running app.
- [x] 7. Documentation.
