# slash-argument-completions Specification

## Purpose
Complete the arguments of extension slash commands in the composer, as pi's terminal does, without letting a withheld, slow or failing command, or a stale answer, reach the reader.

## Requirements

### Requirement: ExtensionCommandArgumentsAreCompleted

When the composer's text is an extension command that completes its arguments, followed by a
space, the composer SHALL list that command's completions of the text typed after the space, as
the command returns them (value, label, description). Picking a completion SHALL replace the
arguments with its value, leaving the command's name and the space before it unchanged. A value
that ends in a space SHALL lead to the completions of the new text.

#### Scenario: McpSubcommandsAreOffered
- **GIVEN** an extension command `mcp` that completes `reconnect` and `enable` for an empty argument
- **WHEN** the user types `/mcp `
- **THEN** the palette lists `reconnect` and `enable` with their labels

#### Scenario: PickingACompletionFillsTheArguments
- **GIVEN** the palette lists the completion `reconnect github` for `/mcp reconnect g`
- **WHEN** the user picks it with Enter
- **THEN** the composer's text is `/mcp reconnect github` and nothing is sent

#### Scenario: AFinishedCompletionLetsEnterSend
- **GIVEN** the text `/mcp reconnect github`, for which the command completes only `reconnect github`
- **WHEN** the user presses Enter
- **THEN** the palette is not open and the command is sent

#### Scenario: ALateAnswerIsDropped
- **GIVEN** the user typed `/mcp r`, then `/mcp e` before the first answer arrived
- **WHEN** the answer for `r` arrives after the one for `e`
- **THEN** the palette lists the completions for `e` only

### Requirement: CompletionStaysWithinItsBounds

The server SHALL ask only an extension command the deployment's command policy offers and that
declares argument completion. A command that throws, returns something other than a list, or
does not answer within 2 seconds SHALL yield no completions, without an error shown. At most 100
completions SHALL be returned, each with text values only.

#### Scenario: ARefusedCommandIsNeverAsked
- **GIVEN** `blockedCommands` matching `mcp`
- **WHEN** a client asks for the completions of `mcp`
- **THEN** the command's completion function is not called and the answer has no completions

#### Scenario: AFailingCommandYieldsNothing
- **GIVEN** a command whose completion throws, and one that never resolves
- **WHEN** their completions are asked for
- **THEN** each answer has no completions, the second within 2 seconds, and the server keeps serving

#### Scenario: OnlyCompletingCommandsAreMarked
- **GIVEN** an extension command with `getArgumentCompletions`, one without, a prompt template and a skill
- **WHEN** the command list is sent
- **THEN** only the first is marked as completing its arguments
