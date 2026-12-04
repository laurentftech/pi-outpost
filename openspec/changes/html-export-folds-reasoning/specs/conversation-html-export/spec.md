# Spec Delta

## ADDED Requirements

### Requirement: ReasoningIsFoldedNotDropped

Each block of the agent's reasoning SHALL be in the exported document, folded so that no script is needed to open it, with its length in words on the fold. The answer beside it SHALL be shown unfolded.

#### Scenario: ReasoningFoldsWithoutScript
- **GIVEN** a reply made of reasoning and an answer, exported from the running app, and the file opened with JavaScript disabled and no network
- **WHEN** the reader looks at the reply, then opens its reasoning
- **THEN** the answer is shown, the reasoning is folded with its length in words, and once opened its text is shown
