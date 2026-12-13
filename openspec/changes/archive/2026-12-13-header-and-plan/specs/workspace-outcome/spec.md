## ADDED Requirements

### Requirement: The outcome is read with the plan
The Outcome view SHALL be part of the Work Plan panel: the plan's tasks, then the recorded
verification, then the changed files. The tasks SHALL appear once, as the plan itself. The panel SHALL
be reachable without a plan, and SHALL open by itself only when the session has one. The outcome
SHALL be requested only while the panel is shown.

#### Scenario: One panel for the plan and what came of it
- **GIVEN** a session with a plan, recorded checks and changed files
- **WHEN** its Work Plan panel is displayed
- **THEN** the tasks, the checks and the changed files are in that panel, each task listed once

#### Scenario: Review without a plan
- **GIVEN** a session with no plan
- **WHEN** the user opens the panel from the header
- **THEN** it says that no plan is recorded and shows the changed files

#### Scenario: Review readiness shows on the plan
- **GIVEN** a project that is ready for review
- **WHEN** the panel is closed
- **THEN** the control that opens it says so, on a wide screen and on a phone

## MODIFIED Requirements

### Requirement: Source navigation
When an Outcome entry has a target that Pi-Outpost can safely resolve, the view SHALL offer navigation to the existing source detail: a Work Plan task, a workspace file or its available diff, or a supported evidence resource. Navigation SHALL reuse the workspace path confinement and external-link safety rules of the corresponding existing surface. Entries without a supported target SHALL remain readable without presenting a non-functional control.

#### Scenario: Open a task from Outcome
- **GIVEN** the panel showing a plan and what came of it
- **WHEN** the user activates a task
- **THEN** that task is selected in the same panel and its recorded details are visible

#### Scenario: Open a changed file from Outcome
- **GIVEN** a changed-file entry with an available working-tree diff
- **WHEN** the user activates it
- **THEN** the existing file view opens for that path with its diff visible

#### Scenario: Unsupported evidence reference remains legible
- **GIVEN** an evidence entry whose reference scheme has no registered navigator
- **WHEN** the Outcome is displayed
- **THEN** its summary and reference remain visible
- **AND** the reference is not presented as an actionable navigation control
