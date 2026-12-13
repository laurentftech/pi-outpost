# sandbox-child-sessions Specification

## Purpose
The sessions an extension creates in the server, sub-agents above all, are held to what the project's own agent is held to: its sandboxed tools, and the extensions and MCP servers the user has allowed.

## Requirements

### Requirement: ASubAgentIsConfinedLikeItsParent

A session an extension creates in the server's process for a sandboxed project SHALL have, under each of pi's built-in tool names, that project's sandboxed tool, and never pi's own. A child of a project without a sandbox SHALL keep pi's tools.

#### Scenario: ASubAgentIsConfinedLikeItsParent
- **GIVEN** a sandboxed project, and a child session created by an extension, with the parent's model runtime or one of its own
- **WHEN** the child reads a file of the project, reads one outside it, and writes outside it
- **THEN** the first is read, the others are refused, and no file is created outside

#### Scenario: WithoutASandboxASubAgentKeepsPisTools
- **GIVEN** a project without a sandbox
- **WHEN** a child is created
- **THEN** it has pi's own tools

### Requirement: ASubAgentHasNoToolBeyondTheSandbox

A built-in name the sandbox withholds SHALL be absent from a child, including when the extension supplies a tool of that name. A child that cannot be attributed to a project SHALL have no built-in tool while the server has a sandbox. Which of the remaining tools are active SHALL stay the child's own choice.

#### Scenario: ASubAgentGetsNoToolTheSandboxWithholds
- **GIVEN** a sandbox without a shell, or without writing
- **WHEN** a child asks for `bash` or `write`, is handed a `bash`, or loads an extension registering one
- **THEN** no tool of that name is in the child

#### Scenario: ASubAgentOfNoKnownProjectGetsNoBuiltIn
- **GIVEN** a sandboxed project, and a child with a model runtime of its own in a directory no project holds
- **WHEN** it is created
- **THEN** it has no built-in tool

#### Scenario: ASubAgentKeepsItsOwnToolChoice
- **GIVEN** a sandboxed project
- **WHEN** a child is created with a list of tools, or with none named
- **THEN** it has the tools listed, or pi's usual ones active, and none the sandbox added

### Requirement: ASubAgentInAnotherDirectoryIsRefused

The sandboxed tools run in the project's directory. In a child started in another one, each SHALL refuse, naming both directories, rather than act on the project's copy.

#### Scenario: ASubAgentInAnotherDirectoryIsRefused
- **GIVEN** a child of a sandboxed project, started in another directory
- **WHEN** it reads or writes a relative path
- **THEN** the call fails saying where the agent was started, and neither directory is changed

### Requirement: ASubAgentLoadsOnlyWhatTheUserAllowed

Each time a session an extension creates loads its extensions, those the project brings that the user has not allowed for their current content SHALL be left out, found by pi or named by path. The project's MCP servers pi reads SHALL be left out of it while one of them is not allowed.

#### Scenario: ASubAgentLoadsNoExtensionTheUserDidNotAllow
- **GIVEN** an extension of the project, not allowed, or changed since it was
- **WHEN** a child loads its extensions, or loads them again
- **THEN** its code does not run; allowed and unchanged, it does

#### Scenario: ASubAgentStartsNoMcpServerTheUserDidNotAllow
- **GIVEN** a project `mcp.json` defining a server
- **WHEN** a child starts pi's MCP extension
- **THEN** the server is started only if the user allowed it
