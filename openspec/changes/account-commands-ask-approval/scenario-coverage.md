# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| AnAccountCommandRunsNoExtensionTheUserDidNotAllow | covered | `server/test/cliCommandsProcess.test.mjs`: the real command in a directory with a planted extension that leaves a trace; `logout`, and `login` on a pseudo-terminal (not on Windows). Both failed before the change |
| AnAllowedExtensionServesTheAccountCommands | covered | `server/test/cliCommandsProcess.test.mjs`: allowed, it leaves its trace and nothing is said to be left out |
