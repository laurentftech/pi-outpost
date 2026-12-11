# Delta for user-shell-commands

## ADDED Requirements

### Requirement: ATypedCommandRunsInTheTerminalsLocalShell

While the terminal is on with no `terminal.sandbox`, under the embedded runtime, the server SHALL run
a command typed with `!` on Windows in PowerShell, or in the bash `terminal.shell` names when it is a
`bash.exe` or `sh.exe`, so that a Windows path reaches the shell as typed. Elsewhere it SHALL run in
pi's local bash. An extension's `user_bash` operations SHALL still be used in their place.

#### Scenario: AWindowsPathRunsAsTyped
- **GIVEN** Windows, the terminal on with no `terminal.sandbox`, and a batch file in the project
- **WHEN** a page sends `user_bash` with the file's backslash path and an argument
- **THEN** the batch file runs, its output reaches the page, and the command ends with exit code 0

### Requirement: TheAgentIsToldOfTypedCommands

With the web context on, the server SHALL tell the agent in its system prompt that the user can run
a command with `!` (and `!!`, kept from the model), where it runs, and that a command meant for the
user is given on one line starting with `!`, written for that shell. Where no typed command can run,
or without the web context, it SHALL say nothing of it.

#### Scenario: TheAgentKnowsTheUserCanRunACommand
- **GIVEN** the web context and a terminal on, unconfined, on Windows
- **WHEN** the system prompt is composed
- **THEN** it says a message starting with ! runs in PowerShell, unconfined, in the project folder, and asks for commands for the user as one line starting with !
- **AND** with the terminal off and no agent shell, or without the web context, it says nothing of !
