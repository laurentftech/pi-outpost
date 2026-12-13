# project-extension-approval Specification

## Purpose

What a project brings that would run outside the sandbox, its extensions, packages and MCP servers, is loaded only once the user has allowed it: what is asked, what the answer holds for, and what happens without one.

## Requirements

### Requirement: AnUnapprovedProjectExtensionIsNotLoaded

Before creating a session's services, pi-outpost SHALL list the project's extensions and packages and SHALL keep from pi every one not approved for its current content, so that its code does not run.

#### Scenario: AnExtensionTheAgentWroteDoesNotRunUntilAllowed
- **GIVEN** a confined command wrote `.pi/extensions/x.ts`, a directory extension `.pi/extensions/d/index.ts`, and `.pi/settings.json` naming `../elsewhere.ts`
- **WHEN** a new conversation starts in that project
- **THEN** none of them is imported or run, and the session starts without them

#### Scenario: AChangedExtensionAsksAgain
- **GIVEN** an extension allowed for its content
- **WHEN** its file changes and a new conversation starts
- **THEN** it is not loaded until allowed again

### Requirement: TheUserIsAskedPerExtension

The interface SHALL ask about each unapproved extension, saying it will run outside the sandbox with every right of the user's account, with its code one click away. Allowing SHALL rebuild the session with it when the agent is idle, and otherwise load it with the next session, saying which; refusing SHALL be remembered for that content.

#### Scenario: AllowingLoadsIt
- **GIVEN** the question for `.pi/extensions/x.ts`
- **WHEN** the user allows it
- **THEN** the session is rebuilt with it, the user is told it is loaded, and a later conversation loads it without asking

#### Scenario: RefusingIsRemembered
- **GIVEN** the question for `.pi/extensions/x.ts`
- **WHEN** the user refuses it
- **THEN** it is not loaded, and later conversations do not ask again while its content is unchanged

### Requirement: ApprovalsAreOutOfTheAgentsReach

Approvals and refusals SHALL be kept by the server outside the project, the configuration file and every directory a confined command may read or write, and SHALL be listed in Settings, where each can be withdrawn.

#### Scenario: AConfinedCommandCannotApprove
- **GIVEN** the agent's shell confined by the runner
- **WHEN** a command tries to read or write the approvals
- **THEN** it is refused

### Requirement: InstallingFromSettingsIsAllowing

A package the user installs into the project from Settings SHALL be allowed by that act, before the session that loads it is built, and SHALL NOT be asked about.

#### Scenario: APackageInstalledFromSettingsIsNotAskedAbout
- **GIVEN** the user installs a pi package into the project's settings from Settings
- **WHEN** the next session is built
- **THEN** that package is loaded, and no question is asked about it

### Requirement: NoOneToAskMeansNotLoaded

In print mode, an unapproved extension SHALL NOT be loaded, and stderr SHALL name it and how to allow it.

#### Scenario: PrintModeLeavesItOut
- **GIVEN** an unapproved `.pi/extensions/x.ts`
- **WHEN** `pi-outpost -p "…"` runs in that project
- **THEN** it is not loaded, and stderr names it

### Requirement: AProjectMcpServerIsAnExtensionToAllow

An MCP server the project's `.pi/mcp.json` defines SHALL NOT be started or connected until the user has allowed it for its current configuration, and SHALL be asked about like the project's extensions.

#### Scenario: AProjectMcpServerDoesNotStartUntilAllowed
- **GIVEN** a project whose `.pi/mcp.json` defines a stdio server
- **WHEN** a session opens in that project
- **THEN** the server is not started, the interface asks about it naming its command, and once allowed it starts with the rebuilt session; a change to its configuration keeps it out until allowed again

### Requirement: A project server left out leaves the user's own

A server the project's `.pi/mcp.json` defines under the name of one of the user's global servers SHALL, while it is left out (not allowed yet, refused, or changed since it was allowed), leave the user's global server of that name in pi's MCP configuration, and SHALL NOT be started. Once allowed for its current configuration, it SHALL replace the global server, as pi does.

#### Scenario: AProjectServerNotAllowedLeavesTheUsersOwn
- **GIVEN** a global MCP server, and a project whose `.pi/mcp.json` defines a server of the same name with another command
- **WHEN** a session opens in the project, before the project's server is allowed or once it is refused
- **THEN** the user's global server starts and the project's does not, the project's is still asked about, and a server only the project defines is not given to pi; once allowed, the project's replaces the global one

### Requirement: TheAccountCommandsLoadOnlyWhatTheUserAllowed
`pi-outpost login` and `pi-outpost logout` SHALL NOT run an extension or a package that the project brings and the user has not allowed for its current content, and SHALL name each one left out.

#### Scenario: AnAccountCommandRunsNoExtensionTheUserDidNotAllow
- **GIVEN** a directory whose `.pi/extensions/` holds an extension the user has not allowed
- **WHEN** the user runs `pi-outpost login` on a terminal, or `pi-outpost logout`, in it
- **THEN** the extension does not run, and the command names it

#### Scenario: AnAllowedExtensionServesTheAccountCommands
- **GIVEN** the same extension, allowed
- **WHEN** the user runs one of these commands
- **THEN** it is loaded
