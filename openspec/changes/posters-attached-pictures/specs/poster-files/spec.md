# poster-files Specification Delta

## ADDED Requirements

### Requirement: TheAgentPlacesAttachedPictures

pi-outpost's posters skill SHALL tell the agent to place the pictures a person attached by saving them beside the poster with `attached_pictures` and writing an empty frame naming each file with `data-picture-file`, in a new poster or an existing one. On an existing poster it SHALL keep the person's touch-ups and pictures, and cover no text. Frames left empty for the person SHALL remain for pictures that were not attached.

#### Scenario: AttachedPicturesDecorateANewPoster
- **GIVEN** three pictures attached to a message
- **WHEN** the person asks a live model for a poster with them around the edge
- **THEN** the pictures are files of the project, and the poster opens in the editor with all three drawn and no frame left empty

#### Scenario: AttachedPicturesDecorateAFinishedPoster
- **GIVEN** a poster the person has retouched, holding a picture of its own
- **WHEN** the person attaches three pictures and asks a live model to put them around it
- **THEN** the corrected text and the picture are still there, the three pictures are drawn, and none covers a text

#### Scenario: PicturesNotAttachedStillGetAFrame
- **WHEN** the agent reads the posters skill
- **THEN** it learns to save attached pictures and name their files, and to leave an empty frame only for a picture the person has not attached

### Requirement: PicturesFilledOnOpenAreSizedToTheirFrame

A raster the editor puts in a frame on opening SHALL be scaled to three times the size the frame is drawn at, never above 1200 pixels on its longest side nor above its own size. An SVG SHALL be kept as it is.

#### Scenario: ABorderOfPhotosCanBeSaved
- **GIVEN** a poster with 24 frames of 90 pixels naming photos of 3000 pixels
- **WHEN** it is opened and saved
- **THEN** every frame shows its photo, each picture is at least 270 pixels wide, and the file is under 2 MB

#### Scenario: ALargeFrameKeepsItsSharpness
- **GIVEN** a frame 700 pixels wide naming a photo of 3000 pixels
- **WHEN** the poster is opened
- **THEN** the picture put in it is 1200 pixels wide
