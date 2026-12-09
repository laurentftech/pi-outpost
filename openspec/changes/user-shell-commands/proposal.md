## Why

In pi's terminal, a message that begins with `!` is not a message: `!ls` runs `ls` in the shell and
records the command and its output in the conversation, where the model reads them on its next turn;
`!!ls` does the same and keeps the output out of the model's context. The editor's border turns
green while the text begins with `!`, so the user sees that Enter will run a command, not ask one.

pi-outpost never had it. Its composer sends the text to `session.prompt()`, which does not know the
prefix — only pi's interactive mode does — so `!ls` went to the model as a question, and the user
who knew pi concluded that the feature was broken.

## What Changes

- The composer recognises `!command` and `!!command` as pi's terminal does: while the text begins
  with `!`, its frame and text turn green and a label says it is a shell command (and, for `!!`,
  that the output stays out of the model's context). Enter sends the command, not a prompt.
- The server runs the command in the session's own shell, with exactly the operations the agent's
  shell tool runs with: confined where the agent's is confined, refused where the agent has no
  shell. A command typed by the user can never reach further than one the agent could run.
  An extension's `user_bash` handler is honoured, as in pi.
- The output streams to every page; the result is recorded in the session as pi records it
  (`bashExecution`), so it stays in the conversation after a reload and the model reads it on its
  next turn (unless `!!`). No turn starts.
- A command can be stopped. A command is refused while a turn runs or another command runs.

## Capabilities

### New Capabilities

- `user-shell-commands`: `!` and `!!` in the composer, how the command runs, and how it is shown.

## Impact

`shared/src/protocol.ts` (a `bash` chat item, `user_bash` / `abort_user_bash` from the page,
`user_bash_start` / `user_bash_output` / `user_bash_end` from the server); `server/src/userShell.ts`
(new: which shell a typed command runs in), `server/src/sandbox.ts` (the shell tool carries its
operations), `server/src/agentRuntime.ts`, `server/src/embeddedRuntime.ts`, `server/src/convert.ts`,
`server/src/index.ts`; `ui/src/components/Composer.tsx`, `ui/src/components/BashExecutionCard.tsx`
(new), `ui/src/useAgent.ts`, `ui/src/App.tsx`, `ui/src/export/conversationHtml.ts`; `docs/`.

The `rpc` agent runtime does not offer it: a command there is refused with a message naming the
runtime, like every other capability one runtime lacks.
