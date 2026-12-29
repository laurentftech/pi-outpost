# Spec Delta

## MODIFIED Requirements

### Requirement: OnWindowsAConfinedTerminalOpensANativeShell

On Windows, when no shell is configured, a confined terminal SHALL open PowerShell (or `cmd` where
PowerShell is absent) rather than Git Bash, whatever Git Bash is installed: older ones cannot start inside the sandbox
runner, and the terminal does not tell them apart. A shell named in `terminal.shell` SHALL still be used as configured.

#### Scenario: OnWindowsTheConfinedShellIsPowerShell
- **GIVEN** a Windows host with Git Bash installed, the terminal confined and no `terminal.shell`
- **WHEN** a terminal is opened
- **THEN** its shell is PowerShell, not Git Bash
- **AND** with `terminal.shell` set, that shell is used instead
