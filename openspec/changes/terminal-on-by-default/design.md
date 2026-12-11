## Decisions

- **On everywhere, unconfined by default.** Chosen by the maintainer over two narrower defaults:
  confining the default terminal with the agent's runner, and turning it on only on loopback. The
  terminal is the user's own hand; confinement and exposure stay the operator's settings
  (`terminal.sandbox`, `terminal.enabled: false`, `sandboxLocks.terminal`).
- **No new switch.** The existing flag, variable and key keep their meaning; only the value used
  when none of them is given changes.
