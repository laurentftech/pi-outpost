# bpmn-diagrams Specification

## ADDED Requirements

### Requirement: BpmnStepsKeepTheirData

Changing the type of a step SHALL keep its inputs, outputs, properties and loop, with the ids other parts of the file name them by. The editor SHALL edit a process that has no pool when it is drawn beside one.

#### Scenario: AStepKeepsItsDataWhenItsTypeChanges
- **GIVEN** a step tied to data by its inputs and outputs
- **WHEN** its type is changed and the file saved
- **THEN** every reference to them still leads to them, and undoing the change gives back the file as it was

#### Scenario: AProcessBesideAPoolIsEdited
- **GIVEN** a process drawn without a pool, beside a pool
- **WHEN** one of its steps changes type and another is added after it
- **THEN** both steps and their arrow are saved in that process
