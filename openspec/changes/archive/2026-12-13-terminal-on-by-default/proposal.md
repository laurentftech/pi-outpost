## Why

The terminal panel is how people use pi-outpost on their own machine: a shell beside the agent,
and the shell a `!` command runs in. Off by default, it has to be found in the documentation and
switched on before anyone sees it.

## What Changes

- `terminal.enabled` defaults to `true`. A configuration that says nothing of the terminal, or a
  `terminal` section that leaves `enabled` out, now has one.
- The default terminal stays the user's own shell: unconfined unless `terminal.sandbox` names a
  runner. So with nothing configured, `!` runs in that unconfined shell rather than in the agent's.
- `"terminal": { "enabled": false }`, `--no-terminal` and `PI_OUTPOST_TERMINAL=0` turn it off;
  `sandboxLocks.terminal` keeps the configured value from the interface, as before.
- **Breaking for shared servers.** A server bound off loopback that never mentioned the terminal
  now gives every user holding its token an unconfined shell on it. Operators turn it off, or
  confine it with `terminal.sandbox`. The release notes say so, and the shared-deployment recipe
  in `docs/how-to.md` now turns it off and locks it.

## Impact

- `server/src/config.ts` (defaults and parsing), `server/src/cli.ts` (help).
- Docs: `docs/configuration.md`, `docs/features.md`, `docs/how-to.md`, `docs/command-line.md`,
  `docs/sandboxing.md`.
- Unchanged: a missing `node-pty` binding is reported at startup and by `pi-outpost doctor`, and
  opening a terminal then answers `terminal_error`, as for a terminal switched on before.
