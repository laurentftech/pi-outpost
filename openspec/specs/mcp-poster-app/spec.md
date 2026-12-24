# mcp-poster-app Specification

## Purpose
The Claude Desktop extension "Posters (pi-outpost)": posters kept in a folder the person picks, composed by Claude through tools and retouched by the person in an editor drawn in the conversation.

## Requirements

### Requirement: PostersLiveInTheChosenFolder

The extension SHALL ask at installation for a folder, keep each poster there as its `.poster.html` file and every revision in a hidden folder beside it, and start without error when no poster exists yet. It SHALL be installable beside the plannings extension, the two sharing a folder without disturbing each other.

#### Scenario: EveryRevisionIsKept
- **WHEN** a poster is created and then changed twice
- **THEN** its file holds the latest version, and revisions 1 to 3 can each be read

#### Scenario: PlanningsAndPostersShareAFolder
- **GIVEN** the plannings extension and this one pointed at the same folder
- **WHEN** each lists what it holds
- **THEN** neither lists the other's files nor reports them as broken

### Requirement: ModelTools

The extension SHALL offer the model `list_posters`, `create_poster`, `get_poster`, `update_poster`, `show_poster`, `list_pictures` and `show_pictures`, the descriptions of those writing a poster carrying the shared poster guide. `get_poster` SHALL return the markup and stylesheet as they are now and who last changed them; `update_poster` SHALL require the revision it starts from.

#### Scenario: AnUpdateFromAnOldRevisionIsRefused
- **GIVEN** a poster at revision 2, saved by the user in the editor
- **WHEN** the model updates it from revision 1
- **THEN** nothing changes, and the refusal says revision 2 was made by the user and to read it first

### Requirement: ShowPosterDrawsTheEditor

`show_poster` SHALL declare the editor as its MCP Apps view and hand it the poster, and SHALL tell the model in text that it does not see the poster and that the user's saved touch-ups come back through `get_poster`.

#### Scenario: ThePosterIsShownInTheConversation
- **WHEN** the model calls `show_poster` in Claude Desktop
- **THEN** the editor is drawn under the tool call with the poster in it

### Requirement: ViewOnlyToolsStayFromTheModel

Saving and exporting SHALL go through tools only the view can call, and those tools SHALL not name the view's resource.

#### Scenario: TheModelIsNotOfferedSaving
- **WHEN** the model lists the extension's tools
- **THEN** saving and exporting are not among them

### Requirement: ExportsAreSavedAndOffered

Exporting from the editor SHALL write the PDF, Word or PowerPoint file in the posters folder and offer it as a download through the host, its file name as the poster's, with spaces kept; when the host cannot download, the editor SHALL say where the file was saved.

#### Scenario: AWordExportIsDownloaded
- **WHEN** the reader exports to Word in Claude Desktop
- **THEN** the file is saved in the folder and downloaded under the poster's name, spaces intact

#### Scenario: APdfIsKeptAndDownloaded
- **WHEN** the reader exports to PDF twice in Claude Desktop
- **THEN** each file is saved in the folder, the second numbered, and offered as a download with the same bytes

### Requirement: AChangedEditorIsANewView

The view's resource SHALL be named after its content, so a reinstalled extension whose editor changed is never drawn with the host's cached copy of the old one.

#### Scenario: AReinstalledEditorIsTheNewOne
- **WHEN** the extension is reinstalled with a changed editor
- **THEN** its view resource has a new name

### Requirement: APosterIsRenamed

`update_poster` SHALL accept an optional new title. Given one, the poster SHALL be retitled and its file renamed after it, numbered when another file already has that name, never overwriting one; the poster's id, its revisions and the exports already made SHALL keep theirs.

#### Scenario: ThePosterFileFollowsItsNewTitle
- **GIVEN** a poster in "How many - How much.poster.html"
- **WHEN** the model updates it with the title "Menu du jour"
- **THEN** the folder holds "Menu du jour.poster.html" with the new revision and no longer the old file, and `get_poster` with the same id reads it

#### Scenario: ARenameNeverOverwrites
- **GIVEN** a file "Menu du jour.poster.html" already in the folder
- **WHEN** another poster is retitled "Menu du jour"
- **THEN** its file becomes "Menu du jour (2).poster.html" and the first file is unchanged

### Requirement: TheModelCanLookAtThePictures

`get_poster` SHALL accept a request to see the pictures. Given it, the answer SHALL also hold each photo or drawing the user put in, up to eight, as an image the model can look at, announced by its marker; a picture of another form SHALL be named instead. Without the request, no picture SHALL be sent.

#### Scenario: TheModelSeesWhatAFrameHolds
- **GIVEN** a poster whose frame named "bread" holds a picture of a family
- **WHEN** the model reads it asking to see the pictures
- **THEN** the answer holds that picture as an image after "poster-picture:1", so the model can tell it is not bread

#### Scenario: PicturesAreNotSentUnasked
- **WHEN** the model reads a poster with pictures without asking to see them
- **THEN** the answer holds markers and no image

### Requirement: PosterFilesInTheFolderArePosters

A `.poster.html` file in the chosen folder that has no history SHALL be listed by `list_posters`, and SHALL become a poster at revision 1 when it is first opened, under its own file name, its pictures kept and the file unchanged. A file that is not a usable poster SHALL be refused when opened, with the reason, and left as it is. Links and hidden files SHALL be ignored. An id `list_posters` gave SHALL keep designating the same file while the server runs.

#### Scenario: ADroppedPosterIsListedAndOpened
- **GIVEN** a poster file holding a picture, put in the folder by hand
- **WHEN** the model lists the posters and shows that one
- **THEN** it is listed, it opens at revision 1 with its picture, and the folder holds the same single file, unchanged

#### Scenario: ADroppedPosterIsRetouched
- **GIVEN** a poster file put in the folder by hand and shown in the editor
- **WHEN** the reader corrects a text and saves
- **THEN** revision 2 is written in that same file, and revision 1 is still the page as it was received

#### Scenario: AnUnusableFileIsRefused
- **GIVEN** a file named `.poster.html` that is not a poster, or that holds a script
- **WHEN** the model opens it
- **THEN** the refusal says why, the file is unchanged, and the other posters still list and open

#### Scenario: DroppedFilesWithOneNameEachOpen
- **GIVEN** two dropped files whose names give the same id, one of them the id a new poster would take
- **WHEN** the model lists them, creates that new poster, then opens each id it was given
- **THEN** each id opens its own file

#### Scenario: AListedIdKeepsItsFile
- **GIVEN** a dropped file that was listed
- **WHEN** another file whose name gives the same id arrives before the first is opened
- **THEN** the id listed still opens the first file, or nothing once that file is gone, and the newcomer has an id of its own

#### Scenario: ALinkIsNotFollowed
- **GIVEN** a link in the folder, named as a poster, to a poster file outside it
- **WHEN** the model lists the posters
- **THEN** the link is not among them, and its target cannot be opened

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
