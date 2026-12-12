# mcp-server-environment Specification

## Purpose
Start the stdio servers of pi's built-in MCP with what a program needs and what their entry names, never with the keys the pi-outpost process holds.

## Requirements

### Requirement: StdioMcpServersInheritOnlyWhatTheyNeed

pi-outpost SHALL start a stdio MCP server of pi's built-in MCP with only: the variables a
program needs to run (path, home, user, shell, terminal, locale, time zone, temporary and
per-user directories, and their Windows equivalents), the network settings (proxies and the
certificates they need), and the variables its entry sets in `env`. Any other variable of the
server process SHALL NOT reach it. Names SHALL be matched regardless of case.

#### Scenario: AKeyOfTheServerProcessIsNotPassedOn
- **GIVEN** the pi-outpost server runs with a provider key in its environment
- **WHEN** pi's built-in MCP starts a stdio server whose entry does not name it
- **THEN** that server's environment does not contain the key

#### Scenario: AKeyTheEntryNamesIsPassedOn
- **GIVEN** a stdio server whose entry sets `"GRANTED_TOKEN": "$GRANTED_TOKEN"` and a literal value
- **WHEN** it starts
- **THEN** it receives the server process's `GRANTED_TOKEN` and the literal value

#### Scenario: WhatAProgramNeedsIsPassedOn
- **GIVEN** the server process has a `PATH`, a home directory, `HTTPS_PROXY`, `NO_PROXY` and an `LC_*` variable
- **WHEN** a stdio server starts
- **THEN** it receives each of them unchanged
