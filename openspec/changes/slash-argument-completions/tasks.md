# Tasks

## 1. Protocol and server

- [x] 1.1 `CommandInfo.completesArguments`; `complete_command_arguments` / `command_argument_completions` in `shared/src/protocol.ts`.
- [x] 1.2 `EmbeddedRuntime`: mark completing commands; `completeCommandArguments` with the 2 s bound, error capture, shape filter, 100 cap.
- [x] 1.3 `index.ts`: route the request (not an agent-start command), refuse what the policy refuses, answer with the request it answers.
- [x] 1.4 Server tests: OnlyCompletingCommandsAreMarked, ARefusedCommandIsNeverAsked, AFailingCommandYieldsNothing — over the wire with a real extension.

## 2. Composer

- [x] 2.1 `useAgent`: request (debounced) and latest answer.
- [x] 2.2 `Composer`: palette for arguments; pick replaces arguments; drop the item equal to the typed text; Escape rule.
- [x] 2.3 UI tests: McpSubcommandsAreOffered, PickingACompletionFillsTheArguments, AFinishedCompletionLetsEnterSend, ALateAnswerIsDropped.

## 3. Running app

- [x] 3.1 Bench: a seeded extension with completions; drive `/mcp ` → pick → Enter, then monkey-test (fast typing, Escape, switching project mid-answer, deleting back to the name).
- [x] 3.2 Real pi-mcp-adapter 7.0.1 loaded in the running app: `/mcp reconnect <server>` picked and run.

## 4. Docs and coverage

- [x] 4.1 `docs/how-to.md` composer section.
- [x] 4.2 `scenario-coverage.md`, `npm run check:scenarios`, `openspec validate --strict`.
