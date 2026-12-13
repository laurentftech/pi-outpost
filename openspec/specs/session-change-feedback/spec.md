# session-change-feedback Specification

## Purpose

What the page shows between asking for another session and having it, so that a change under way is seen, is not asked twice, and never stays on screen once answered.

## Requirements

### Requirement: SessionChangeIsVisible

When the user opens another session or starts a new one, the page SHALL show at once that the change is in progress and what it opens, SHALL not send another session change until it is answered, and SHALL stop showing it when the server answers with the new session, answers with an error, or the connection is lost.

#### Scenario: TheWaitIsShownAtOnce
- **WHEN** the user picks another session in the session menu
- **THEN** the page sends the switch, fades the current conversation and shows a status naming the conversation being opened, until the new session's snapshot arrives

#### Scenario: ASecondAskIsNotSent
- **GIVEN** a session change is in flight
- **WHEN** the user picks another session or asks for a new one
- **THEN** nothing more is sent and the status still names the first change

#### Scenario: TheCurrentSessionIsNotReopened
- **WHEN** the user picks the session already open
- **THEN** the menu closes and no switch is sent

#### Scenario: TheWaitEndsWithTheAnswer
- **GIVEN** a session change is in flight
- **WHEN** the server answers it with an error
- **THEN** the status goes and a session change can be asked for again

#### Scenario: TheWaitEndsWithTheConnection
- **GIVEN** a session change is in flight
- **WHEN** the connection is lost
- **THEN** the status goes

### Requirement: SessionChangeIsAnswered

The server SHALL answer every session switch and new session a page asks for: with the new session's snapshot when the change happened, and with an error naming why when it did not.

#### Scenario: AVetoedChangeIsAnswered
- **GIVEN** an extension that refuses session changes
- **WHEN** a page asks to switch to a saved session, then for a new session
- **THEN** each is answered with an error saying an extension kept the current session, and the session stays the one that was open
