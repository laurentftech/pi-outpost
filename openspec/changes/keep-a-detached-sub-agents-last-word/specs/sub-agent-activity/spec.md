## ADDED Requirements

### Requirement: The last word of a sub-agent in a process of its own is kept
A sub-agent whose process ends as soon as its work is done SHALL be said to have finished, with its whole reply in its conversation. Its run SHALL NOT be held back more than two seconds for that when the server does not answer.

#### Scenario: ADetachedSubAgentsLastWordIsKept
- **GIVEN** an extension that runs a sub-agent in a process of its own, and ends that process when the sub-agent is done
- **WHEN** the sub-agent writes its reply and finishes
- **THEN** it is shown as finished, not stopped, and its conversation holds the whole reply
