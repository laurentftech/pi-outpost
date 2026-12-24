# mcp-poster-app

## ADDED Requirements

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
