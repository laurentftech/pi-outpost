# conversation-steps Specification

## Purpose
Folds the consecutive tool calls of an agent into one row that says how many there were, with which tools, for how long and how many failed, so that the conversation reads as what was said, while results and running calls stay in sight.

## Requirements

### Requirement: FoldConsecutiveSteps

The conversation SHALL fold two or more finished tool calls that no text, prompt or other message separates, with the reasoning between them, into one row. The row SHALL state how many calls it stands for, which tools they used, and how many failed. Activating it SHALL show the calls in place, and activating it again SHALL fold them.

#### Scenario: StepsShareOneRow
- **GIVEN** an agent that made several calls before writing its answer
- **WHEN** the conversation is shown
- **THEN** one row states their number and their tools, and their cards are not shown
- **AND** the answer is shown

#### Scenario: UnfoldAndFold
- **GIVEN** a folded row
- **WHEN** the user activates it, then activates it again
- **THEN** the cards are shown in their order, then hidden, and the row reports each state to assistive technology

#### Scenario: AFailureIsCounted
- **GIVEN** a folded row, one of whose calls failed
- **WHEN** the row is shown folded
- **THEN** it says how many failed

#### Scenario: TextSeparatesRows
- **GIVEN** calls made before and after a piece of text
- **WHEN** the conversation is shown
- **THEN** they are not in the same row

#### Scenario: OneCallKeepsItsCard
- **GIVEN** a single call between two pieces of text
- **WHEN** the conversation is shown
- **THEN** its card is shown and there is no row

### Requirement: StateHowLongStepsTook

A row SHALL state how long its calls took, from the start of the model request that made the first one to the end of the last one, by the clock of the machine running the agent. It SHALL state no duration when one of these times is unknown, or when the calls took less than a second.

#### Scenario: TheRowSaysHowLong
- **GIVEN** calls some of which ran at the same time
- **WHEN** their row is shown
- **THEN** it states the time from the first request to the last result, not the sum of the calls
- **AND** a row with a call of unknown time states none

#### Scenario: TheDurationSurvivesAReload
- **GIVEN** a finished call
- **WHEN** the conversation is read back from its session
- **THEN** the call has the same times as while it was followed live

### Requirement: ResultsAndRunningCallsStayVisible

A call whose card shows its result unasked — a file edit or write, a picture, a structured document, an extension's page — SHALL keep its own card outside the row. While the agent works, the calls it has made since its last text SHALL have their row from the first one, a running call included. A call that has been running for two seconds SHALL have its own card, which SHALL stay for at least two seconds. A call the user opened on its own card SHALL NOT be folded afterwards.

#### Scenario: AResultIsNotFolded
- **GIVEN** a run of calls, one of which returned a picture and one of which edited a file
- **WHEN** the others are folded
- **THEN** the picture and the edit are still shown

#### Scenario: ARunningCallIsShown
- **GIVEN** finished calls followed by one still running
- **WHEN** it has been running for two seconds
- **THEN** the running call has its own card
- **AND** it joins the row after it ends

#### Scenario: ShortCallsDoNotFlicker
- **GIVEN** an agent making calls that each end within two seconds
- **WHEN** the conversation is followed live
- **THEN** no card appears for them: the row alone counts them, from the first one

#### Scenario: AnOpenedCallIsKept
- **GIVEN** a call still running, or alone so far, whose card the user opened
- **WHEN** it ends, or other calls follow it
- **THEN** its card is still shown, still open

### Requirement: FoldingNeverHidesADestination

Navigating to a folded call SHALL unfold its row first. The user SHALL be able to choose that every step keeps its own card; the choice SHALL persist across reloads and SHALL NOT count as hidden content.

#### Scenario: AJumpUnfoldsTheRow
- **GIVEN** a call folded in a row
- **WHEN** the user jumps to it from the session analysis
- **THEN** its row unfolds and the call is the one marked

#### Scenario: EveryStepUnfolded
- **GIVEN** the user chose to show every step unfolded
- **WHEN** the conversation is shown, and shown again after a reload
- **THEN** every call has its card and there is no row
- **AND** the closed menu does not say that something is hidden
