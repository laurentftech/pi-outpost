# Scenario coverage — terminal-on-by-default

One capability, `config`, 3 scenarios. The two kept unchanged keep their existing tests; the
modified one is covered at the configuration and at the wire.

## config

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| DefaultConfigurationEnablesTerminal | covered | `server/test/config.test.ts`, "the terminal is on unless the file, a flag or the variable turns it off": no section gives `{ enabled: true }`, a section without `enabled` is on and unconfined. `server/test/terminalWire.test.mjs`, "a server that says nothing of the terminal advertises one and opens it": the snapshot advertises it, unconfined, and opening it meets no configuration refusal. `e2e/terminal.spec.ts`, "Integrated Terminal (on by default)", against a server whose configuration has no `terminal`. |
| Command-line flag and environment variable override | covered | `server/test/config.test.ts`, same test: `--no-terminal` and `PI_OUTPOST_TERMINAL=0` turn it off, `--terminal` and `PI_OUTPOST_TERMINAL=1` turn it back on over a file that turned it off. `server/test/terminalWire.test.mjs`, "PI_OUTPOST_TERMINAL=0 leaves it off, so the variable is a switch and not a mere presence". |
| Sandbox lock prevents terminal tampering | covered | `server/test/terminalWire.test.mjs`, "a locked terminal cannot be switched on from the client, because no wire path exists". |
