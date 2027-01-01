# bpmn-diagrams Specification

## Purpose
pi-outpost displays BPMN 2.0 files with the official browser viewer and lets its agent produce complete `.bpmn` files guided by a bundled skill and checked with `bpmn_check`.

## Requirements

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

### Requirement: BpmnCheckLayout

`bpmn_check` SHALL report as errors the layout defects a reader sees as broken, naming the elements and their positions, and SHALL NOT report shapes that share space by design.

#### Scenario: ShapesOnOneAnotherAreErrors
- **WHEN** two unrelated shapes of a plane overlap or touch
- **THEN** an error names both and the space each covers

#### Scenario: NestedShapesAreNotOverlaps
- **WHEN** shapes are in a pool, a lane or an expanded sub-process, are attached to a host, or belong to a collapsed sub-process
- **THEN** no overlap is reported between them and what holds them

#### Scenario: DetachedArrowsAreErrors
- **WHEN** a flow's edge has no length, or starts or ends away from the drawn outline of its source or target, the empty corner of a gateway or event included
- **THEN** an error names the flow, the end concerned, the distance and the points where it may attach

#### Scenario: ArrowsAcrossTheirOwnShapeAreErrors
- **WHEN** a flow's edge crosses its source or target, or runs along its side, instead of meeting it at one point
- **THEN** an error names the flow and the shape

### Requirement: BpmnCheckMeaning

`bpmn_check` SHALL report undeclared XML prefixes as errors and decisions that cannot be read or never vary as warnings. A report without errors SHALL say that the structure is valid and that the process itself was not judged.

#### Scenario: UndeclaredPrefixesAreErrors
- **WHEN** an element or attribute uses a prefix the file never declares
- **THEN** an error names the prefix and the declaration to add

#### Scenario: MeaninglessDecisionsAreWarnings
- **WHEN** a condition is constant, or a branch of an exclusive or inclusive gateway has no name and is not the default
- **THEN** a warning names the flow and the file still passes

### Requirement: BpmnCheckGivesThePicture

After a check without errors, the report SHALL give the exact Markdown picture line that draws the file in the reply, wherever the reply can draw it.

#### Scenario: ACleanCheckGivesThePicture
- **WHEN** a workspace file passes the check
- **THEN** the report contains its picture line, and contains none for a file outside the workspace or a client that does not draw it

### Requirement: BpmnTouchUp

The file viewer and the full-size view SHALL offer a touch-up mode on a `.bpmn` diagram, with the controls of the draw.io touch-up except the wire style. In it, the reader can move and resize shapes, bend, re-attach and draw arrows, edit a name in place, delete the selection, and undo or redo. It SHALL also offer the rest of a modeller, as `BpmnEditing` requires. Outside touch-up mode, and on an unsaved draft, the diagram SHALL stay read-only.

#### Scenario: BpmnTouchUpBarIsTheDrawioOne
- **WHEN** the reader touches up a `.bpmn` diagram
- **THEN** the bar offers save, undo, redo, remove bends and done, in the draw.io order, each disabled while it has nothing to do

#### Scenario: BpmnShapesMoveAndArrowsFollow
- **WHEN** the reader moves a shape and saves
- **THEN** the file holds the shape at its new place, its arrows still attached, and `bpmn_check` finds no error

#### Scenario: AnArrowIsReattached
- **WHEN** the reader drags an arrow's end from one step onto another and saves
- **THEN** the sequence flow targets the new step under the same id

#### Scenario: ABpmnLabelIsEditedInPlace
- **WHEN** the reader double-clicks a step, types a name and clicks elsewhere
- **THEN** the saved file holds the name as text, markup characters included

#### Scenario: AnArrowIsDrawn
- **WHEN** the reader drags the connect handle of a step onto another and saves
- **THEN** the file holds a sequence flow between them, with its drawing

#### Scenario: TheSelectionIsDeleted
- **WHEN** the reader deletes a step that stood alone between two others, and saves
- **THEN** the step and its drawing are gone, its neighbours are joined, and the file has no dangling reference

#### Scenario: UndoRestoresTheBpmnDiagram
- **WHEN** the reader undoes a touch-up
- **THEN** the diagram is as it was before it, and nothing is left to save

#### Scenario: TheBendsOfArrowsAreRemoved
- **GIVEN** an arrow with needless bends between two level ends, and nothing selected
- **WHEN** the reader chooses remove bends
- **THEN** the arrow is straight, one undo puts its bends back, and saving writes it without them

#### Scenario: ReadingBpmnIsReadOnly
- **WHEN** the diagram is shown outside touch-up mode, or beside its editor in split mode
- **THEN** clicking or dragging on it changes nothing, and split mode offers no touch-up

