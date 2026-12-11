# Design

## Context

- `EmbeddedRuntime.commands()` lists extension commands from `extensionRunner.getRegisteredCommands()`,
  prompt templates and skills; `offeredCommands()` filters them by the command policy.
- The composer opens its palette only while the text is `/` and a name with no space
  (`/^\/(\S*)$/`); a mention after `@` asks the server (`search_files`, answered with the query it
  answers) and shows results only when that query is still the one typed.
- Pi's command type: `getArgumentCompletions?(argumentPrefix) => AutocompleteItem[] | null | Promise<…>`,
  `AutocompleteItem = { value, label, description? }`. Pi's terminal replaces the whole argument
  text with `value` (pi-tui `applyCompletion`).

## Decisions

### D1 — Mark completing commands in the list

`CommandInfo` gains `completesArguments?: true`, set for an extension command whose resolved
command has `getArgumentCompletions`. The composer asks only for those: a template or a command
without completion costs no round trip per keystroke.

### D2 — Request and answer, keyed by what they answer

Client: `{ type: "complete_command_arguments", requestId, name, argumentPrefix }`.
Server: `{ type: "command_argument_completions", requestId, name, argumentPrefix, items }`.

The composer keeps the latest answer and shows it only when its `name` and `argumentPrefix` are
the ones currently typed — the file search's rule, which needs no ordering. Requests are
debounced (100 ms) like the file search.

### D3 — The server asks within bounds

In `index.ts`: refuse (empty answer) unless `commandOffered(name, policy)` and the runtime
offers completion. `AgentRuntime.completeCommandArguments?(name, prefix)`; the embedded runtime
calls `extensionRunner.getCommand(name)?.getArgumentCompletions?.(prefix)` inside a
`Promise.race` with 2 s, catches anything thrown, keeps only array items whose `value` and
`label` are strings (`description` when a string), and at most 100. The RPC runtime does not
implement it.

### D4 — Picking and finishing

The palette shows completions with the same component as commands (label, description;
`value` is what is inserted). Enter or Tab on a completion sets the text to
`/${name} ${value}`; the cursor goes to the end. Items whose `value` equals the typed argument
text (trimmed of trailing spaces on both sides) are dropped before display, so after picking a
final value the palette closes and the next Enter sends. Escape dismisses until the command name
changes or the text leaves the command.

## Risks

- **An extension's completion is slow or heavy.** Bounded by D3; the debounce keeps it to one
  call per pause in typing.
- **A completion relies on state not ready yet** (MCP still connecting). That is the extension's
  answer; pi's terminal shows the same.
