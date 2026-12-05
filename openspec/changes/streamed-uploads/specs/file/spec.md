# Spec Delta

## ADDED Requirements

### Requirement: UploadsTravelAsTheirBytes

A file dropped in the composer or on the file tree SHALL be sent to `POST /files/upload` as its own bytes, to the project the page shows, without being read as base64 and without a websocket message. A file over the announced `uploadMaxBytes` SHALL be refused before it is read or sent, naming the ceiling. A server that announces no ceiling SHALL be sent the file over the websocket, within 25 MiB.

#### Scenario: UploadsSentAsBytes
- **GIVEN** a server announcing `uploadMaxBytes`
- **WHEN** a file is dropped in the composer or on a folder
- **THEN** one POST carries the file itself, naming the project and the destination, and nothing is read as base64

#### Scenario: UploadRefusedBeforeSending
- **WHEN** a dropped file is over the announced ceiling
- **THEN** it is refused with the ceiling in the message, and nothing is read or sent

#### Scenario: OlderServerGetsTheSocketCopy
- **GIVEN** a server announcing no ceiling
- **WHEN** a file is dropped
- **THEN** it is sent as an `upload_file` message, and a file over 25 MiB is refused before being read

#### Scenario: LargeDropInTheRunningApp
- **WHEN** a 30 MB file is dropped on a folder, then in the composer, of the running app
- **THEN** both land whole, the composer attaches the written path, and no `upload_file` message is sent

## MODIFIED Requirements

### Requirement: ImportExternalFilesIntoTreeFolders
The file tree SHALL accept external files on writable folder rows and an explicit workspace-root
target. It SHALL import their bytes into that directory, without attaching them to the composer.
The target SHALL be highlighted while accepted, and pending uploads, the actual saved paths and
per-file errors SHALL be visible in the tree. A second drop during a pending batch SHALL NOT start
a duplicate import. Internal file moves and copies SHALL retain their existing behaviour.

#### Scenario: ReopeningFilesKeepsAnImport
- **WHEN** the user closes and reopens Files during an import
- **THEN** the pending progress remains visible and repeated drops do not start another batch

#### Scenario: ImportIntoAFolder
- **WHEN** the user drops external files onto a writable folder
- **THEN** their exact bytes are stored there, the saved paths are shown, the folder's tree updates,
  and no chat attachment or global attachment overlay is created

#### Scenario: ImportIntoTheRoot
- **WHEN** the user drops a file on the writable workspace-root target
- **THEN** the file is stored at the browser root

#### Scenario: ReadOnlyDropIsNotAnAttachment
- **WHEN** external files are dropped onto a read-only folder or tree
- **THEN** nothing is imported and the drop does not fall through to chat attachments

#### Scenario: ImportReportsCollisions
- **GIVEN** a file already exists under the requested name
- **WHEN** that name is imported
- **THEN** the existing file is untouched and the distinct saved path is shown

#### Scenario: ImportReportsIndividualFailures
- **WHEN** a batch contains a file over the upload ceiling and a valid file
- **THEN** the oversized file is refused before it is sent, the valid file is imported,
  and the refusal and saved path are both shown

#### Scenario: FolderDropsAreRefused
- **WHEN** a directory is dropped onto a folder target
- **THEN** the tree explains that only files can be imported and never uploads a directory placeholder

#### Scenario: AWorkspaceSwitchDoesNotRedirectImports
- **WHEN** the workspace changes while dropped files are being uploaded
- **THEN** no subsequent request from that batch writes into the new workspace,
  and feedback from the previous workspace is not shown in the new tree
