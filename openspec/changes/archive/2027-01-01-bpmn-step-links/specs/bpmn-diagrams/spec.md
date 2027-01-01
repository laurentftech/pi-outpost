# bpmn-diagrams Specification

## ADDED Requirements

### Requirement: BpmnInspection

Outside a touch-up, choosing an element of a diagram SHALL show what it holds and its drawing does not: documentation, condition, timer, and the names of messages, signals, errors and escalations. It SHALL be text to read, with nothing to fill in, and SHALL NOT change the file.

#### Scenario: AStepIsReadWithoutATouchUp
- **WHEN** the reader clicks a step of a diagram shown for reading
- **THEN** the step stands out, its details are shown as text, markup characters included, the file is unchanged, and a touch-up begun then has that step selected

### Requirement: BpmnStepLinks

A link to a `.bpmn` file followed by `#` and the id of an element SHALL open the diagram with that element standing out from the others, by more than its colour, and in view. Following it SHALL NOT change the file nor what is exported from it. When the diagram has no such element, the viewer SHALL say so.

#### Scenario: ALinkLeadsToAStep
- **GIVEN** a requirement in a structured table, with a location naming a step of a process
- **WHEN** the reader follows it
- **THEN** the process opens with that step alone standing out and its details shown, also when the file was already open on another

#### Scenario: ALinkedStepIsSelectedInATouchUp
- **WHEN** the reader touches up a diagram opened by such a link
- **THEN** the step is selected, and can be changed at once

#### Scenario: ALinkToAMissingStepIsSaid
- **WHEN** the link names a step the diagram does not have
- **THEN** the diagram is drawn, and the viewer names the missing step
