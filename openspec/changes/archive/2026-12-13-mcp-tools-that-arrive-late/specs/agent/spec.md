## ADDED Requirements

### Requirement: The tool list follows the session

Where the runtime reports its tools, the server SHALL send the clients of a project the session's
tools, and which are active, whenever either changes after the snapshot that listed them, without
sending another snapshot. Clients of other projects SHALL NOT be sent them. Changes made together
SHALL be sent once, and a change in a session that has been replaced SHALL NOT be sent.

#### Scenario: ToolsThatArriveLateAreListed
- **GIVEN** a global MCP server that has not connected when a project is opened, or a new session starts in it
- **WHEN** it connects
- **THEN** the project's clients are sent its tools, and an open tool list shows them with no reload

#### Scenario: AResumedProjectListsItsTools
- **GIVEN** a project that was retired while idle
- **WHEN** it is shown again and its MCP server connects
- **THEN** its clients are sent the server's tools

#### Scenario: AnotherProjectIsNotTold
- **GIVEN** a client on another project
- **WHEN** a project's tools change
- **THEN** that client is sent no tool list

#### Scenario: AToolLoadedIsListedActive
- **GIVEN** an MCP tool that is listed inactive
- **WHEN** `tool_search` loads it
- **THEN** the clients are sent a list in which it is active

#### Scenario: ChangesTogetherAreToldOnce
- **GIVEN** a session
- **WHEN** its tools are assigned again unchanged, then changed several times at once, two of the changes cancelling out
- **THEN** the unchanged assignment tells nothing, and the changes are told once

#### Scenario: AReplacedSessionTellsNothing
- **GIVEN** a session whose tools have just changed, or change later
- **WHEN** it has been replaced
- **THEN** nothing is told for it, and changes in the session that replaced it are told

### Requirement: A search names the loaded tools it leaves out

When active tools match a `tool_search` query, its result SHALL name them and say to call them
directly, and SHALL NOT say that no tool matches. This covers the tools a search can load and MCP
tools, at most eight by name, but not what that search itself loaded. What the search finds and
loads SHALL NOT change. Another extension's `tool_search` result SHALL be left as it is.

#### Scenario: ALoadedToolIsFoundAgain
- **GIVEN** a deferred or codemode MCP tool that `tool_search` has loaded
- **WHEN** the agent searches for it again
- **THEN** the result names it as already loaded, to be called directly, and calling it works

#### Scenario: ALoadedToolIsFoundAgainInAChild
- **GIVEN** a workspace served by the RPC runtime, whose agent has loaded an MCP tool
- **WHEN** the agent searches for it again
- **THEN** the result names it as already loaded, and calling it works

#### Scenario: OnlyMatchingLoadedToolsAreNamed
- **GIVEN** active and inactive tools
- **WHEN** a search matches none of the active ones that a search can load or MCP provides, or matches more than eight
- **THEN** the result is left as it is in the first case, and names eight and counts the rest in the second
