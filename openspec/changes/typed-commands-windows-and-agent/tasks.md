# Tasks

- [x] 1 Unconfined on Windows, a typed command runs in PowerShell, or in the bash `terminal.shell` names. Verify: `server/test/userShell.test.ts`, "AWindowsPathRunsAsTyped: …" and "TheTerminalsShellRunsIt: unconfined, the terminal's local operations …"; `server/test/userBashWire.test.mjs`, "AWindowsPathRunsAsTyped: …" (Windows CI).
- [x] 2 The system prompt says where `!` runs, and asks for commands meant for the user as `!command`. Verify: `server/test/system-prompt.test.ts`, "tells the agent the user can type a command with !, …".
- [x] 3 Unconfined on Windows, the terminal panel opens PowerShell 7 where it is installed. Verify: `server/test/terminalShells.test.ts`, "PowerShellByDefault: …" (both).
- [x] 4 Docs: `docs/how-to.md`, `docs/configuration.md`.
