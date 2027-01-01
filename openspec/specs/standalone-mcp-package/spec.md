# standalone-mcp-package Specification

## Purpose
Publishes pi-outpost's MCP servers as a package of their own, for those who use them without pi-outpost, while the full package keeps its command.

## Requirements

### Requirement: StandaloneMcpPackage

The package `@pi-outpost/mcp` SHALL serve pi-outpost's MCP servers without requiring the
pi-outpost package: its `pi-outpost-mcp` command SHALL dispatch on the server name
(`office` today), running the same server code as `pi-outpost mcp <server>`, and its bundle
SHALL NOT include the agent runtime (`@earendil-works/pi-coding-agent`). The office skills SHALL
ship with the package and be served or copied by `--write-skills` as in pi-outpost.

#### Scenario: NpxStartsTheOfficeServer
- **GIVEN** a machine with Node 24.21+ and no pi-outpost installed
- **WHEN** an MCP client starts `npx -y @pi-outpost/mcp office`
- **THEN** the server answers `initialize` and lists the same `pptx_*` and `docx_*` tools as `pi-outpost mcp office`, confined to the folder the client starts it in

### Requirement: FullPackageKeepsItsMcpCommand

`pi-outpost mcp office` SHALL keep working unchanged in the full pi-outpost package.

#### Scenario: FullPackageUnchanged
- **GIVEN** pi-outpost installed
- **WHEN** `pi-outpost mcp office --help` runs
- **THEN** it shows the pi-outpost usage and the same options as the standalone package
