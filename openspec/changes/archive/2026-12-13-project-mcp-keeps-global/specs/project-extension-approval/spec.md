# Spec Delta

## ADDED Requirements

### Requirement: A project server left out leaves the user's own

A server the project's `.pi/mcp.json` defines under the name of one of the user's global servers SHALL, while it is left out (not allowed yet, refused, or changed since it was allowed), leave the user's global server of that name in pi's MCP configuration, and SHALL NOT be started. Once allowed for its current configuration, it SHALL replace the global server, as pi does.

#### Scenario: AProjectServerNotAllowedLeavesTheUsersOwn
- **GIVEN** a global MCP server, and a project whose `.pi/mcp.json` defines a server of the same name with another command
- **WHEN** a session opens in the project, before the project's server is allowed or once it is refused
- **THEN** the user's global server starts and the project's does not, the project's is still asked about, and a server only the project defines is not given to pi; once allowed, the project's replaces the global one
