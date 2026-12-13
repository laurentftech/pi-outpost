# Spec Delta

## ADDED Requirements

### Requirement: AReconnectionKeepsItsWorkspace

A client whose connection drops SHALL, on reconnecting, be bound to the workspace it was last bound
to, side sessions included, without passing through another. If that workspace is no longer open, or
the server is locked to one, it SHALL be bound as a new client is. Reconnecting SHALL open no project.

#### Scenario: AReconnectingClientKeepsItsWorkspace
- **GIVEN** a client showing a project other than the default one, or a side session
- **WHEN** its connection drops and it reconnects
- **THEN** its first snapshot is of that workspace, in the same conversation

#### Scenario: AClosedWorkspaceIsNotResumed
- **GIVEN** a client that was showing a workspace closed since
- **WHEN** it reconnects
- **THEN** it is bound to the default project, and no project is opened

### Requirement: ActivityIsCurrentAfterATurn

Once a turn has ended, every client SHALL be told the workspace's activity without its runtime counted
as running.

#### Scenario: AnEndedTurnIsNotShownAsWorking
- **GIVEN** a client on another project, shown this one as working
- **WHEN** the turn ends
- **THEN** that client is told it is no longer working
