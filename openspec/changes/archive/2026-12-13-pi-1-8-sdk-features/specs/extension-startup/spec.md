# Spec Delta

## ADDED Requirements

### Requirement: PiProblemsAreShownToTheUser

The problems Pi reports when it builds or replaces a session SHALL be told to the project's clients as notices, each once, and to a client that binds to the project later.

#### Scenario: PiProblemsAreShown
- **GIVEN** an agent directory whose `models.json` Pi reports as invalid
- **WHEN** the server starts and a client connects, then another client connects or the page is reloaded
- **THEN** each is shown the problem once, as Pi's
