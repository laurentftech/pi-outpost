# bpmn-diagrams Specification

## ADDED Requirements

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
