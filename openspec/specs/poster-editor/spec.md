# poster-editor Specification

## Purpose
Retouching a poster where it is shown — in Claude Desktop, pi-outpost or Open WebUI — without leaving the conversation or the workspace: correcting texts, moving and styling elements, then saving or exporting.

## Requirements

### Requirement: EditorShowsTheWholePage

The editor SHALL open a poster with its whole page in view, drawn with the poster's own markup and stylesheet — colours set through CSS variables included — and SHALL offer zoom in, zoom out and fit, and moving around a page larger than the view by scrolling.

#### Scenario: ThePageFitsWhenOpened
- **WHEN** a poster is opened in the editor
- **THEN** the whole page is visible, its colours and borders as the stylesheet says

#### Scenario: TheBottomOfAZoomedPageIsReachable
- **GIVEN** a poster zoomed in beyond the view
- **WHEN** the reader scrolls
- **THEN** the page moves, and its bottom comes into view

### Requirement: TextIsCorrectedInPlace

Double-clicking a text SHALL let the reader rewrite it where it is; the text SHALL rewrap within its element, and the layout around it SHALL follow.

#### Scenario: ALongerTextRewraps
- **WHEN** the reader rewrites a card's title with a longer sentence
- **THEN** the sentence wraps inside the card, and no text overflows the card

### Requirement: ElementsMoveAndRestyle

The reader SHALL be able to drag a selected element to another place without disturbing the layout of the others, and change the selected element's font, size, weight, colour, alignment, background and border; a change SHALL apply to that element only.

#### Scenario: APictogramIsMoved
- **WHEN** the reader drags a selected pictogram
- **THEN** it moves by the distance dragged, and the other elements stay where they were

#### Scenario: AColourChangeTouchesOneElement
- **GIVEN** six cards sharing one class
- **WHEN** the reader changes the background of one card
- **THEN** only that card changes

### Requirement: UndoAndRedo

Every change made in the editor SHALL be undoable and redoable until the poster is closed.

#### Scenario: AnEditIsUndone
- **WHEN** the reader corrects a text and then undoes
- **THEN** the text is as it was

### Requirement: SavingKeepsTheReadersVersion

Where the host saves, saving SHALL record the poster as the editor shows it, against the revision the editor opened, and SHALL say it was saved; the model's next read SHALL return that version.

#### Scenario: TheModelReadsTheTouchUps
- **WHEN** the reader corrects a text and saves
- **THEN** the model's next read of the poster returns the corrected text, marked as changed by the user

### Requirement: AStaleSaveIsRefused

A save SHALL be refused, and the editor SHALL say so, when the poster changed since the editor opened it; nothing SHALL be overwritten unseen.

#### Scenario: TheModelChangedThePosterMeanwhile
- **GIVEN** an editor open on revision 3, and the model has since saved revision 4
- **WHEN** the reader saves
- **THEN** the save is refused with a message naming revision 4, and revision 4 is unchanged

### Requirement: StylePanelGivesWayInline

The style panel SHALL be closed when the editor is shown inline in a conversation and open in full screen, and the reader SHALL be able to open or close it in either.

#### Scenario: InlineThePageHasTheRoom
- **WHEN** a poster is shown inline
- **THEN** the style panel is closed until the reader opens it

### Requirement: EditorFollowsTheHostTheme

The editor's own surfaces SHALL follow the host's light or dark theme, also when the theme changes while it is open; the poster SHALL keep its own colours.

#### Scenario: TheThemeChangesWhileOpen
- **GIVEN** a poster open in a light host
- **WHEN** the host switches to dark
- **THEN** the editor's bar and surroundings turn dark, and the poster's colours do not change

### Requirement: EditorIsVisibleInItsHost

The editor SHALL keep a height of its own inline, so a host that sizes the frame from its content shows it, and SHALL stay clear of host controls drawn over the bottom of the window in full screen.

#### Scenario: InlineTheEditorIsSeen
- **WHEN** a host sizes the editor's frame from the page's own height
- **THEN** the editor is shown at its inline height, not collapsed

#### Scenario: FullScreenLeavesTheReplyBarClear
- **WHEN** the editor is in full screen in Claude Desktop
- **THEN** the bottom of the editor is above Claude's reply bar

### Requirement: EditorIsIsolated

The editor and the poster it shows SHALL run where they can reach neither the host application, its storage nor its credentials, and SHALL make no network request.

#### Scenario: APosterCannotReachTheApplication
- **GIVEN** a poster whose markup carries an event handler attribute
- **WHEN** it is shown in the pi-outpost editor
- **THEN** the handler does not run, and nothing in the frame can read the application's token

### Requirement: ThePageStaysInView

Scrolling or zooming the editor SHALL never leave the page out of view. A page smaller than the visible area SHALL stay wholly inside it; a larger page SHALL never uncover more than a small margin beyond its edges. This SHALL hold for every gesture: scrolling, dragging the page by the hand with the space bar held, and zooming by a pinch or by the wheel with Ctrl or ⌘. The zoom SHALL stay between 10 % and 400 %.

#### Scenario: AFittedPageCannotBeScrolledAway
- **GIVEN** the page fitted to the view
- **WHEN** the person scrolls far in each of the four directions
- **THEN** the whole page stays inside the visible area

#### Scenario: AZoomedPageKeepsTheViewFilled
- **GIVEN** the page zoomed in beyond the view
- **WHEN** the person scrolls far in each of the four directions
- **THEN** no edge of the page comes more than the margin inside the visible area, so no empty desk fills the view

#### Scenario: ThePageDraggedByTheHandStays
- **WHEN** the person holds the space bar and drags the page far in each direction, fitted or zoomed in
- **THEN** a page smaller than the view stays wholly inside it, and a larger one leaves no more than the margin empty

#### Scenario: APinchKeepsThePage
- **WHEN** the person zooms far out, then far in, with the wheel and Ctrl held
- **THEN** one notch zooms by one step, the zoom stops at 10 % and at 400 %, and the page stays in view

### Requirement: WordsBesideOthersAreCorrected

An element holding words of its own beside empty elements, icons, pictures or emphasised words, a table's cell included, SHALL be corrected in place like any text. What stands beside the words SHALL be kept.

#### Scenario: ATextBesideABoxIsCorrected
- **GIVEN** a line made of a box to tick and a sentence, a table, and lines holding an icon or a picture
- **WHEN** the reader double-clicks each text, changes a word and saves
- **THEN** the poster holds the new words, with the boxes, the icon and the picture still beside them
- **AND** one undo takes a correction back

### Requirement: ExportsAreInOneMenu

The editor SHALL offer its exports in one **Export** menu: PDF, Word, PowerPoint and web page, in every host and also where the poster cannot be edited.

#### Scenario: TheExportMenuOffersEveryFormat
- **WHEN** the person opens the Export menu
- **THEN** it lists PDF, Word, PowerPoint and web page, inside the window even when that is narrow, and choosing one closes the menu and makes that file

#### Scenario: OneMenuAtATime
- **GIVEN** the Export menu open
- **WHEN** the person opens Insert, presses Escape, or presses anywhere else, the page included
- **THEN** the Export menu closes
