# Extension Startup Specification

## Purpose

How a session behaves while its extensions are still starting: a message sent in that window waits
for them, so a rule an extension loads at start applies to the first tool call, and the wait is
shown and can be cancelled.

## Requirements

### Requirement: APromptWaitsForTheExtensions

A message sent while the session's extensions are still starting SHALL NOT run before they have
finished: the server SHALL hold it and run it once they have, extension commands included. The
session's snapshot SHALL say the extensions are still starting, and the client SHALL show a held
message as waiting for them rather than as being sent.

#### Scenario: APromptWaitsForTheExtensions
- **GIVEN** an extension whose `session_start` takes four seconds
- **WHEN** a client sends one of its commands as soon as it is greeted
- **THEN** the greeting says the extensions are still starting, and the command runs only after that `session_start` has finished

#### Scenario: TheHeldMessageSaysWhatItWaitsFor
- **GIVEN** a message has been sent and the extensions are still starting
- **WHEN** the conversation is shown
- **THEN** the message reads as waiting for extensions to start, with a cancel button, not as sending; once they have started it reads as sending

### Requirement: AWaitingPromptCanBeCancelled

A message held for the extensions SHALL be released, unsent, by abort or by the cancel button, and
the client SHALL be told why it was not sent. A start that never ends SHALL NOT hold it for ever.
Cancelling SHALL put the message's text back in the composer, unless the user has typed another
message there since.

#### Scenario: AbortReleasesAWaitingPrompt
- **GIVEN** an extension whose `session_start` never ends, and a message held for it
- **WHEN** the client aborts
- **THEN** an error says the message was not sent because it was waiting for the extensions to finish starting, the message never runs, and nothing is echoed as sent

#### Scenario: CancelGivesTheMessageBack
- **GIVEN** a message shown as waiting for extensions to start, and an empty composer
- **WHEN** the user presses cancel
- **THEN** the client sends abort and the message's text is back in the composer

#### Scenario: CancelKeepsANewerDraft
- **GIVEN** a message shown as waiting for extensions to start, and the user has typed another message in the composer
- **WHEN** the user presses cancel
- **THEN** the client sends abort and the composer keeps what the user typed

### Requirement: AQuestionAskedWhileASessionStartsIsShown

A question an extension asks while a new session starts SHALL reach every client of the project
after the snapshot announcing that session, whatever the order in which the binding and the
announcement happen. Questions of the replaced session, cancelled with it, SHALL NOT be shown again.

#### Scenario: ANewSessionsStartQuestionReachesTheClient
- **GIVEN** an extension asking a question in every `session_start`, and the first session's question answered
- **WHEN** the client starts a new session
- **THEN** the new session's question arrives after `session_replaced`, the answered one is not sent again, and once it is answered the client is told the extensions have started

### Requirement: PiProblemsAreShownToTheUser

The problems Pi reports when it builds or replaces a session SHALL be told to the project's clients as notices, each once, and to a client that binds to the project later.

#### Scenario: PiProblemsAreShown
- **GIVEN** an agent directory whose `models.json` Pi reports as invalid
- **WHEN** the server starts and a client connects, then another client connects or the page is reloaded
- **THEN** each is shown the problem once, as Pi's

### Requirement: ALateStartIsLoggedOnce

When extensions finish starting after the session became usable, the server log SHALL say so once, and SHALL list the skills again only when they changed.

#### Scenario: ALateStartIsLoggedOnce
- **GIVEN** an extension whose `session_start` takes four seconds and adds no skill
- **WHEN** the server has started and the extensions have bound
- **THEN** the log has one line for the binding and one list of skills
