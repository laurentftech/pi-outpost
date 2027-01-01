## ADDED Requirements

### Requirement: ALateStartIsLoggedOnce

When extensions finish starting after the session became usable, the server log SHALL say so once, and SHALL list the skills again only when they changed.

#### Scenario: ALateStartIsLoggedOnce
- **GIVEN** an extension whose `session_start` takes four seconds and adds no skill
- **WHEN** the server has started and the extensions have bound
- **THEN** the log has one line for the binding and one list of skills
