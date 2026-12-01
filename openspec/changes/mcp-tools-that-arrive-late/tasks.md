# Tasks

- [x] 1. The embedded runtime says when the session's tools change, and the server sends them to that project's clients. Verify with `server/test/embeddedRuntime.test.ts` and `server/test/mcpToolListWire.test.mjs`.
- [x] 2. The interface takes the new list and nothing else. Verify with `ui/src/useAgent.test.ts`, and in the running app with `e2e/mcp-tool-list.spec.ts`: the walkthrough, and a monkey pass (projects switched faster than they start, MCP connecting afterwards).
- [x] 3. A search names the loaded tools it leaves out, in both runtimes. Verify with `server/test/toolSearchLoaded.test.ts` and `server/test/mcpToolListWire.test.mjs`.
- [x] 4. Documentation: `docs/configuration.md`.
