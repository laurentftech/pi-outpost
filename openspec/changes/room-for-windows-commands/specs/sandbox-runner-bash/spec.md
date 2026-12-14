## ADDED Requirements

### Requirement: RunningCommandsLeaveTheServerItsFiles

On Windows, where each command MXC runs holds two threads of the server's pool, the server SHALL start with a pool large enough for ten commands at once, and go on serving files and starting commands meanwhile. A size the user gives in `UV_THREADPOOL_SIZE` SHALL be kept, and one the server chose SHALL NOT reach the processes it starts.

#### Scenario: FilesAreReadWhateverTheCommandsRunning
- **GIVEN** a server on Windows whose agent's shell is confined by MXC
- **WHEN** five commands run at once, silent, and a file is asked of the server
- **THEN** all five have started, and the file is served while they run

#### Scenario: AThreadPoolSizeOfTheUsersIsKept
- **GIVEN** `UV_THREADPOOL_SIZE` in the server's environment
- **WHEN** the server starts
- **THEN** the pool has that size
