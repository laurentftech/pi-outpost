## ADDED Requirements

### Requirement: A notice leads to its sub-agent's conversation
An extension's message whose details name the transcript of a listed sub-agent SHALL offer to open that sub-agent's conversation, and SHALL be drawn without the transcript's path. The path SHALL remain in the details the user can unfold. When the sub-agent is no longer listed, there SHALL be no such offer.

#### Scenario: ANoticeOpensItsSubAgentsConversation
- **GIVEN** a background sub-agent that has ended, and its extension's notice naming its transcript
- **THEN** the notice shows no path, and offers to open the conversation
- **WHEN** the user takes the offer
- **THEN** that sub-agent's conversation opens, and not another's
- **AND** a notice naming a transcript of no listed sub-agent is drawn as its extension draws it
