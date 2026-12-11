## Which shell

The terminal panel opens Windows PowerShell 5.1 unless `terminal.shell` is set; `!` uses pi's own
`createLocalPowerShellOperations`, which prefers `pwsh` 7. Both read a backslash path as typed,
and pi's choice keeps one tested PowerShell launcher rather than a second one here. When
`terminal.shell` names a bash (`bash.exe`, `sh.exe`), the user chose bash for their terminal, so `!`
follows it through `createLocalBashOperations({ shellPath })`.

## What the agent is told

The guidance is derived from the same configuration `userShellChoice` reads, so it never promises
a shell the server would refuse. It is a separate system-prompt entry after the web context, only
when the web context is on: `!` is typed in that interface.
