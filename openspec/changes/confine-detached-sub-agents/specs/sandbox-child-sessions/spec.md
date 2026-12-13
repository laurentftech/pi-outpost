## ADDED Requirements

### Requirement: ADetachedSubAgentIsConfined

A Node process an extension starts with the server's environment, and that loads pi's SDK, SHALL get in its sessions the project's sandboxed tools under pi's built-in tool names, run by the server, and never pi's own. This SHALL hold for `pi` itself. The rules for a child in another directory, of no known project, or of a project without a sandbox SHALL be those of a child in the server.

#### Scenario: ADetachedSubAgentIsConfined
- **GIVEN** a sandboxed project, and an extension that runs an agent in a process of its own
- **WHEN** that agent reads and writes a file of the project, then reads and writes outside it
- **THEN** the first two are done, the others are refused, and no file is created outside

#### Scenario: ADetachedPiIsConfined
- **GIVEN** a sandboxed project
- **WHEN** an extension starts `pi`, whose model reads a file outside the project
- **THEN** the read is refused

#### Scenario: ADetachedSubAgentElsewhereIsRefused
- **GIVEN** an agent in a process of its own, started in another directory of a sandboxed project, or in one no project holds
- **WHEN** it reads a file
- **THEN** the call fails saying where it was started, or it has no such tool

### Requirement: ADetachedCallIsFollowedAndStopped

A tool call of such a process SHALL show there what it prints as it runs. Stopping the call, or the end of the process, SHALL stop what the server is running for it.

#### Scenario: ADetachedCallIsFollowedAndStopped
- **GIVEN** a command running for an agent in a process of its own
- **WHEN** the agent stops it, or its process dies
- **THEN** the command's output so far was received, and the command is stopped

### Requirement: ADetachedSubAgentLoadsOnlyWhatTheUserAllowed

Such a process SHALL leave out of its sessions the extensions and the MCP servers the project brings and the user has not allowed, as a child in the server does.

#### Scenario: ADetachedSubAgentLoadsNoExtensionTheUserDidNotAllow
- **GIVEN** a project with an extension and an MCP server, not allowed
- **WHEN** an agent in a process of its own loads its extensions
- **THEN** neither runs; once allowed, each does

### Requirement: WithoutItsServerADetachedSubAgentRunsNothing

When the server that started it is not reachable, or the pi it loads builds its sessions in a way that cannot be held, such a process SHALL run no tool, and SHALL say why.

#### Scenario: WithoutItsServerADetachedSubAgentRunsNothing
- **GIVEN** an agent in a process of its own, whose server has stopped, before its session began or since
- **WHEN** it starts a session, or calls a tool
- **THEN** that fails, saying the server is not reachable

#### Scenario: AnUnknownPiIsNotStarted
- **GIVEN** a pi without the parts through which its sessions are held
- **WHEN** an extension starts it
- **THEN** it stops before any session, saying its tools could not be confined

### Requirement: OnlyPisToolsAreRelayed

The server SHALL run calls only for who presents its token, and only of the project's tools that have the name of one of pi's own.

#### Scenario: OnlyWhoHasTheTokenIsAnswered
- **GIVEN** a program connected to the server's local socket
- **WHEN** it presents a wrong token, or the right one and the name of a tool that is not pi's
- **THEN** it is disconnected, or its call is refused

### Requirement: TheUsersOwnCommandsAreLeftAlone

What the user starts in a terminal, or types with `!` where that shell is unconfined, SHALL NOT be held this way.

#### Scenario: TheUsersOwnCommandsAreLeftAlone
- **GIVEN** a server with a sandboxed project and an unconfined terminal
- **WHEN** the user opens the terminal, or types a command with `!`
- **THEN** the environment is the one the server was started with, in this respect
