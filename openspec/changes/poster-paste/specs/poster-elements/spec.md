# poster-elements

## ADDED Requirements

### Requirement: PasteText

Pasting text with no text being corrected SHALL add it to the page as a text box, centred, selected, without moving what is there. It SHALL keep, run by run, the font, size, colour, bold, italic and underline it was copied with, its lines and its list markers, and SHALL bring nothing else of the markup it was copied from. The box SHALL be selected, moved and restyled as one element. When the clipboard holds both text and a picture, the text SHALL be pasted.

#### Scenario: TextIsPastedOnThePage
- **GIVEN** an element of the poster selected
- **WHEN** the person pastes a passage copied from Word
- **THEN** the page shows it in a text box at its centre, the other elements stay where they were, and one undo removes it

#### Scenario: WordTextKeepsItsLook
- **GIVEN** a Word passage whose stylesheet names OpenDyslexic at 12 points, with a bold run and a red one
- **WHEN** it is pasted on the page
- **THEN** it is in OpenDyslexic at 16 pixels, with its bold and red runs, and still is once saved

#### Scenario: WordParagraphsAndListsKeepTheirLines
- **WHEN** paragraphs, a blank one, and bulleted and numbered items are pasted
- **THEN** each is on its own line, and each item keeps its bullet or number, in its paragraph's font

#### Scenario: PastedMarkupBringsNothingElse
- **WHEN** the copied markup holds classes, scripts, event attributes, links and remote pictures
- **THEN** only the text, its line breaks and its look reach the poster

#### Scenario: WordTextWinsOverItsPicture
- **WHEN** the clipboard holds a text and a picture of that text
- **THEN** the text is pasted

#### Scenario: APastedTextIsOneBlock
- **GIVEN** a pasted text with a bold run
- **WHEN** the person presses that run, then changes the font in Format
- **THEN** the whole box is selected, and the whole text changes font

### Requirement: PasteIntoAText

Pasting text while a text is being corrected SHALL insert it at the cursor, with its font and emphasis, at the size and in the colour of the text around it.

#### Scenario: TextIsPastedIntoATextBeingCorrected
- **GIVEN** a 28-pixel green paragraph being corrected
- **WHEN** the person pastes a 12-point passage in OpenDyslexic
- **THEN** the paragraph holds it in OpenDyslexic, at 28 pixels, green, and is still one paragraph once saved

### Requirement: PastePicture

Pasting a picture SHALL fill the selected frame when it is empty, and otherwise SHALL add the picture to the page, scaled and embedded as a dropped picture is. A picture already placed SHALL NOT be replaced by a paste. A press on a picture or frame SHALL bring the keyboard to the poster.

#### Scenario: APictureIsPastedIntoTheSelectedSlot
- **GIVEN** an empty frame selected
- **WHEN** the person pastes a picture
- **THEN** the frame shows it, without its dashes

#### Scenario: APictureIsPastedOnThePage
- **WHEN** the person pastes two pictures one after the other, no empty frame selected
- **THEN** both are on the page, neither over the other nor in place of another

#### Scenario: APicturePastedWhileCorrectingGoesOnThePage
- **GIVEN** a text being corrected
- **WHEN** the person pastes a picture
- **THEN** the picture is on the page and the text is unchanged

#### Scenario: ThePressOnAPictureTakesTheKeyboard
- **GIVEN** the keyboard in the host's message box
- **WHEN** the person presses an empty frame and pastes a picture
- **THEN** the frame shows it

### Requirement: PasteSaysWhatIsMissing

After a paste, the editor SHALL say which fonts this computer does not have, that pictures inside a copied text did not come along, that a text is taller than the page, and that nothing could be pasted.

#### Scenario: WhatCouldNotComeAlongIsSaid
- **WHEN** the person pastes a text in a font not installed, holding a picture, then a clipboard with nothing usable
- **THEN** the status names the font and says to copy the picture on its own, then says there is nothing to paste, and the poster gains nothing from the second

### Requirement: CopyAnElement

Copying with elements selected SHALL let the person paste a copy of them, with their styles, beside the original and visibly apart from it, without moving anything else, even when the original has been deleted. A paste SHALL always give what was copied last, in the poster or in another application. Copying and pasting in a field of the editor SHALL act on that field alone.

#### Scenario: ACopiedElementIsAddedBesideIt
- **GIVEN** a card of a grid copied
- **WHEN** the person pastes twice
- **THEN** two cards of the same size are added, each a step further, and the other cards stay where they were

#### Scenario: WhatWasCopiedLastIsPasted
- **GIVEN** a card copied, then a sentence copied in another application
- **WHEN** the person pastes
- **THEN** the sentence is added and no card is

#### Scenario: ACopiedThenDeletedElementIsPasted
- **GIVEN** a star turned green, copied, then deleted
- **WHEN** the person pastes
- **THEN** a green star of the same size is added

#### Scenario: AFieldTakesItsOwnPaste
- **WHEN** the person pastes a colour code in a field of the Format panel
- **THEN** the field takes it, and nothing is added to the page

### Requirement: DyslexicFont

The Format panel's font list SHALL offer OpenDyslexic.

#### Scenario: OpenDyslexicIsOffered
- **WHEN** the person selects the title and chooses OpenDyslexic in Format
- **THEN** the title's font is OpenDyslexic
