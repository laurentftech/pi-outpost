# user-shell-commands Specification

## Purpose
A command the user types in the composer with `!` runs in a shell, as in pi's terminal: the terminal's when it is enabled, the agent's otherwise.

## Requirements

### Requirement: TheComposerShowsAShellCommand

While the composer's text, leading whitespace aside, begins with `!`, the composer SHALL show, as
pi's editor does, that Enter runs a shell command rather than sending a message: its frame and its
text SHALL take the shell colour, and a label SHALL say it is a shell command — for `!!`, a shell
command whose output stays out of the model's context. A `!` with no command after it SHALL be an
ordinary message, as in pi.

#### Scenario: ABangColoursTheComposer
- **WHEN** the user types `!ls -la` in the composer
- **THEN** the composer's frame and text take the shell colour and a label says "shell command"
- **AND** when the user deletes the `!`, the composer returns to its ordinary look

#### Scenario: ADoubleBangSaysTheOutputStaysOut
- **WHEN** the user types `!!git status`
- **THEN** the composer shows the shell colour and a label saying the output is not sent to the model

#### Scenario: EnterRunsTheCommand
- **GIVEN** the composer holds `!ls` and a file attachment
- **WHEN** the user presses Enter
- **THEN** the page sends a `user_bash` frame with the command `ls`, sends no prompt, and keeps the attachment in the composer

#### Scenario: ALoneBangIsAMessage
- **WHEN** the user sends `!` alone
- **THEN** it is sent as an ordinary prompt

### Requirement: ATypedCommandRunsInTheAgentsShell

While the terminal is off (`terminal.enabled` false), the server SHALL run a command typed with `!`
or `!!` in the session's own shell — the shell tool the agent has — with exactly the operations that
tool runs its commands with, in the directory it runs them in. A session whose agent has no shell SHALL refuse the command; a shell supplied by an
extension SHALL run it only through that extension's `user_bash` handler. A `user_bash` handler's
answer SHALL be honoured as pi honours it. The result SHALL be recorded in the session as pi records
a `!` command, marked excluded from the model's context for `!!`, and no turn SHALL start.

#### Scenario: ABangRunsTheCommand
- **GIVEN** a session whose agent has a shell
- **WHEN** a page sends `user_bash` with `echo hi`
- **THEN** every page receives the start, the output as it is written, and the finished command with its exit code
- **AND** the session records a bash execution whose output holds `hi`, and no turn starts

#### Scenario: ADoubleBangStaysOutOfTheContext
- **WHEN** a page sends `user_bash` with `excludeFromContext`
- **THEN** the recorded bash execution is excluded from the model's context, and the finished command says so

#### Scenario: TheCommandRunsWhereTheAgentsRuns
- **GIVEN** the agent's shell tool runs its commands through confining operations
- **WHEN** the user's command runs
- **THEN** it runs through those same operations, in the directory the agent's commands run in
- **AND** where those operations refuse every command, the user's command is refused with the same reason

#### Scenario: NoShellMeansNoCommand
- **GIVEN** a session whose agent has no shell tool
- **WHEN** a page sends `user_bash`
- **THEN** that page receives an error saying the session has no shell, and nothing is run or recorded

#### Scenario: AnExtensionsShellRunsOnlyThroughItsHandler
- **GIVEN** the agent's shell is supplied by an extension
- **WHEN** a page sends `user_bash` and no extension handles `user_bash`
- **THEN** the command is refused and nothing is run
- **AND** when an extension's `user_bash` handler returns a result, that result is shown and recorded

#### Scenario: OneThingAtATime
- **GIVEN** a turn is running, or another typed command is running
- **WHEN** a page sends `user_bash`
- **THEN** that page receives an error saying why, and nothing is run

#### Scenario: StopEndsTheCommand
- **GIVEN** a typed command is running, even one that has written nothing yet
- **WHEN** a page sends `abort_user_bash`
- **THEN** the command is stopped and its finished card says it was cancelled
- **AND** every page was shown it running from the moment it was accepted, not from its first output, and a page that connected while it ran was shown it too

### Requirement: ATypedCommandStaysInTheConversation

A command recorded in the session SHALL be shown in the conversation where it ran — with its command,
its output and how it ended — when the conversation is loaded again, and SHALL be part of an
exported conversation.

#### Scenario: ACommandSurvivesAReload
- **GIVEN** a session in which the user ran `!echo hi`
- **WHEN** a page loads the conversation
- **THEN** it shows a shell command card for `echo hi` with output `hi`, between the messages it came between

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

### Requirement: ATypedCommandRunsAsTheTerminalDoes

A command typed with `!` is the user's own hand, as the terminal panel is; while the terminal is on,
the server SHALL run it as the terminal runs its shell, with no timeout: unconfined, as pi's terminal
runs `!`, without `terminal.sandbox`; through that runner when it names one, and not at all while the
runner is unchecked or cannot confine. Under the rpc runtime it SHALL run only unconfined, through the
agent process's `bash` command.

#### Scenario: TheTerminalsShellRunsIt
- **GIVEN** the terminal is on with no `terminal.sandbox`, and the agent has no shell
- **WHEN** a page sends `user_bash` with `echo hi`
- **THEN** it runs in pi's local shell, and the session records it

#### Scenario: AConfinedTerminalConfinesTheCommand
- **GIVEN** `terminal.sandbox` names a runner
- **WHEN** a page sends `user_bash`
- **THEN** the command is launched through that runner, with a policy written for it, and its output and exit code are kept

#### Scenario: TheUnconfinedTerminalsShellUnderRpc
- **GIVEN** the rpc runtime and the terminal on with no `terminal.sandbox`
- **WHEN** a page sends `user_bash`
- **THEN** the agent process's `bash` runs it with no timeout, its output streams, and `abort_user_bash` stops it
- **AND** with the terminal off or confined, or an agent with no `bash` command, it is refused and nothing is sent

### Requirement: ThePageKnowsWhetherThereIsAShell

The server SHALL tell every page whether the session can run a command typed with `!`: the shell it
would run in exists — the terminal's, or with the terminal off the agent's, through operations the
server holds or an extension that handles `user_bash` — and the runtime runs it there. It SHALL say so
in the session's state, again when the session's extensions are bound, and when the terminal's runner
has been checked.

#### Scenario: TheStateSaysWhetherThereIsAShell
- **GIVEN** a session whose agent has a shell, and one whose runtime runs no typed commands
- **WHEN** a page receives each session's state
- **THEN** the first says a typed command can run and the second says it cannot

#### Scenario: AnExtensionsShellCountsOnceBound
- **GIVEN** a session whose shell is supplied by an extension that handles `user_bash`
- **WHEN** its extensions are bound
- **THEN** pages are told a typed command can run
- **AND** for an extension that does not handle `user_bash`, they are told it cannot

### Requirement: NoShellNoShellMode

Where the session cannot run a typed command, the composer SHALL NOT advertise `!` and SHALL NOT
take the shell colour; while its text is a command it SHALL say the session has no shell, and Enter
SHALL neither run the command nor send it, leaving the text in the composer.

#### Scenario: NoShellIsNotAdvertised
- **GIVEN** a session that cannot run a typed command
- **WHEN** the user looks at the empty composer
- **THEN** its placeholder does not mention `!`

#### Scenario: ACommandWithNoShellIsHeld
- **GIVEN** a session that cannot run a typed command
- **WHEN** the user types `!ls` and presses Enter
- **THEN** the composer does not take the shell colour and says the session has no shell
- **AND** no `user_bash` frame and no prompt are sent, and `!ls` stays in the composer
