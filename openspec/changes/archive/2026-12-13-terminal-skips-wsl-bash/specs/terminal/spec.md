# Spec Delta

## ADDED Requirements

### Requirement: WSL's bash is not Git Bash

On Windows, Git Bash detection SHALL NOT take WSL's launchers (`bash.exe` in `System32`, `Sysnative` or `WindowsApps`), even when they answer as bash, and SHALL still find a Git Bash on the `PATH` elsewhere.

#### Scenario: WslBashIsNotGitBash
- **GIVEN** a Windows host whose `PATH` holds a `bash.exe` in `System32` that answers as bash, and no Git Bash in its usual folders
- **WHEN** the terminal looks for Git Bash
- **THEN** it finds none; with the same bash also in another folder of the `PATH`, it takes that one
