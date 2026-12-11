# Scenario coverage — typed-commands-windows-and-agent

Two capabilities: `user-shell-commands`, 2 scenarios; `terminal`, one modified requirement with its scenarios.

## user-shell-commands

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AWindowsPathRunsAsTyped | covered | `server/test/userBashWire.test.mjs`, "AWindowsPathRunsAsTyped: on Windows a typed command runs in the terminal's PowerShell, so a path's backslashes reach it" (runs on Windows CI): a real server runs `tools\hello.cmd world` and the page receives `hello-from-cmd world`, exit code 0. `server/test/userShell.test.ts`, "AWindowsPathRunsAsTyped: the unconfined shell is the terminal's — PowerShell on Windows unless terminal.shell names a bash", and "TheTerminalsShellRunsIt: unconfined, the terminal's local operations — after an extension's own, as in pi". |
| TheAgentKnowsTheUserCanRunACommand | covered | `server/test/system-prompt.test.ts`, "tells the agent the user can type a command with !, where it runs, and when to hand one over that way": PowerShell on Windows, the configured bash, bash under rpc, the terminal's sandbox, the agent's shell; nothing without a shell or the web context. |

## terminal

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| InstalledShellsOnly | covered | Unchanged: `server/test/terminalShells.test.ts`, "InstalledShellsOnly: missing executables and duplicate paths are excluded" and "InstalledShellsOnly: directories and removed executables cannot be selected". |
| PowerShellByDefault | covered | `server/test/terminalShells.test.ts`, "PowerShellByDefault: Windows starts PowerShell 7 where it is installed, else Windows PowerShell, else cmd; confined, Windows PowerShell" (`windowsDefaultShell`), and "PowerShellByDefault: on this Windows host, the default is PowerShell 7 when it is installed, never Git Bash" (Windows CI, where PowerShell 7 is installed). |
| ConfiguredShellWins | covered | Unchanged: `server/test/terminalShells.test.ts`, "ConfiguredShellWins: the configured shell and arguments stay first". |
| ChooseShellPerTab | covered | Unchanged: `ui/src/components/TerminalPanel.test.tsx`, "ChooseShellPerTab: the selected shell applies only to new tabs". |
| ShellListChanges | covered | Unchanged: `ui/src/components/TerminalPanel.test.tsx`, "ShellListChanges: a disappeared choice resets to the server default". |
| UnknownShellIsRefused | covered | Unchanged: `server/test/terminalWire.test.mjs`, "UnknownShellIsRefused: only advertised shell identifiers may be opened". |
| ConfinedChoicesStayConfined | covered | Unchanged: `server/test/terminalShells.test.ts`, "ConfinedChoicesStayConfined: Windows never offers Git Bash under a runner". |
