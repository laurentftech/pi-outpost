# Tasks

- [x] 1. `shared/src/protocol.ts`: the request's `outside` kind and its `prefix`; the `command` rule view.
- [x] 2. `server/src/sandboxOutsideCommand.ts`: what a rule on a prefix may cover (simple commands, qualifying prefixes).
- [x] 3. `server/src/sandboxRules.ts`: the `command` rule, kept, revoked, and `commandDecision`.
- [x] 4. `server/src/sandboxGrantBroker.ts`: the `outside` request, "always" only on an offered prefix, no session answer.
- [x] 5. `server/src/sandboxOutsideTool.ts` and its wiring in `sandbox.ts`; `sandbox.outsideCommands` in `config.ts`, carried over by Settings.
- [x] 6. `pi-outpost -p` refuses every such request, whatever `--grants` says.
- [x] 7. The dialog (`SandboxGrantDialog.tsx`) and the rules panel (`SandboxRulesPanel.tsx`).
- [x] 8. The MSYS2 note names the tool.
- [x] 9. Tests: units, the tool through the real broker and store, a real run under landstrip, and the running app with Playwright (monkey pass included).
- [x] 10. Docs: `docs/sandboxing.md`, `docs/configuration.md`.
