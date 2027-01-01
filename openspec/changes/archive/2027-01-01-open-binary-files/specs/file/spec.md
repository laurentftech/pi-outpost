# Spec Delta

## ADDED Requirements

### Requirement: BinaryFilesOpenInTheirApplication

When the user opens a file from the file tree and its content is binary, the system SHALL open it in its associated
application, under the confinement of native opening. It SHALL NOT do so for a file that opening would run, nor for a
browser on another machine than the server's: the viewer then says why. Pictures and PDFs SHALL stay in the viewer.

#### Scenario: ABinaryFileOpensInItsApplication
- **GIVEN** a browser on the server's own machine, and a binary file in the project, within or above the preview limit
- **WHEN** the user double-clicks it in the file tree
- **THEN** the host platform is asked once to open that file with its associated application

#### Scenario: ThePreviousFileIsShownAgain
- **GIVEN** a file shown in the viewer
- **WHEN** the user opens a binary file from the tree and it opens in its application
- **THEN** the viewer shows the first file, and the binary one has no tab

#### Scenario: AProgramIsNotStarted
- **GIVEN** a program, installer, script or shortcut, or a file whose content is a program under a document's name
- **WHEN** the user double-clicks it in the file tree
- **THEN** nothing is started, and the viewer says so

#### Scenario: FromAnotherDeviceNothingOpensHere
- **GIVEN** a browser that reaches the server through a tailnet, a proxy or the network
- **WHEN** the user opens a binary file from the tree
- **THEN** nothing opens on the server's machine, and the viewer says to download the file

#### Scenario: OnlyTheTreesGestureOpens
- **WHEN** a binary file is read otherwise: a link in a reply, a refresh, an artifact bound to its digest
- **THEN** no application is started

#### Scenario: TextStaysInTheViewer
- **WHEN** the user opens a text file from the tree
- **THEN** the viewer shows it, or says it is above the preview limit, and no application is started
