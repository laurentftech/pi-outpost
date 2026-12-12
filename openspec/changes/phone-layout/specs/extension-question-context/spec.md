# Spec Delta

## ADDED Requirements

### Requirement: AgentRequestsStandOut

At every screen size, a panel through which the agent waits for the user (a question, a permission, an
approval) SHALL be visually distinct from the conversation and the composer by more than its border,
with text contrast of at least 4.5:1 in the light and dark themes.

#### Scenario: ARequestIsDistinctInBothThemes
- **WHEN** each kind of request is shown in the light and then the dark theme
- **THEN** its background differs from the conversation's and its text meets the contrast

### Requirement: ChoicesAreShownOnce

When the text of a question repeats, line for line, the choices offered as controls, the panel SHALL
show the controls only. An instruction to type the numbers of those choices SHALL go with them when the
choices are checkboxes. Any other line of that text SHALL stay shown.

#### Scenario: ARepeatedListIsDropped
- **GIVEN** a question whose text lists the same numbered choices it offers
- **WHEN** it is shown
- **THEN** each choice appears once, as a control, and answering sends its original value

#### Scenario: OtherContextStays
- **GIVEN** a question whose text holds the choices and a preview or an instruction
- **WHEN** it is shown
- **THEN** the preview or the instruction is shown in full, without the repeated choices

#### Scenario: APartialMatchIsKept
- **GIVEN** a question whose text lists choices that are not all offered as controls
- **WHEN** it is shown
- **THEN** its text is shown unchanged

### Requirement: ASettledQuestionLeavesEveryPage

When a question stops waiting, because it was answered on one page, timed out, or was withdrawn by its
extension, every page showing it SHALL drop it and keep the other questions that still wait. A runtime
that does not report a withdrawal SHALL have its remaining questions dropped when the turn ends.

#### Scenario: AnsweredOnAnotherPage
- **GIVEN** the same question shown on two pages
- **WHEN** it is answered on one
- **THEN** the other stops showing it, and the extension receives that answer once

#### Scenario: WithdrawnByItsExtension
- **GIVEN** a question that its extension withdraws or that times out
- **WHEN** it stops waiting
- **THEN** no page shows it any more, and another question still waiting can be answered
