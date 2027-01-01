# diagram-arrange Specification

## Purpose

pi-outpost rewrites the layout of a draw.io or BPMN diagram the agent has written, so that the agent does not have to compute coordinates it cannot see.

## ADDED Requirements

### Requirement: ArrangeKeepsTheAuthorsWork

`diagram_arrange` SHALL change positions, connector routes and connector attachment only. Labels, shape styles, ids, links, other pages and the BPMN process SHALL stay as written, and a file SHALL be rewritten only when its layout has fewer defects than before.

#### Scenario: OnlyTheLayoutChanges
- **WHEN** a draw.io file with several pages, reused ids, wrapped cells and HTML labels is arranged
- **THEN** every cell keeps its id, label, parent and links, every shape its style, and a page without defects its exact text

#### Scenario: TheProcessIsKeptToTheByte
- **WHEN** a BPMN file with comments and vendor extensions is arranged
- **THEN** every byte outside its `BPMNDiagram` is unchanged

#### Scenario: AGoodDiagramIsLeftAlone
- **WHEN** a diagram has no defect
- **THEN** the file is not written and the tool says so

#### Scenario: NothingWorseIsWritten
- **WHEN** no arrangement has fewer defects than the file
- **THEN** the file is not written

### Requirement: ArrangeRepairsBeforeItMoves

In automatic mode the tool SHALL first repair connectors without moving shapes far, and SHALL lay the shapes out again only when serious defects remain.

#### Scenario: ConnectorsAreRepairedInPlace
- **WHEN** a diagram's only defects are in how its connectors meet its shapes
- **THEN** they are repaired and the shapes stay in their arrangement

#### Scenario: AMessIsLaidOutAgain
- **WHEN** shapes overlap or pile up and connectors run through them
- **THEN** the shapes are placed as a flow, without overlap, and connectors cross no shape they do not join

#### Scenario: TheReadingDirectionIsKept
- **WHEN** most connectors of a diagram laid out again went down, or went right
- **THEN** the new layout goes the same way, unless the call names a direction

#### Scenario: UnsupportedStructuresAreNotLaidOut
- **WHEN** a draw.io page has shapes on a zone that is not their container, or a BPMN file has pools, lanes or groups
- **THEN** shapes are not placed again and the report says why

### Requirement: ArrangeDrawsABpmnProcess

A BPMN process without a complete `BPMNDiagram` SHALL be given one.

#### Scenario: AProcessWithoutADiagramIsDrawn
- **WHEN** a file holds only a process, with decisions, a loop and a boundary event
- **THEN** it gains a diagram that `bpmn_check` accepts, with a shape or an edge for every element

### Requirement: ArrangeIsConfined

The tool SHALL write only an existing `.drawio`, `.dio` or `.bpmn` file inside the writable zone, and SHALL NOT be offered where writing is not.

#### Scenario: TheToolStaysInTheWritableZone
- **WHEN** the path is outside the writable zone, of another kind, missing, too large or unreadable, or the sandbox is read-only
- **THEN** nothing is written and the reason is given, or the tool is absent

#### Scenario: AWriteInTheSameMessageLandsFirst
- **WHEN** a write or another arrangement of the same file is in flight
- **THEN** the tool waits for it, and a check sent after it reports on the arranged file

### Requirement: TheAgentIsToldToArrange

The skills SHALL tell the agent to arrange a diagram rather than compute its coordinates again, and the tool's report SHALL give what remains to fix and the picture line that shows the file.

#### Scenario: TheAgentArrangesAndShows
- **WHEN** the agent arranges a rough diagram
- **THEN** the report says what was done, lists the remaining defects and gives the picture line, and the conversation draws the arranged file
