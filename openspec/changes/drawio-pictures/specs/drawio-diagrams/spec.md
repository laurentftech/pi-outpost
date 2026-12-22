# drawio-diagrams

## ADDED Requirements

### Requirement: DrawioTouchUpPictures

In touch-up, the reader SHALL be able to add pictures by pasting one, by dropping files on the diagram, or from the bar. A dropped picture SHALL be centred where it is dropped, any other in the middle of what is shown. Each SHALL be scaled down to 800 pixels at most, embedded in the file in the form draw.io writes, and removed by one undo. What cannot be read as a picture SHALL be refused, saying so.

#### Scenario: APictureIsDroppedOnTheDiagram
- **WHEN** the reader drops a picture file on the diagram in touch-up and saves
- **THEN** the picture is centred where it was dropped, the file holds it embedded, and one undo would have removed it

#### Scenario: APictureIsPastedOnTheDiagram
- **WHEN** the reader pastes a copied picture twice
- **THEN** both are shown, the second beside the first, and the one selected is deleted or moved like a shape

#### Scenario: APictureIsInsertedFromTheBar
- **WHEN** the reader chooses a 3000-pixel photo and an SVG file in the bar's dialog
- **THEN** both are placed, the photo 800 pixels wide in the file

### Requirement: DrawioTouchUpOrder

In touch-up, the reader SHALL be able to send the selection behind everything else or bring it in front.

#### Scenario: APictureIsSentToTheBack
- **GIVEN** a picture covering a box
- **WHEN** the reader sends it to the back, then brings it to the front
- **THEN** the saved file holds it before the box, then after it

### Requirement: DrawioFigureAdditions

A structured document's figure, whose touch-up reads back only places, SHALL take no addition.

#### Scenario: AFigureTakesNoAddition
- **WHEN** a structured document's figure is touched up
- **THEN** its frame is told not to take additions

### Requirement: DrawioTouchUpCopies

In touch-up, the reader SHALL be able to copy, cut, paste and duplicate the selected shapes, with the wires that join two of them. A copy SHALL land beside what it copies, under ids of its own. The copied text SHALL be the one draw.io reads and writes. Pasting anything else SHALL change nothing and say what can be pasted. While a label is typed, these keys SHALL be the label's.

#### Scenario: ShapesAreCopiedAndPasted
- **GIVEN** two boxes joined by a wire, both selected
- **WHEN** the reader copies them, pastes twice and saves
- **THEN** the file holds two more of each box and of the wire, each copy a step further, every id unique and every wire on its shapes

#### Scenario: AShapeIsDuplicatedOrCut
- **WHEN** the reader duplicates a box, then cuts and pastes the copy
- **THEN** the page holds the box and one copy

#### Scenario: ShapesPastedFromDrawio
- **WHEN** the reader pastes shapes copied in draw.io, then a plain text
- **THEN** the shapes are added, and the text is refused with what can be pasted

### Requirement: DrawioDropsAreContained

A file dropped on a diagram SHALL never be opened by the browser in its place or in a new tab.

#### Scenario: ADropOutsideTouchUpOpensNothing
- **WHEN** a picture file is dropped on a diagram that is not being touched up
- **THEN** no tab opens, and the diagram and its file are unchanged

### Requirement: DrawioFileSize

The file viewer SHALL open and save a `.drawio` or `.dio` file up to 16 MB, and refuse a larger one saying to shrink or remove pictures.

#### Scenario: AFileWithPicturesOpensAndSaves
- **WHEN** a diagram holding more than 1 MB of pictures is saved, and opened again
- **THEN** both succeed, and it can be touched up again

### Requirement: DrawioPicturesHiddenFromTheAgent

The agent's `read` of a draw.io file SHALL show a marker, `diagram-picture:N`, in place of each picture embedded in an uncompressed page, with an inventory naming its cell. Its `write` and `edit` SHALL put the pictures back; a marker naming no picture SHALL be refused, and nothing written.

#### Scenario: TheAgentReadsADiagramWithPictures
- **WHEN** the agent reads a diagram holding a picture
- **THEN** it receives the marker and the rest of the file, and none of the picture's data

#### Scenario: TheAgentEditsADiagramWithPictures
- **WHEN** the agent edits or rewrites that diagram, keeping the marker
- **THEN** the file on disk holds the picture unchanged; with a marker naming none, the write is refused and the file is as it was
