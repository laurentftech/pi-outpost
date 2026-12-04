# Spec Delta

## ADDED Requirements

### Requirement: UsageRecordedOutsideTheConversationIsCounted

Model usage an extension records in the session outside the conversation's messages, such as a `/btw` answer's, SHALL be added to the session total on the displayed branch, counted by kind and not as turns, and unpriced when it carries no price. It SHALL reach the client as it is recorded and with the snapshot.

#### Scenario: SideQuestionsAreCounted
- **GIVEN** a session in which `/btw` questions are answered by a priced model
- **WHEN** the session's usage is shown, then the page is reloaded, then a new session starts
- **THEN** it includes the side questions' tokens and cost and names them in its breakdown, keeps them after the reload, and the new session starts without them
