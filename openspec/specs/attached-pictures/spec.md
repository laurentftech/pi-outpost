# attached-pictures Specification

## Purpose

Let the agent use the pictures attached to a message in the files it makes, posters first: the ones it uses are saved in the project, and the others leave no file.

## Requirements

### Requirement: TheAgentListsTheAttachedPictures

pi-outpost SHALL give the agent an `attached_pictures` tool that lists the pictures the person attached to the conversation: numbered from 1, oldest first, grouped by message with its first words, each with its type and pixel size. Pictures in tool results and in abandoned branches SHALL NOT be listed. The tool SHALL be offered on demand, by the SDK, sandbox and RPC runtimes alike.

#### Scenario: PicturesAreListedByMessage
- **GIVEN** a message with two pictures, a tool result holding a picture, then a message with one picture
- **WHEN** the agent calls the tool with no argument
- **THEN** it lists 1 and 2 under the first message's words and 3 under the second's, with types and sizes, and not the tool result's picture

#### Scenario: PicturesSurviveACompaction
- **GIVEN** a picture attached before the conversation was compacted
- **WHEN** the agent lists the pictures
- **THEN** the picture is listed under the number it had before

#### Scenario: AnAbandonedBranchIsNotListed
- **GIVEN** a message with a picture that the person went back on and rewrote without it
- **WHEN** the agent lists the pictures
- **THEN** that picture is not listed

#### Scenario: NoPictureIsSaidPlainly
- **WHEN** the agent calls the tool in a conversation without attached pictures, or from a sub-agent
- **THEN** the answer says there is none, or that they belong to the main conversation, and nothing is written

### Requirement: TheAgentLooksAtAttachedPicturesAgain

Asked for pictures by number, the tool SHALL return up to eight as images, each after its number, and say how many it left out. With a model that takes no images it SHALL say so and return none.

#### Scenario: AForgottenPictureIsShownAgain
- **GIVEN** a picture that a compaction took out of the model's context
- **WHEN** the agent asks to see it
- **THEN** the answer holds the picture after its number

### Requirement: AttachedPicturesAreSavedOnRequest

The tool SHALL write the pictures named to the project paths given, byte for byte, creating missing folders. PNG, JPEG, GIF, WebP and SVG SHALL be accepted, recognised from their bytes. A file SHALL NOT be written outside the agent's write zone, nor replace an existing one. Each picture SHALL be answered for on its own: written, with its path, type and size, or refused, with the reason.

#### Scenario: PicturesBecomeProjectFiles
- **GIVEN** two attached pictures and no `posters/images` folder
- **WHEN** the agent saves both there
- **THEN** both files exist, identical to what was attached, and the answer gives their paths, types and sizes

#### Scenario: AnExistingFileIsKept
- **GIVEN** a file already at one of the two paths
- **WHEN** the agent saves both pictures
- **THEN** that file is unchanged and its picture refused, and the other picture is written

#### Scenario: AWrongExtensionIsCorrected
- **WHEN** the agent saves a JPEG as `cat.png`
- **THEN** nothing is written, and the refusal says the picture is a JPEG and which extension to use

#### Scenario: AnUnsupportedPictureIsNamed
- **GIVEN** an attached picture whose bytes are none of the five types, though declared `image/png`
- **WHEN** the agent saves it
- **THEN** nothing is written and the refusal says which types can be saved

#### Scenario: NothingIsWrittenOutsideTheZone
- **WHEN** the agent saves a picture outside the write zone, through a link leaving it, or in a read-only project
- **THEN** the call is refused with the reason and no file or folder is created

### Requirement: AttachingWritesNothing

Attaching a picture within the image limit SHALL leave the project unchanged until the tool saves it. The tool's guideline SHALL tell the agent to save only when a request needs the picture as a file.

#### Scenario: AScreenshotLeavesNoFile
- **WHEN** the person sends a screenshot with a question about it, to a live model
- **THEN** the model answers and the project holds no new file
