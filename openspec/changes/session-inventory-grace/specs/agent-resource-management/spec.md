# Spec Delta

## MODIFIED Requirements

### Requirement: AResourceInventoryDoesNotHoldStartup

Starting a project, and replacing its session (a new session, a switch to a saved one), SHALL NOT wait for its resource inventory longer than a short grace. When the inventory lands after the project's clients were greeted or sent the new session, the server SHALL send it to them as an inventory message. An inventory that takes longer than two seconds SHALL be logged with its duration and the number of repositories it went through.

#### Scenario: ASlowInventoryDoesNotHoldStartup
- **GIVEN** a skill whose repository git answers about only after ten seconds
- **WHEN** the server starts and a client connects
- **THEN** the client is greeted while that question is still pending, and the inventory listing the repository arrives afterwards

#### Scenario: ASlowInventoryDoesNotHoldTheSession
- **GIVEN** a resource inventory that takes eight seconds
- **WHEN** a client asks for a new session
- **THEN** the new session is sent well before the inventory lands, the inventory follows as its own message, and the log says how long it took
