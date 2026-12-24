# mcp-poster-app

## ADDED Requirements

### Requirement: APictureFolderForEveryPoster

The extension SHALL keep the person's pictures in an `Images` folder inside the posters folder, shared by every poster, and SHALL start without error when it does not exist. PNG, JPEG, GIF and WebP files directly in it SHALL be usable whether added from the card or put there by hand. Links, hidden files and files whose content is not such a picture SHALL be ignored.

#### Scenario: APicturePutInTheFolderIsListed
- **GIVEN** a PNG file copied into `Images` by hand
- **WHEN** the model lists the pictures
- **THEN** it is listed with its name, its size and the marker to write, and no picture data

#### Scenario: OnlyPicturesOfTheFolderAreRead
- **GIVEN** in `Images`, a link to a picture outside it, a hidden picture and a text file named `.png`
- **WHEN** the model lists the pictures, then writes a marker naming each
- **THEN** none is listed, each write is refused, and nothing is written

### Requirement: PicturesAreAddedFromACard

`show_pictures` SHALL draw a card in the conversation showing the folder's pictures, whether or not a poster exists. The person SHALL be able to add several files at once, by dropping them or choosing them; each SHALL be scaled to at most 1200 pixels and kept in `Images` without replacing a file already there. A file that is not a picture SHALL be named and refused, and the others added. The editor's Insert menu SHALL open the same panel.

#### Scenario: SeveralPicturesAreAddedAtOnce
- **GIVEN** the card shown with no poster created yet
- **WHEN** the person drops three pictures and a text file on it
- **THEN** the three appear in the card and in `Images`, and the text file is named as not a picture

#### Scenario: AnAddedPictureReplacesNothing
- **GIVEN** `rose.png` in `Images`
- **WHEN** the person adds a different picture also named `rose.png`
- **THEN** both are kept, the second under a name of its own

#### Scenario: PicturesAreAddedFromTheEditor
- **GIVEN** a poster open in the editor with an unsaved correction
- **WHEN** the person opens the pictures from the Insert menu, adds one and puts it on the page
- **THEN** it is in `Images` and on the page, and the correction is still there

### Requirement: PicturesAreRemovedFromTheCard

The person SHALL be able to select one or several pictures in the card and remove them, after a confirmation in the card saying how many files will be erased from the computer. Removing SHALL erase the files and their prepared copies, and SHALL change no poster. A file changed since the card showed it SHALL be kept and named. The model SHALL have no tool to remove a picture.

#### Scenario: SeveralPicturesAreRemoved
- **GIVEN** five pictures in the card, one of them placed in a poster
- **WHEN** the person selects that one and another, asks to remove them and confirms
- **THEN** both files and their copies are gone, the three others remain, and the poster still shows its picture

#### Scenario: RemovingAsksFirst
- **WHEN** the person asks to remove a picture and does not confirm
- **THEN** nothing is erased

#### Scenario: AReplacedFileIsNotErased
- **GIVEN** a picture shown in the card, then replaced in the folder under the same name
- **WHEN** the person removes it from the card
- **THEN** the new file is kept, and the card says it has changed and shows it

#### Scenario: TheModelCannotRemove
- **WHEN** the model lists the extension's tools
- **THEN** none of them removes a picture

### Requirement: ClaudeIsToldOfAddedPictures

After pictures are added, the view SHALL give the model their names where the host accepts context from a view, SHALL say in the card what to ask next in every host, and SHALL NOT send a message in the person's name.

#### Scenario: TheModelLearnsWhatWasAdded
- **GIVEN** a host that accepts context from a view
- **WHEN** the person adds two pictures
- **THEN** the model's context holds their two names, and no message was sent

#### Scenario: AHostWithoutContextStillGuides
- **GIVEN** a host that does not accept it
- **WHEN** the person adds a picture
- **THEN** the picture is kept, no error is shown, and the card says to ask Claude to use it

### Requirement: TheModelLooksAtTheFoldersPictures

`list_pictures` SHALL return pictures as images only for the names the model asks to see, at most eight in one call, and SHALL name those it did not show.

#### Scenario: OnlyTheNamedPicturesAreShown
- **GIVEN** ten pictures in `Images`
- **WHEN** the model asks to see two of them
- **THEN** it receives those two images, each after its marker, and the names of all ten

