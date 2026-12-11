# Tasks

- [x] 1 Default `terminal.enabled` to `true` in `server/src/config.ts`, with or without a `terminal` section. Verify: `server/test/config.test.ts`, "the terminal is on unless the file, a flag or the variable turns it off".
- [x] 2 The default server advertises and opens the terminal; turned off, it refuses. Verify: `server/test/terminalWire.test.mjs`, "a server that says nothing of the terminal advertises one and opens it" and "a server with the terminal turned off advertises none and refuses to open one".
- [x] 3 CLI help and docs.
