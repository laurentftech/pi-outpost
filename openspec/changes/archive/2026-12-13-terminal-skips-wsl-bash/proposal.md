## Why

Git Bash detection ends with a `bash.exe` looked up on the `PATH`. On Windows that is often WSL's launcher (`System32\bash.exe`, or the alias WSL puts in `WindowsApps`), which answers "GNU bash" to `--version`. On a machine with a working WSL and no Git Bash, the terminal's Git Bash was then a Linux shell, whose paths (`/mnt/c/...`) mean nothing to the server (#154).

## What Changes

- The `PATH` is searched by pi-outpost itself, and a `bash.exe` in `System32`, `Sysnative` or `WindowsApps` is passed over. A Git Bash put on the `PATH` elsewhere is still found.
- With none, no Git Bash is offered, and the terminal keeps PowerShell.

## Capabilities

### Modified Capabilities

- `terminal`: adds `WslBashIsNotGitBash`.

## Impact

`server/src/terminalManager.ts` (`findWindowsGitBash`, new `bashOnPath`), `docs/configuration.md`. The confined terminal and the agent's shell are not affected: they do not use Git Bash.
