# office-mcp-server Specification

## Purpose
Serves pi-outpost's Word and PowerPoint tools, with their skills, to other agents over MCP, held to one folder.

## Requirements

### Requirement: OfficeToolsOverMcp

`pi-outpost mcp office` SHALL serve over MCP on stdio the Word and PowerPoint tools the agent has in pi-outpost,
built from the same definitions, with their guidelines in the server's instructions. A failed call, or arguments the
schema refuses, SHALL come back as an error result the agent can read. Only MCP messages SHALL go to stdout.

#### Scenario: AnotherAgentGetsTheOfficeTools
- **GIVEN** an MCP client that starts `pi-outpost mcp office` in a project folder
- **WHEN** it lists the tools and calls `pptx_create`, `docx_create` and `docx_extract`
- **THEN** it gets exactly those tools with pi-outpost's descriptions, the instructions name the skills and carry the tools' guidelines, the deck and the document are written in the project, and the document reads back

### Requirement: OfficeToolsStayInOneFolder

Every path the agent gives SHALL resolve inside one folder: `--root`, or the folder the server starts in.

#### Scenario: PathsStayInTheProject
- **GIVEN** the server started in a project folder
- **WHEN** the agent names a destination or a source outside it
- **THEN** the call is an error result, and nothing is written outside

### Requirement: OfficeCommandRefusesMistakes

A malformed `pi-outpost mcp` command SHALL start no server.

#### Scenario: MistakesStartNothing
- **GIVEN** `pi-outpost mcp` with no server, another server, an unknown option, an option without its value, an unknown renderer, or a template that does not exist
- **WHEN** it runs
- **THEN** it says what is wrong on stderr, writes nothing to stdout, and exits 2

### Requirement: OfficeSkillsGoWithTheTools

The server SHALL serve the skills `pptx-from-template` and `docx-from-template`, identical to the ones pi-outpost
ships, through the MCP skills extension. `--write-skills <folder>` SHALL copy them into `<folder>/<skill>/SKILL.md`
and exit. Where they cannot be read, the server SHALL still serve every tool, and say on stderr that the skills are not
served.

#### Scenario: TheSkillsComeWithTheServer
- **GIVEN** a client that supports the skills extension
- **WHEN** it lists and reads the server's skills
- **THEN** it gets the two skills, verified, with the text pi-outpost ships

#### Scenario: TheSkillsCanBeCopied
- **GIVEN** a project folder
- **WHEN** `pi-outpost mcp office --write-skills .opencode/skills` runs in it
- **THEN** both `SKILL.md` files are written there, identical to the shipped ones, and each path is printed

#### Scenario: TheToolsStayWithoutTheSkills
- **GIVEN** an installation whose skills cannot be read
- **WHEN** the server starts
- **THEN** it serves every tool, offers no skills, and warns once that the two skills are not served
