# Spec Delta

## ADDED Requirements

### Requirement: AgentWritesToProjectAutomationNameTheGrant

The agent's file-writing tools SHALL refuse a write to a path held as project automation
(`ProjectAutomationIsReadOnlyToAConfinedCommand` in `sandbox-runner-bash`), through a symbolic link
too, unless `sandbox.automationWritable: true` is configured. The reason SHALL name the path as run
by an editor or tool, and `run_with_grant` as the way to change it once the user approves. Reading
SHALL remain allowed; the file browser is not held.

#### Scenario: WriteToAutomationNamesTheGrant
- **WHEN** the agent writes `.vscode/tasks.json` or edits `.claude/settings.json` with the file tools
- **THEN** each is refused, the reason names `run_with_grant`, and nothing changes on disk

#### Scenario: AutomationStaysReadableToTheFileTools
- **WHEN** the agent reads `.vscode/settings.json`
- **THEN** it gets its content
