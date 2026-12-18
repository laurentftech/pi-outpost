# bpmn-diagrams Specification

## Purpose

pi-outpost displays BPMN 2.0 files with the official browser viewer and lets its agent produce complete `.bpmn` files guided by a bundled skill and checked with `bpmn_check`.

## ADDED Requirements

### Requirement: BpmnViewing

The file viewer SHALL render a `.bpmn` file with `bpmn-js`, offer rendered, split and source modes, redraw a split-mode draft and follow a file saved elsewhere. A file it cannot read SHALL say why and show its source.

#### Scenario: ABpmnFileIsDrawn
- **WHEN** a `.bpmn` file is opened
- **THEN** its diagram is drawn, and the source and split modes are offered

#### Scenario: TheDraftIsDrawnBesideIt
- **WHEN** the file is edited in split mode
- **THEN** the rendering follows the draft without reloading the application

#### Scenario: AnUnreadableDiagramSaysWhy
- **WHEN** the file is not BPMN the viewer can read
- **THEN** the viewer says so and shows the source rather than an empty canvas

#### Scenario: TheDiagramFollowsTheFile
- **WHEN** the file is saved by the agent or another application
- **THEN** the rendering shows the saved diagram, not a late result for an older version

### Requirement: BpmnViewerSafety

BPMN content SHALL remain inert: labels SHALL be text, not executable markup, and displaying a diagram SHALL NOT make a request to a host named by its content.

#### Scenario: DiagramContentStaysInert
- **GIVEN** a diagram whose labels contain HTML, script-like text and an external URL
- **WHEN** it is displayed
- **THEN** no script runs, no external request is made and the label remains readable as text

### Requirement: BpmnInTheConversation

A workspace `.bpmn` referenced as a picture SHALL be drawn in the reply. A missing or unreadable reference SHALL name the file and the problem. A conversation export SHALL carry a link to the file rather than a broken picture.

#### Scenario: AReferencedDiagramIsDrawnInTheReply
- **WHEN** a reply contains `![order process](./order.bpmn)` and the file exists
- **THEN** the BPMN diagram is drawn in the reply

#### Scenario: AMissingDiagramSaysSo
- **WHEN** a reply references a `.bpmn` file that does not exist or cannot be read
- **THEN** the reply names the file and why it cannot be shown, with no broken picture

#### Scenario: AnExportCarriesALink
- **WHEN** a conversation or Markdown document referencing a `.bpmn` file is exported to HTML or Word
- **THEN** the export shows a link naming the file and no broken picture

### Requirement: BpmnDiagramControls

Wherever a `.bpmn` diagram is drawn, it SHALL offer full-size display, SVG download and original `.bpmn` download. A reply SHALL also offer to open the file in the file viewer.

#### Scenario: DiagramControlsAreAvailable
- **WHEN** the reader uses the diagram controls
- **THEN** the full-size view opens, the shown diagram downloads as SVG, the original XML downloads as `.bpmn`, and a reply can open its file

### Requirement: BpmnCheck

The agent SHALL have a confined tool that reads a `.bpmn` file and reports malformed BPMN, duplicate ids, unresolved references, missing display layout and unusable DI geometry, naming the elements involved. A clean file SHALL pass with its contents counted.

#### Scenario: TheCheckerReportsDefects
- **WHEN** a diagram has malformed XML, a duplicate id, an unresolved flow or DI reference, or invalid bounds or waypoints
- **THEN** each defect is reported as an error naming the element, and the diagram is not called valid

#### Scenario: TheCheckerRequiresDisplayableLayout
- **WHEN** semantic BPMN has no `BPMNDiagram`, no plane, or a flow element without its DI shape or edge
- **THEN** the check explains what display information is missing

#### Scenario: ACleanDiagramPasses
- **WHEN** a diagram has valid semantics and complete display layout
- **THEN** the check says so and counts its processes, flow nodes, sequence flows and diagrams

#### Scenario: TheCheckerStaysInTheSandbox
- **WHEN** the path is outside the read zone, the file is missing, too large or not BPMN XML
- **THEN** the check refuses with the reason and reads nothing outside the zone

### Requirement: BpmnShownByTheAgent

The agent's BPMN guidance SHALL tell it to write semantics and display layout, run `bpmn_check` after writing, fix every error and reference the checked `.bpmn` file as a picture in its reply.

#### Scenario: TheGuidanceAsksToShowTheDiagram
- **WHEN** the agent's BPMN skill and the check tool's guidance are read
- **THEN** both require the checked `.bpmn` file to be referenced as a picture in the reply
