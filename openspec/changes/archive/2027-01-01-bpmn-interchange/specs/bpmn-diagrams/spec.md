# bpmn-diagrams Specification

## ADDED Requirements

### Requirement: BpmnInterchange

Diagrams written by other BPMN tools SHALL be checked, drawn and edited as those of this application are. `bpmn_check` SHALL report as errors only what is wrong in a file. The viewer SHALL draw what it can read of a file and name the rest. Saving a touch-up SHALL leave the file's text as it was wherever nothing was edited, whatever the editor changes on its own as it opens it.

#### Scenario: ReferenceModelsPass
- **WHEN** the 22 reference models of the BPMN Model Interchange Working Group are checked
- **THEN** they pass, but for the two that hold a real defect, which is named

#### Scenario: DataIsDrawnByItsReference
- **WHEN** a data object has no shape and the reference to it has one
- **THEN** the check reports nothing, and a reference without a shape is still an error

#### Scenario: ACalledProcessMayBeDrawnOrNot
- **WHEN** a process called by a call activity is drawn inside it, expanded, or not drawn at all
- **THEN** the check reports neither an overlap nor a missing shape

#### Scenario: AnotherEncodingIsReadOrSaid
- **WHEN** a file declares another encoding than UTF-8
- **THEN** the check reports nothing if every character was read, and otherwise asks for the file to be saved as UTF-8

#### Scenario: UnreadPartsAreSaidAndKept
- **GIVEN** a file that refers to something it does not hold
- **WHEN** it is opened, touched up and saved
- **THEN** it is drawn, the viewer names what could not be read, and that reference is still in the file

#### Scenario: AMisreadFileIsNotTouchedUp
- **WHEN** characters of a file were lost because it is not UTF-8
- **THEN** it is drawn, the viewer says so, and no touch-up is offered

#### Scenario: DiagramsOfOtherToolsAreEdited
- **WHEN** a shape is moved, or steps are renamed, added, changed and deleted, in any of the reference models, and it is saved
- **THEN** the file keeps its own text and extensions for everything else, and opens again with the edits
