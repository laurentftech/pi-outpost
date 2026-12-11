# Scenario coverage — slash-argument-completions

One capability: `slash-argument-completions` (7 scenarios).

Server scenarios run over a real connection to a real server, with a real extension loaded through
`extensionPaths` (`server/test/argumentCompletionWire.test.mjs`). The blocked command writes a file
when it is asked, so "never asked" is read from the filesystem. The policy check and the 2-second
bound were each removed once, and the test that covers it failed.

Composer scenarios render the real `Composer` with a stand-in for `useAgent` that answers like
pi-mcp-adapter's `/mcp` (`ui/src/components/Composer.argumentCompletion.test.tsx`). The hook's
own rule for late answers is tested on the hook (`ui/src/useAgent.test.ts`).

In the running app (embed bench, then the maintainer's configuration, then pi-mcp-adapter 7.0.1
loaded for real): `/mcp ` listed the adapter's 12 subcommands, `/mcp reconnect ` and
`/mcp enable ` the project's 4 servers; picking `everything` filled `/mcp reconnect everything`;
Enter ran it, and the adapter's answer showed as a notification. Fast typing, deleting back to the
name, a command without completion, and Escape then typing were driven in the bench.

## slash-argument-completions

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| McpSubcommandsAreOffered | covered | `ui/src/components/Composer.argumentCompletion.test.tsx`, "McpSubcommandsAreOffered": typing `/mcp ` asks `mcp` with an empty prefix and lists `reconnect ` and `enable ` with their labels. Over the wire, `server/test/argumentCompletionWire.test.mjs`, "McpSubcommandsAreOffered…": the answer carries the command's items unchanged and names `servers` and its prefix. |
| PickingACompletionFillsTheArguments | covered | `ui/src/components/Composer.argumentCompletion.test.tsx`, "PickingACompletionFillsTheArguments…": Enter on `reconnect ` gives `/mcp reconnect ` and asks for the next completions; Enter on `reconnect github` gives `/mcp reconnect github`; a click picks `docs`; `onSend` is never called. |
| AFinishedCompletionLetsEnterSend | covered | `ui/src/components/Composer.argumentCompletion.test.tsx`, "AFinishedCompletionLetsEnterSend": the command answers only the typed `reconnect github`, nothing is listed, and Enter sends `/mcp reconnect github`. |
| ALateAnswerIsDropped | covered | `ui/src/useAgent.test.ts`, "ALateAnswerIsDropped…": the answer to the earlier request arriving last does not replace the latest. `ui/src/components/Composer.argumentCompletion.test.tsx`, "ALateAnswerIsDropped…": an answer for `r` while `e` is typed lists nothing; the answer for `e` lists `enable `. `ui/src/useAgent.test.ts`, "drops an argument completion answer that arrives after a switch to another project", and `Composer.argumentCompletion.test.tsx`, "asks again when the command list is replaced": another project's late answer is not shown, and the composer asks the new runtime. |
| ARefusedCommandIsNeverAsked | covered | `server/test/argumentCompletionWire.test.mjs`, "ARefusedCommandIsNeverAsked": with `blockedCommands: ["secret"]`, the answer is empty and the command's marker file does not exist. |
| AFailingCommandYieldsNothing | covered | `server/test/argumentCompletionWire.test.mjs`, "AFailingCommandYieldsNothing": a throwing completion answers `[]`; a never-resolving one answers `[]` between 1.5 and 6 s; the server then still answers other requests. "ill-formed completions are dropped…" covers the shape filter. |
| OnlyCompletingCommandsAreMarked | covered | `server/test/argumentCompletionWire.test.mjs`, "OnlyCompletingCommandsAreMarked": in the hello's command list, `servers` and `throws` are marked, `plain` is listed and not marked, the blocked `secret` is absent, and no prompt template or skill is marked. |