#### Scenario: BpmnEscapeCancelsTheGestureFirst
- **WHEN** the reader presses Escape while typing a name or dragging
- **THEN** that typing or drag alone is cancelled, and a further Escape leaves the touch-up

### Requirement: BpmnEditing

The touch-up SHALL be able to build a process and not only adjust one: add events, steps, gateways, data, groups, pools and lanes, change an element's type, and copy and paste. It SHALL give access to the documentation, flow conditions, timers and the names of messages, signals, errors and escalations, offering each only where BPMN allows it. It SHALL start a diagram from an empty file. It SHALL work in the embedded widget as in the application.

#### Scenario: AStepIsAdded
- **WHEN** the reader drags a task from the palette, names it, appends an end event to it and saves
- **THEN** the file holds both, drawn and joined by a flow, and every line it had before

#### Scenario: AStepChangesType
- **WHEN** the reader changes a task into a user task
- **THEN** the file holds a user task with the same id, name and arrows, and one undo turns it back

#### Scenario: APoolAndLanesAreDrawn
- **WHEN** the reader puts a pool around a process, divides it into lanes, saves, then moves a step to the other lane and saves
- **THEN** the pool refers to the process, and each step is listed in the lane it is drawn in

#### Scenario: DetailsTheDrawingDoesNotShow
- **WHEN** the reader writes documentation, a flow's condition, a timer's duration and a message's name in the details
- **THEN** the file holds each as BPMN defines it, one undo takes each back, and no condition is offered on a flow leaving an event

#### Scenario: AnEmptyBpmnFileStartsADiagram
- **WHEN** the reader touches up an empty `.bpmn` file
- **THEN** it offers a start event to build from, and the file stays empty until it is saved

#### Scenario: StepsAreCopied
- **WHEN** the reader copies a step and pastes it
- **THEN** the file holds both, under different ids

#### Scenario: EscapeClosesAMenuFirst
- **WHEN** the reader presses Escape with a menu or the search open, or a shape on its way from the palette
- **THEN** that alone ends, and a further Escape leaves the touch-up

#### Scenario: TheEmbeddedWidgetEditsToo
- **WHEN** the reader touches up a diagram in the embedded widget
- **THEN** the palette is laid out with its icons, shapes are added by dragging, and the type menu stays over the drawing and changes a type

### Requirement: BpmnFollowsTheTheme

A BPMN diagram and its editor SHALL follow the application's light or dark theme, and a change of theme SHALL leave the drawing and unsaved edits as they are. An exported SVG SHALL be the same in both themes.

#### Scenario: BpmnIsDrawnDark
- **WHEN** a `.bpmn` diagram is shown, or touched up, in the dark theme
- **THEN** its ground and fills are dark and its ink light, as are the palette, the type menu and the details, and the downloaded SVG is the one of the light theme

#### Scenario: BpmnIsReadableInBothThemes
- **WHEN** the reader edits a diagram in either theme
- **THEN** names, details, examples in empty fields, tooltips, menus and search results have a contrast of at least 4.5 to 1, a shape's pad is beside it, and Ctrl+F opens the diagram's search alone

#### Scenario: AThemeChangeKeepsTheEdits
- **GIVEN** a touch-up with unsaved edits
- **WHEN** the theme changes
- **THEN** the drawing takes the new theme with the edits, and they can still be undone and saved

### Requirement: BpmnTouchUpSaving

Saving a touch-up SHALL keep the file's text wherever the touch-up changed nothing, comments and line ends included. When the file has comments and had to be written anew instead, it SHALL say so. It SHALL refuse to overwrite a file changed on disk since the touch-up began, and say so. Leaving with unsaved edits SHALL ask before discarding them.

#### Scenario: BpmnSavingKeepsTheRestOfTheFile
- **GIVEN** a file with comments and tags laid out over several lines
- **WHEN** the reader touches it up and saves, once or several times
- **THEN** only the lines of what was touched differ

#### Scenario: BpmnFileChangedOnDiskIsNotOverwritten
- **GIVEN** a touch-up with unsaved edits
- **WHEN** the file is changed on disk and the reader saves
- **THEN** the save is refused with a conflict the reader can see, and the file on disk is unchanged

#### Scenario: UnsavedBpmnTouchUpIsNotLostSilently
- **WHEN** the reader leaves the touch-up, or closes the view, with unsaved edits
- **THEN** they are asked whether to discard them, and nothing is discarded unless they agree

#### Scenario: LostCommentsAreSaid
- **WHEN** a save could not keep the file's comments
- **THEN** the bar says so, until a save that keeps them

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
