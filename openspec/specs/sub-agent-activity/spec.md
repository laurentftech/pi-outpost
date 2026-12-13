# sub-agent-activity Specification

## Purpose
What the sub-agents an extension runs in the server are doing is shown while they work: each one above the message box, and its conversation, read live, without a word from the extension.

## Requirements

### Requirement: Sub-agents at work are shown
While sub-agents that an extension runs in the server are at work, the client SHALL show each one above the message box, background runs included: its name when it has one, what it was asked, the call it last made, how many it has made, the size of its context when known, and the time it has run. A client that connects while they work SHALL be shown the same.

#### Scenario: SubAgentsAtWorkAreShown
- **GIVEN** an extension that starts a sub-agent and does not wait for it
- **WHEN** the sub-agent runs a tool
- **THEN** every client of that conversation is told its name, its task, the tool and its subject, and the count of calls
- **AND** it is shown without opening anything

#### Scenario: ASubAgentIsListedInItsOwnConversation
- **GIVEN** two conversations open on one project
- **WHEN** one of them starts a sub-agent
- **THEN** it is listed in that conversation and not in the other

#### Scenario: ASubAgentsEndIsTold
- **WHEN** a sub-agent finishes, fails, is stopped, or is disposed of while it runs
- **THEN** it is no longer shown as running, and is said to have finished, failed or stopped

### Requirement: Finished sub-agents do not take the room of the running ones
Finished sub-agents SHALL be folded into a count that can be unfolded, the last twenty of them at most. When none runs, the user SHALL be able to put the list away; a new sub-agent SHALL bring it back. A new conversation SHALL start without any.

#### Scenario: FinishedSubAgentsAreFolded
- **GIVEN** sub-agents that have all finished
- **THEN** only their count is shown, until it is unfolded
- **WHEN** the user puts the list away, and another sub-agent starts
- **THEN** the list is gone, then back

### Requirement: A sub-agent's conversation can be read as it goes
The user SHALL be able to open a sub-agent's conversation beside their own: its prompt, its tool calls with their output, and its replies while they are written. It SHALL be read-only, and SHALL stay readable after the sub-agent has ended. It SHALL be sent only to clients that opened it. Earlier messages left out SHALL be counted.

#### Scenario: ASubAgentsConversationIsReadLive
- **GIVEN** a sub-agent at work
- **WHEN** the user opens its conversation
- **THEN** its messages so far are shown, and what it writes next appears as it is written
- **AND** nothing there lets the user change it
- **WHEN** the sub-agent has ended and its extension has disposed of it
- **THEN** its whole reply is still there to be read

#### Scenario: AnOpenConversationSurvivesAReconnection
- **GIVEN** a sub-agent's conversation open in a client
- **WHEN** the connection drops and comes back
- **THEN** the conversation is shown again and goes on being updated

### Requirement: A notice leads to its sub-agent's conversation
An extension's message whose details name the transcript of a listed sub-agent SHALL offer to open that sub-agent's conversation, and SHALL be drawn without the transcript's path. The path SHALL remain in the details the user can unfold. When the sub-agent is no longer listed, there SHALL be no such offer.

#### Scenario: ANoticeOpensItsSubAgentsConversation
- **GIVEN** a background sub-agent that has ended, and its extension's notice naming its transcript
- **THEN** the notice shows no path, and offers to open the conversation
- **WHEN** the user takes the offer
- **THEN** that sub-agent's conversation opens, and not another's
- **AND** a notice naming a transcript of no listed sub-agent is drawn as its extension draws it
