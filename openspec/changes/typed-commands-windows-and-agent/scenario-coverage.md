# Scenario coverage — typed-commands-windows-and-agent

One capability, `user-shell-commands`, 2 scenarios.

## user-shell-commands

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AWindowsPathRunsAsTyped | covered | `server/test/userBashWire.test.mjs`, "AWindowsPathRunsAsTyped: on Windows a typed command runs in the terminal's PowerShell, so a path's backslashes reach it" (runs on Windows CI): a real server runs `tools\hello.cmd world` and the page receives `hello-from-cmd world`, exit code 0. `server/test/userShell.test.ts`, "AWindowsPathRunsAsTyped: the unconfined shell is the terminal's — PowerShell on Windows unless terminal.shell names a bash", and "TheTerminalsShellRunsIt: unconfined, the terminal's local operations — after an extension's own, as in pi". |
| TheAgentKnowsTheUserCanRunACommand | covered | `server/test/system-prompt.test.ts`, "tells the agent the user can type a command with !, where it runs, and when to hand one over that way": PowerShell on Windows, the configured bash, bash under rpc, the terminal's sandbox, the agent's shell; nothing without a shell or the web context. |
