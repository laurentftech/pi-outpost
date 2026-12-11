## Why

On Windows, a command typed with `!` while the terminal was on and unconfined ran in pi's local
bash, which is Git Bash there. Bash eats the backslashes of a Windows path:
`!L:\tools\run.cmd` reached it as `L:toolsrun.cmd`, "command not found". The terminal panel beside
it opens PowerShell, so the same line worked there and failed in the composer.

The agent was never told that `!` exists. Asked how to run something, it wrote a bare command to
retype in a terminal of the user's own, though the conversation could run it.

## What Changes

- Unconfined, on Windows, a typed command runs in PowerShell (`pwsh` 7 when installed, else
  Windows PowerShell, as pi chooses), or in the bash `terminal.shell` names when it is a
  `bash.exe`. Elsewhere nothing changes: pi's local bash. An extension's `user_bash` operations
  still come first, as in pi's terminal. Under the `rpc` runtime nothing changes either: the agent
  process's own bash runs it.
- With the web context on, the system prompt says that `!` and `!!` exist, where a typed command
  runs (that shell unconfined, the terminal's sandbox, or the agent's own shell), and asks the
  agent to give a command meant for the user on one line starting with `!`, written for that
  shell. Where no typed command can run, it says nothing.

- The terminal panel's default shell on Windows, unconfined, becomes PowerShell 7 where it is
  installed (on PATH or in `Program Files\PowerShell\7`), as `!` uses, then Windows PowerShell,
  then cmd. Confined, it stays Windows PowerShell, the shell the runners are checked with.
  `terminal.shell` still wins, and every installed shell stays in the tab picker.

## Impact

- `server/src/userShell.ts` (`terminalShellFor`, `localShellOperations`), `server/src/index.ts`
  (`userShellChoice`), `server/src/embeddedRuntime.ts` (`runUserBash`), `server/src/systemPrompt.ts`, `server/src/terminalShells.ts` (`windowsDefaultShell`),
  `server/src/terminalManager.ts`, `server/src/config.ts` (`findPowerShell7`).
- Docs: `docs/how-to.md`, `docs/configuration.md`.
