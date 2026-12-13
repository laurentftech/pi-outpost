## ADDED Requirements

### Requirement: A sub-agent can be stopped
While a sub-agent works, its row and its conversation SHALL each offer to stop it. Stopping SHALL interrupt it, with the tool call it is on, whether it runs in the server or in a process of its own. Stopping one that has ended SHALL do nothing.

#### Scenario: ASubAgentIsStopped
- **GIVEN** a sub-agent at work
- **WHEN** the user stops it, once or several times
- **THEN** it is interrupted and told as stopped, and can no longer be stopped

### Requirement: A stopped sub-agent is not taken for a finished one
What the extension waits on when it runs a sub-agent SHALL fail when the user stops that sub-agent, saying that the user did.

#### Scenario: AStoppedSubAgentIsNotTakenForAFinishedOne
- **GIVEN** an extension that waits for its sub-agent's work
- **WHEN** the user stops the sub-agent
- **THEN** the extension is told that the user stopped it before it had finished, and not that it completed