### Requirement: TheModelPlacesAPictureByItsName

`create_poster` and `update_poster` SHALL replace each folder marker, in the markup and the stylesheet, by the picture it names before the poster is checked and written. The poster SHALL then keep its picture whatever becomes of the file. A marker naming no usable picture SHALL refuse the write, naming it.

#### Scenario: APosterIsCreatedWithPictures
- **GIVEN** `Rose rouge.png` in `Images`
- **WHEN** the model creates a poster with its marker in an image, then the file is deleted
- **THEN** the poster shows the picture, and reading it returns a `poster-picture` marker and no picture data

#### Scenario: AFinishedPosterIsDecorated
- **GIVEN** a poster the person has corrected and saved in the editor, and pictures then added from the card
- **WHEN** the model reads it and updates it with those pictures around
- **THEN** the new revision holds the pictures and the person's corrections, and the revision before is kept

#### Scenario: ABorderStoresEachPictureOnce
- **GIVEN** two pictures of `Images` drawn by two stylesheet rules
- **WHEN** the poster repeats them on twenty elements
- **THEN** the poster's file holds each picture once, and the editor draws all twenty

#### Scenario: AnUnknownPictureIsRefused
- **WHEN** the model updates a poster with a marker naming a file not in `Images`
- **THEN** the refusal names it, and the poster is unchanged

### Requirement: LargePicturesArePrepared

A picture put in the folder by hand SHALL never be modified. One too large to embed as it is SHALL be refused with the advice to call `show_pictures`; the card SHALL then prepare a smaller copy, after which the same write SHALL succeed. A copy SHALL not be used once its file has changed.

#### Scenario: ALargePhotoBecomesUsable
- **GIVEN** a 6 MB photo copied into `Images`
- **WHEN** the model places it, is refused, shows the card, and places it again
- **THEN** the poster holds it at 1200 pixels at most, and the photo's file is unchanged

#### Scenario: AChangedPictureIsPreparedAgain
- **GIVEN** a prepared photo, then replaced in the folder by another under the same name
- **WHEN** the model places it before the card is shown again
- **THEN** the former picture is not used

### Requirement: AttachedPicturesAreAnswered

The descriptions of the tools that write a poster SHALL tell the model that a picture attached to the conversation does not reach the extension, and to call `show_pictures` and say why when the person wants one in a poster. They SHALL teach the folder marker, and the stylesheet for a picture repeated as decoration.

#### Scenario: TheToolsSayWhatToDoWithAnAttachedPicture
- **WHEN** the descriptions of `create_poster` and `update_poster` are read
- **THEN** each says so and names `show_pictures`, and nothing in them says the person's pictures can only be put in by hand

#### Scenario: TheModelShowsTheCard
- **GIVEN** a model with no tool of its own to reach files
- **WHEN** the person attaches two pictures and asks for a poster with them all around
- **THEN** it shows the card and explains, and once they are added creates the poster with both around it

### Requirement: AFinishedPosterCanBeDecorated

The descriptions of the tools that write a poster SHALL tell the model, when it adds pictures to a poster already made, to keep the person's touch-ups, to make room for a border and to cover no text. Opened from an editor with unsaved changes, the pictures panel SHALL say to save before asking Claude.

#### Scenario: TheToolsSayHowToDecorateAFinishedPoster
- **WHEN** the description of `update_poster` is read
- **THEN** it says to keep the touch-ups, make room for a border and cover no text

#### Scenario: UnsavedChangesAreMentioned
- **GIVEN** a poster open in the editor with an unsaved correction
- **WHEN** the person adds pictures from the panel
- **THEN** the panel says to save before asking Claude to place them

## MODIFIED Requirements

### Requirement: ModelTools

The extension SHALL offer the model `list_posters`, `create_poster`, `get_poster`, `update_poster`, `show_poster`, `list_pictures` and `show_pictures`, the descriptions of those writing a poster carrying the shared poster guide. `get_poster` SHALL return the markup and stylesheet as they are now and who last changed them; `update_poster` SHALL require the revision it starts from.

#### Scenario: AnUpdateFromAnOldRevisionIsRefused
- **GIVEN** a poster at revision 2, saved by the user in the editor
- **WHEN** the model updates it from revision 1
- **THEN** nothing changes, and the refusal says revision 2 was made by the user and to read it first
