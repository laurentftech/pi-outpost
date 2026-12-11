# Proposal

## Why

The composer's `/` palette completes a command's name and stops at the first space. Pi lets an
extension command complete its arguments too (`getArgumentCompletions`), and pi's terminal shows
them; pi-outpost never asks. What that leaves out is most of what extension commands do:

- **pi-mcp-adapter** (7.0.1), which the maintainer runs at the office because pi's built-in MCP
  loses servers on Windows, completes `/mcp` with `reconnect`, `enable`, `disable`, `logout`,
  `token`, `tools`, `status`, `tasks stop <key>`, and each server's name after them. In
  pi-outpost none of it is offered, so reconnecting a dropped server means knowing the
  subcommand and the server's exact name by heart.
- **pi's built-in MCP** completes `/mcp login|logout|reconnect <server>`, each server described
  by its state ("needs sign-in", "connected").
- Any other extension's command with arguments is in the same position.

Both MCP extensions see pi-outpost as a non-terminal host (`ctx.mode` is `rpc`), so their
full-screen managers never show here; the text subcommands are what works, and completion is what
makes them usable.

## What Changes

- The command list tells the composer which extension commands complete their arguments.
- Once a command's name and a space are typed, the composer asks the server for that command's
  completions of the text typed so far. The server asks the command (embedded runtime), bounded in
  time and size, and answers with the request it answers, so a late answer to an older text is
  dropped.
- The palette lists the completions like it lists commands: arrow keys, Enter or Tab, click,
  Escape. Picking one replaces the arguments with its value, as pi's terminal does; a value ending
  in a space asks for the next completions. A completion equal to what is already typed is not
  offered again, so Enter then sends the command.
- A command the deployment's command policy refuses is never asked.

## Non-goals

- A dedicated MCP panel (state, enable/disable, exposure): pi exposes MCP server state only as
  text today; that panel waits for an API upstream.
- The RPC runtime: pi's RPC protocol has no completion request. Its commands are listed without
  completions, as now.
- pi's built-in MCP losing servers on Windows is not investigated here.

## Capabilities

### New Capabilities

- `slash-argument-completions`: completing an extension command's arguments in the composer.

## Impact

- `shared/src/protocol.ts` (`CommandInfo.completesArguments`, request and answer messages).
- `server/src/embeddedRuntime.ts` (list the flag; ask the command), `agentRuntime.ts`,
  `server/src/index.ts` (route, policy), `commandPolicy.ts` reused.
- `ui/src/useAgent.ts`, `ui/src/components/Composer.tsx`.
- Docs: the composer section of `docs/how-to.md`.
