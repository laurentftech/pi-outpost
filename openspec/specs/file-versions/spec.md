# file-versions Specification

## Purpose
Keeps what a file held before the agent, a command or a save replaced it, so that the user can compare, download or restore it, within limits and outside the agent's reach.

## Requirements

### Requirement: KeepWhatAChangeReplaces

The server SHALL keep the content of a file as a version before a tool of the agent that names it, or a save from the viewer, replaces it. It SHALL keep one version per file for an agent turn, and one for the user's saves close together. A failure to keep a version SHALL NOT prevent the change.

#### Scenario: AnAgentRewriteKeepsTheEarlierContent
- **GIVEN** a document in a folder that is not a git repository
- **WHEN** the agent rewrites it with one of its tools, in either runtime
- **THEN** a version holds the exact earlier bytes

#### Scenario: OneVersionPerTurn
- **GIVEN** an agent that edits the same file several times in one turn
- **WHEN** the turn ends
- **THEN** there is one version, the content before the first edit

#### Scenario: AViewerSaveKeepsTheEarlierContent
- **GIVEN** a file open in the viewer
- **WHEN** the user saves it, then saves again at once
- **THEN** there is one version, the content before the first save

#### Scenario: AnUnchangedFileMakesNoVersion
- **GIVEN** a tool call that fails or writes the same bytes
- **WHEN** it ends
- **THEN** the list shows no new version

#### Scenario: AFailedCopyDoesNotStopTheAgent
- **GIVEN** a version store that cannot be written
- **WHEN** the agent edits a file
- **THEN** the edit is made and the failure is logged

### Requirement: KeepFollowedFilesBeforeACommand

Before a shell command of the agent, the server SHALL keep each file of the project that the agent read or wrote, or the user opened, if its content is not kept already.

#### Scenario: AScriptOverwritesAnOpenedDocument
- **GIVEN** a document the user opened
- **WHEN** a command run by the agent overwrites or deletes it
- **THEN** a version holds the content from before the command

#### Scenario: AChangeFromOutsideIsNotTheAgents
- **GIVEN** a followed file kept before a command that left it alone
- **WHEN** another application then changes it
- **THEN** the version says the file was changed outside pi-outpost

#### Scenario: AnUntouchedFileIsNotCopied
- **GIVEN** a followed file kept before one command
- **WHEN** other commands run without changing it
- **THEN** it is not copied again and no version is added

### Requirement: SeeAndRestoreVersions

The viewer SHALL list a file's versions, newest first, with their time, their size and what changed the file next. It SHALL download any version, and compare a text version with the current file. Restoring SHALL keep the current content as a version first.

#### Scenario: CompareAndRestore
- **GIVEN** a text file with a version
- **WHEN** the user compares it with the current file, then restores it
- **THEN** the differences are shown, and the file holds the version's exact bytes
- **AND** the replaced content is in the list

#### Scenario: ABinaryVersionIsRestored
- **GIVEN** a Word document with a version
- **WHEN** the user downloads it, then restores it
- **THEN** both give its exact bytes, and comparing it says to download it

#### Scenario: AConcurrentChangeIsNotOverwritten
- **GIVEN** a list shown before the file changed again on disk
- **WHEN** the user restores a version
- **THEN** the restore is refused and says why, until the user confirms

#### Scenario: RestoringNeedsWriteAccess
- **GIVEN** a file outside the zone the user may write
- **WHEN** a client asks to restore a version of it
- **THEN** the server refuses, and the viewer does not offer it

### Requirement: BoundAndProtectVersions

Versions SHALL be kept outside the project, where the confined agent cannot read them, within limits of age, count and size set in the configuration. They SHALL survive a restart. Files that hold secrets by name SHALL NOT be kept. The user SHALL be able to erase a file's versions, and the configuration to turn them off.

#### Scenario: VersionsSurviveARestart
- **GIVEN** a file with versions
- **WHEN** the server restarts
- **THEN** they are listed and can be restored

#### Scenario: TheOldestGoFirst
- **GIVEN** a store over one of its limits
- **WHEN** a version is added or the store is swept
- **THEN** the oldest are erased until it is within its limits

#### Scenario: TheOldestIsStillRestored
- **GIVEN** a file at its limit of versions
- **WHEN** the user restores the oldest
- **THEN** its bytes are restored, though keeping the current content erases it from the list

#### Scenario: LimitsAreConfigured
- **GIVEN** a configuration that sets some of the limits
- **WHEN** the server starts
- **THEN** those apply, the others keep their defaults, and a value or a name that is not valid is refused

#### Scenario: ATooLargeFileIsExplained
- **GIVEN** a file over the size limit
- **WHEN** the agent replaces it
- **THEN** the list says its earlier content was too large to keep

#### Scenario: SecretsAreNotKept
- **GIVEN** a `.env` file or a private key
- **WHEN** it is changed
- **THEN** no copy of it is stored

#### Scenario: TheAgentCannotReadVersions
- **GIVEN** a confined agent
- **WHEN** it tries to read the store with its tools or its shell
- **THEN** it is refused

#### Scenario: EraseAndTurnOff
- **GIVEN** a file with versions
- **WHEN** the user erases them, or versions are turned off and a file is changed
- **THEN** the contents are gone from the disk, or none is stored
