# Scenario coverage — user-shell-availability

Scenario inventory: `rg '^#### Scenario:' openspec/changes/user-shell-availability/` (14 scenarios: 9
added, 5 in the modified requirement `ATypedCommandRunsInTheAgentsShell`).

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheTerminalsShellRunsIt | covered | `server/test/userBashWire.test.mjs`, "TheTerminalsShellRunsIt: with the terminal on, a typed command runs where the agent has no shell, and is recorded": a real server with `allowBash: false` and `terminal.enabled` says `userShell: true`, runs `echo from-the-terminal` (exit 0, output), and a page loading the session afterwards shows the card. `server/test/userShell.test.ts`, "TheTerminalsShellRunsIt: …" (three tests): `executeBash` gets no operations (pi's local shell) even with no shell tool; an extension's `user_bash` result is honoured. Running app: on the bench's "typed shell" server, `!pwd; ls / \| head -3` ran in the workspace and listed `/`, which the agent's sandbox refuses. |
| AConfinedTerminalConfinesTheCommand | covered | `server/test/userShell.test.ts`, "AConfinedTerminalConfinesTheCommand: …": a stand-in landstrip runner logs its arguments; the command is launched as `run -p <policy> -- /bin/sh -c …`, with one policy written for the launch, its output streamed and exit code 3 kept. "TheTerminalsShellRunsIt: confined, the terminal runner's operations — never an extension's in their place". Not run through a real runner (none installed here); the launch is `confinedLaunch`, the terminal's own. |
| TheUnconfinedTerminalsShellUnderRpc | covered | `server/test/pi-rpc.test.ts`, "TheUnconfinedTerminalsShellUnderRpc: …" (three tests) against the fake RPC child: `bash` sent with the command and `excludeFromContext`, answered after 600 ms under a 200 ms command timeout (no timeout), `bash_execution_update` streamed, `get_messages` read back after; `abort_bash` sent on stop; refused for `agent` and `operations` choices with nothing sent, and an unknown `bash` refused. |
| TheStateSaysWhetherThereIsAShell | covered | `server/test/userBashWire.test.mjs`: `hello.userShell` is absent with no shell ("NoShellMeansNoCommand") and `true` with the terminal on. `server/test/userShell.test.ts`, "TheStateSaysWhetherThereIsAShell: …": `typedCommandsRun` for operations, no shell, extension shell with and without handler. `ui/src/useAgent.test.ts`, "TheStateSaysWhetherThereIsAShell: …" (two tests): the page keeps the snapshot's, `extensions_bound`'s and `user_shell`'s word. Running app: the RPC bench session's placeholder has no `!`. |
| AnExtensionsShellCountsOnceBound | covered | `server/test/userShell.test.ts`, "TheStateSaysWhetherThereIsAShell: …": an extension's `bash` counts only with a `user_bash` handler. `ui/src/useAgent.test.ts`: `extensions_bound` with `userShell: true` turns it on, one without the field leaves it. The server sends `userShell` on `extensions_bound` (`server/src/index.ts`). |
| NoShellIsNotAdvertised | covered | `ui/src/components/Composer.test.tsx`, "NoShellIsNotAdvertised: …": the placeholder has no `!` with `shellAvailable: false`, and "! for shell" with `true`. Running app: RPC bench session, placeholder "message pi… (/ for commands, @ for files, Enter to send, …)". |
| ACommandWithNoShellIsHeld | covered | `ui/src/components/Composer.test.tsx`, "ACommandWithNoShellIsHeld: …": no `data-shell-mode`, the "This session has no shell" note, Send disabled, Enter calls neither `onRunShell` nor `onSend`, `!ls` stays; a lone `!` is still sent. Running app: RPC bench session, `!ls` + Enter left `!ls` in the box with the note, no shell colour, Send disabled, nothing in the conversation. |
| ABangRunsTheCommand | covered | Unchanged behaviour with the terminal off: `server/test/userBashWire.test.mjs`, "ABangRunsTheCommand: …" and `server/test/userShell.test.ts`, "ABangRunsTheCommand: …" (now with `shell: agent`). |
| ADoubleBangStaysOutOfTheContext | covered | `server/test/userBashWire.test.mjs`, "ADoubleBangStaysOutOfTheContext: …"; `server/test/userShell.test.ts`, the flag reaches `executeBash`; under rpc the flag reaches Pi's `bash` (`pi-rpc.test.ts`). |
| TheCommandRunsWhereTheAgentsRuns | covered | `server/test/userShell.test.ts`, "TheCommandRunsWhereTheAgentsRuns: …" (three tests), unchanged. |
| NoShellMeansNoCommand | covered | `server/test/userBashWire.test.mjs`, "NoShellMeansNoCommand: …": refused to the asking page alone, nothing recorded, and `hello.userShell` absent. `server/test/userShell.test.ts`, "NoShellMeansNoCommand: …". |
| AnExtensionsShellRunsOnlyThroughItsHandler | covered | `server/test/userShell.test.ts`, "AnExtensionsShellRunsOnlyThroughItsHandler: …", unchanged. |
| OneThingAtATime | covered | `server/test/userShell.test.ts`, "OneThingAtATime: …"; `server/test/userBashWire.test.mjs`, "StopEndsTheCommand: a running command is stopped …": the second command is refused. Running app: `!echo second` during `!sleep 120` refused with "already running". |
| StopEndsTheCommand | covered | `server/test/userBashWire.test.mjs`, "StopEndsTheCommand: a command that writes nothing is shown running at once, to a page that connects late too, and is stopped from there": `sleep 30` gets `user_bash_start` before any output; a page opened mid-run has the running card in `hello.items`, sends `abort_user_bash`, the command ends `cancelled` in under 20 s, and a later page has no running card. `pi-rpc.test.ts`: `abort_bash` under rpc. Running app: `!sleep 120` showed "running… stop" at once and stopped in 101 ms; after a reload mid-run the card was there with its output and **stop** worked; "+ new" mid-run left no orphan process and the new session ran commands. |

## Running-app exercise

Embed bench (`npm run bench`), rebuilt first, with a new server "typed shell (terminal on)" (embedded,
`terminal.enabled`) beside the fake-RPC sessions (terminal off, no shell).

1. RPC session: placeholder without `!`; `!ls` + Enter held with the note; nothing sent.
2. Terminal-on session: placeholder offers `!`; `!pwd; ls / | head -3` ran unconfined in the workspace.
3. `!sleep 120` then `!echo second`: the second refused. Found: no card for a silent command, so
   nothing to stop — fixed (start announced on acceptance), checked again: stop in 101 ms.
4. Reload mid-command: the page lost the card while the command blocked every other — fixed (the
   snapshot carries the running command), checked again: card, output and **stop** after reload.
5. "+ new" mid-command: the old command ended with its session, the new session ran `!echo`.
