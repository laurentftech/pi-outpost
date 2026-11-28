# Spec Delta

## ADDED Requirements

### Requirement: ProjectAutomationIsReadOnlyToAConfinedCommand

At the writable root, `.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky`, `.pi`, `.gitmodules`,
`.mcp.json` and `.envrc` SHALL be readable and SHALL NOT be writable by a confined command, under
every runner, unless a write grant names the path or a folder holding it (no grant names `.pi`),
or `sandbox.automationWritable: true` is configured. The terminal SHALL NOT be held.

#### Scenario: AConfinedCommandCannotWriteWhatAnEditorRuns
- **GIVEN** a project whose root holds `.vscode/settings.json`, `.claude/settings.json` and `.gitmodules`, and the agent's shell confined by a runner
- **WHEN** a command writes `.vscode/tasks.json`, edits `.claude/settings.json`, appends to `.gitmodules`, then writes `src/a.txt`
- **THEN** the first three writes are refused, the three files read back unchanged, and `src/a.txt` is written

#### Scenario: PlumbingAsksForAGrant
- **GIVEN** the same project
- **WHEN** the agent runs a command writing `.vscode/tasks.json` with `run_with_grant` naming `<root>/.vscode` for write
- **THEN** the user is asked, the dialog says the grant lets the command change what an editor or tool runs, and once approved the file is written

#### Scenario: TheConfigurationLeavesAutomationWritable
- **GIVEN** `sandbox.automationWritable: true` in the configuration file
- **WHEN** a command writes `.vscode/tasks.json` and `.envrc`
- **THEN** both are written, with no grant asked

#### Scenario: TheCanarySeesWritableAutomation
- **GIVEN** a runner whose policy leaves `<root>/.vscode` writable while it claims to hold it read-only
- **WHEN** the confinement canary runs
- **THEN** the shell is not shown as confined, naming the write that got through

### Requirement: AnAbsentAutomationPathIsHeldWhereTheRunnerCan

An automation path absent when a command starts SHALL be held too where the runner can hold a path
that does not exist; `sandbox doctor` SHALL name a configured runner that cannot.

#### Scenario: AnAbsentAutomationPathIsHeldWhereTheRunnerCan
- **GIVEN** a project root with no `.vscode` and no `.envrc`, and a runner that can hold an absent path
- **WHEN** a command creates `.vscode/tasks.json` and `.envrc`
- **THEN** both are refused, and `sandbox doctor` names any configured runner that cannot hold an absent path
