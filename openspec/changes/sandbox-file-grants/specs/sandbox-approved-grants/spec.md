## ADDED Requirements

### Requirement: AFileIsGrantedToReadAlone

Wherever the grant tool takes a directory, it SHALL take an existing file, to read. The command SHALL then read that
file and nothing else in its folder, and SHALL NOT write it. A write grant of an existing file the sandbox does not
already let the command write SHALL be refused before anyone is asked, naming the folder to ask for instead. A path
that does not exist SHALL be taken as a directory.

#### Scenario: AFileInTheHomeDirectoryIsGrantedToRead
- **GIVEN** a confined shell and a file directly in the user's home directory, such as an application's log
- **WHEN** the agent requests read access to that file
- **THEN** the request is put to the user, granting that file alone and not the home directory
- **AND** a request for the home directory itself is refused without a dialog, saying to name the file inside it

#### Scenario: AFileIsNeverGrantedForWriting
- **GIVEN** a confined shell and an existing file beside the root
- **WHEN** the agent requests write access to that file
- **THEN** the request is refused without a dialog, saying a file is granted read only and to ask for the folder holding it
- **AND** a file inside the writable zone is not refused, and a path that does not exist is asked for as a directory

#### Scenario: AFileGrantReadsThatFileAlone
- **GIVEN** a runner among landstrip, MXC (Windows, Linux, macOS) and Seatbelt, and a folder beside the root holding two files
- **WHEN** a command runs with an approved read grant of one of them, then the same command runs without it
- **THEN** the first reads the granted file, not its neighbour, writes neither it nor its folder; the second reads neither

### Requirement: AnAlwaysAllowedFileIsGivenWhileItExists

An "always" answer for a file SHALL give it, read only, to every later launch while it exists, and to none once it is gone.

#### Scenario: AnAlwaysAllowedFileReachesLaterLaunches
- **GIVEN** the user answered "always" to a read grant of a file beside the root
- **WHEN** later commands start, then the file is deleted and another starts
- **THEN** the first are given that file to read, and the last is not given it

### Requirement: AHiddenFileInTheHomeDirectoryIsNeverGranted

The server SHALL refuse, before asking anyone and even to read, a hidden file directly in the user's home
directory: those hold the user's credentials and what their shell runs. The check SHALL resolve symlinks first.

#### Scenario: AHiddenFileInTheHomeDirectoryIsNeverGranted
- **GIVEN** a confined shell and a hidden file directly in the user's home directory, such as `.netrc`
- **WHEN** the agent requests read access to it, by its name or through a link pointing at it
- **THEN** the request is refused without a dialog, naming the target and why
