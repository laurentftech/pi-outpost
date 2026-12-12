## MODIFIED Requirements

### Requirement: Work Plan view and inspection
The system SHALL provide a persistent or readily accessible Work Plan view alongside the conversation. It SHALL make task status, hierarchy, current focus, and aggregate progress understandable without reading the transcript. A task that stopped SHALL show its reason in the overview. The header SHALL carry the control that opens and closes the view, with the plan's progress. Selecting a task SHALL reveal its description, children, dependencies, reason, resources, and associated activity or outputs when available.

#### Scenario: Readable overview
- **WHEN** a session has completed, active, blocked, and review tasks
- **THEN** the overview makes every state and the current focus distinguishable

#### Scenario: Preview a collapsed plan
- **GIVEN** the Work Plan detail panel is collapsed
- **WHEN** the user hovers or focuses its progress control
- **THEN** a compact summary shows task lines and completion boxes, and selecting the control opens the full detail panel

#### Scenario: Toggle the panel from the header
- **WHEN** the user activates the header's plan control
- **THEN** the panel opens or closes, and the control says whether it is open

#### Scenario: See why a task stopped without opening it
- **GIVEN** a blocked task or one that needs review, recorded with a reason
- **WHEN** the overview is displayed
- **THEN** the reason is shown with the task

#### Scenario: Reach the plan behind an open file
- **GIVEN** an open file that covers the conversation and its panel
- **WHEN** the user activates the header's plan control
- **THEN** the conversation and the plan's panel come forward, and the file stays open

#### Scenario: Navigate a resource
- **GIVEN** a task references a resource the system can resolve
- **WHEN** the user selects that resource
- **THEN** the system navigates to it using the existing applicable UI
