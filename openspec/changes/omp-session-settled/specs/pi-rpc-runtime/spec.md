## ADDED Requirements

### Requirement: AnOmpTurnEndsWhenItsSessionSettles

A child that answers `get_tree`, and so is driven as Pi, SHALL have a running turn ended by
`session_settled` as it is by `agent_settled`, exactly once. A current oh-my-pi names that moment
`session_settled` and never sends `agent_settled`; without this, its turns never end in the
interface.

#### Scenario: ATreeServingOmpEndsItsTurnWhenTheSessionSettles
- **GIVEN** a child that answers `get_tree` and ends a prompt with `agent_end`, `prompt_result` and `session_settled`, and no `agent_settled`
- **WHEN** a prompt runs
- **THEN** the turn ends, the runtime reports it is no longer streaming, and the turn ends only once
