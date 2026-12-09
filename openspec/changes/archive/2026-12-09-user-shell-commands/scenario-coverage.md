# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/user-shell-commands/` (12 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ABangColoursTheComposer | covered | `ui/src/components/Composer.test.tsx`, "ABangColoursTheComposer: …": with `  !ls -la` the frame carries `data-shell-mode="included"` and `border-emerald-500`, the textarea `text-emerald-800`, the label reads "shell command — Enter runs it"; with the `!` deleted all three are gone. Running app, step 1: the computed border colour is the emerald `oklch(0.596 0.145 163.225)`, not the grey frame. |
| ADoubleBangSaysTheOutputStaysOut | covered | `ui/src/components/Composer.test.tsx`, "ADoubleBangSaysTheOutputStaysOut: …": `!!git status` gives `data-shell-mode="excluded"` and the label "shell command — output not sent to the model". |
| EnterRunsTheCommand | covered | `ui/src/components/Composer.test.tsx`, "EnterRunsTheCommand: !command and !!command reach onRunShell …": Enter calls `onRunShell("ls -la", false)` and `("git status", true)`, never `onSend`, clears the box, and the attachment chip is still shown; "… a command does not wait for an upload …". `ui/src/useAgent.test.ts`, "EnterRunsTheCommand: runUserBash sends a user_bash frame …": the frames sent are exactly the two `user_bash` and the `abort_user_bash`, no `prompt`. Running app, steps 2 and 11. |
| ALoneBangIsAMessage | covered | `ui/src/components/Composer.test.tsx`, "ALoneBangIsAMessage: …": `!` alone goes to `onSend("!")`, not `onRunShell`. Running app, step 6: answered by the model. |
| ABangRunsTheCommand | covered | `server/test/userBashWire.test.mjs`, "ABangRunsTheCommand: …": on a real server, both pages receive `user_bash_start`, a `user_bash_output` holding `hi`, and `user_bash_end` with exit code 0; neither receives `agent_start` or `user`; the session file holds the `bashExecution`; the model's next request carries the command and its output as a user message. `server/test/userShell.test.ts`, "ABangRunsTheCommand: …": `executeBash` is handed the shell tool's own operations object. `ui/src/useAgent.test.ts`, "ABangRunsTheCommand: …": the card is added at start, grows, and takes the finished item. |
| ADoubleBangStaysOutOfTheContext | covered | `server/test/userBashWire.test.mjs`, "ADoubleBangStaysOutOfTheContext: …": the recorded message has `excludeFromContext`, the model's next request holds only `before` and `after`, and a new page's card says excluded. `server/test/userShell.test.ts`, the flag reaches `executeBash`. `ui/src/components/BashExecutionCard.test.tsx`: the card says "not sent to the model". |
| TheCommandRunsWhereTheAgentsRuns | covered | `server/test/userShell.test.ts`, "TheCommandRunsWhereTheAgentsRuns: …" (three tests): with the sandbox's refusing operations (`"auto"`, no runner) the command is refused with the agent's reason and nothing is written; the operations are the very object the tool runs with, called with the tool's directory whatever directory is asked; an unconfined sandbox shell runs `pwd` in the sandbox root. Running app, a real server with `"bashRunner": "auto"` and no runner here: each `!` command ended with the agent's own refusal and `/tmp/outside-user-bash-probe` was not created. No runner can be installed in this container, so a command confined by a real runner was not run through the app. |
| NoShellMeansNoCommand | covered | `server/test/userBashWire.test.mjs`, "NoShellMeansNoCommand: …": with `allowBash: false`, the asking page gets a `user_bash_end` with the exact refusal and no start, the other page nothing, and the session records nothing. `server/test/userShell.test.ts`: `resolveUserShell` finds none for that toolset; `runUserBash` refuses and neither executes nor records. UI: `useAgent.test.ts` and `BashExecutionCard.test.tsx` show the refusal on the card. |
| AnExtensionsShellRunsOnlyThroughItsHandler | covered | `server/test/userShell.test.ts`, "AnExtensionsShellRunsOnlyThroughItsHandler: …": an extension's `bash` with no handler is refused, naming the extension, and nothing runs; a handler's `result` is recorded with the flag and written to the page, without `executeBash`; a handler's `operations` are the ones `executeBash` gets. |
| OneThingAtATime | covered | `server/test/userShell.test.ts`, "OneThingAtATime: …": refused with the exact reasons while streaming and while a command runs, nothing executed. `server/test/userBashWire.test.mjs`, "StopEndsTheCommand: …": a second command during a running one gets the "already running" refusal on a real server. Running app, steps 5 and 7: both refusals shown on the card, the turn one while a turn was held open. |
| StopEndsTheCommand | covered | `server/test/userBashWire.test.mjs`, "StopEndsTheCommand: …": `sleep 30` stopped by `abort_user_bash` ends with `cancelled` well before it would. `ui/src/components/BashExecutionCard.test.tsx`: the **stop** button calls `onStop`, and the stopped card says "stopped" with no button. Running app, step 5: stopped in 78 ms. |
| ACommandSurvivesAReload | covered | `server/test/userBashWire.test.mjs`, "ABangRunsTheCommand: …": a page opened after the turns gets `user:before, assistant, bash, user:after, assistant`, the card with its command, output and exit code. `ui/src/export/conversationHtml.test.ts`, "ACommandSurvivesAReload: …": the export carries both commands, escaped, with how they ended, in place. `ui/src/components/BashExecutionCard.test.tsx`: the card shows command, output and status. Running app, step 4. |

## Running-app exercise

A real server (sandbox with an unconfined `bash`, the scripted `queue-test` provider), the built web
UI, and Chromium driven by Playwright (`node --import tsx/esm exercise.mjs`). Checked by reading the
DOM after each step:

1. `!echo hello` turns the frame and text emerald with the "shell command — Enter runs it" label.
2. Enter: a card shows `hello` and `exit 0`, the composer is empty and grey again, and no user bubble appears.
3. `!!pwd`: the label and the card say "not sent to the model"; the output is the sandbox root.
4. A prompt after the commands is answered; after a reload the cards come back first, in order, then the prompt and the answer.
5. `!echo started; sleep 20` shows **stop**. `!echo second` meanwhile gets the "already running" card. **stop** ends it in 78 ms.
6. `!` alone is answered by the model.
7. A command during a held turn gets the "waits for no turn" card.
8. `seq 1 300000` keeps the end of its output and says so. ANSI colour is rendered, not shown raw. `exit 3` shows `exit 3`.
9. A second page sees a command live. A page reloaded mid-command gets the finished card, and nothing stays "running…".
10. A double Enter runs the command once.
11. An attached file stays in the composer after a command.

No page errors. Limitation found: a page that connects while a command runs sees nothing of it until it
ends, because the running command is not part of the snapshot.
