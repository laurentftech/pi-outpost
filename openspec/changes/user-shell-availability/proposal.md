## Why

The composer offers `!` and `!!` to every session: its placeholder says "! for shell", `!ls` takes the
shell colour, and Enter sends the command. In a session with no shell — the RPC runtime, which runs
none, or an embedded session whose agent has no shell tool, or whose shell comes from an extension
that does not run typed commands — the server then refuses it. The user is promised something the
session cannot do, and learns so only after trying. Seen on the embed bench, whose sessions run the
fake RPC child.

## What Changes

- A command typed with `!` follows the terminal's settings, since it is the user's own hand as the
  terminal is. With `terminal.enabled`, it runs in an unconfined shell, as pi's terminal runs `!`, and
  under the rpc runtime too, through Pi's RPC `bash`. With `terminal.sandbox`, it runs through that
  runner. With the terminal off, it keeps running in the agent's shell. It has no timeout: the user
  stops it.

- The server tells the page whether the session can run a command typed with `!`: in the session's
  state, and again when its extensions are bound, since an extension may supply the shell.
- Where it cannot, the composer does not advertise `!` in its placeholder, does not take the shell
  colour, and says under the text that the session has no shell; Enter runs nothing and sends nothing,
  and the text stays in the composer.
- A lone `!` is still an ordinary message. The server's refusal stays, for a page that sent before it
  heard.

## Impact

- `shared/src/protocol.ts`, `server/src/agentRuntime.ts`, `server/src/embeddedRuntime.ts`,
  `server/src/rpcRuntime.ts`, `server/src/piRpcProcess.ts`, `server/src/terminalCommand.ts` (new),
  `server/src/confinedBash.ts`, `server/src/userShell.ts`, `server/src/index.ts`, `ui/src/useAgent.ts`, `ui/src/App.tsx`,
  `ui/src/components/Composer.tsx`.
- Documentation: `docs/how-to.md` (where `!` runs), `docs/sandboxing.md` and `docs/configuration.md`
  (`terminal.enabled` and `terminal.sandbox` now govern `!` too).
