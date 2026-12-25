## ADDED Requirements

### Requirement: LandstripIsCalledTheWayItsVersionConfines

Before running anything through landstrip, the server SHALL ask it its version and SHALL call it the way that version confines.
A version it was not checked against SHALL be refused, naming that version, and SHALL run nothing. A self-check that passes
without naming the shield asked for SHALL count as failed.

#### Scenario: ALandstripIsCalledTheWayItsVersionConfines
- **GIVEN** landstrip 0.27 on Linux, then landstrip 0.22
- **WHEN** the server checks it and builds a command's launch
- **THEN** the first is called with the `container` shield, for the self-check and for the command, and the second without one

#### Scenario: AnUncheckedLandstripIsRefused
- **GIVEN** landstrip 0.23 to 0.26, 0.28 or later, or 0.27 outside Linux
- **WHEN** the server checks it
- **THEN** it is refused with its version and the ones to use, and is asked nothing but its version

#### Scenario: AReplacedLandstripIsAskedAgain
- **GIVEN** a server that has run commands under landstrip 0.22
- **WHEN** the binary is replaced by 0.26 and a command is launched
- **THEN** the launch is refused

### Requirement: LandstripsRecordsAreTheServers

The records landstrip keeps of its runs SHALL be written in a directory of the server's that no policy names, never under the
command's home. The command SHALL see the cache variable it would have had without them.

#### Scenario: LandstripsRecordsStayOutOfTheProject
- **GIVEN** `bash` confined by the real landstrip runner on Linux
- **WHEN** a command runs in the project
- **THEN** the project holds no record folder, `XDG_CACHE_HOME` is as it was, and the records' directory cannot be read from inside
