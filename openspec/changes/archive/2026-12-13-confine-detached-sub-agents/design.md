## Decisions

**Load with the process, through `NODE_OPTIONS`.** The server adds `--import=<guard>` to its own environment. Extensions hand theirs to what they start, so any Node process they start loads the guard before anything else, without a word of theirs. The guard does nothing until pi's SDK is loaded; it then reaches `AgentSession` and `DefaultResourceLoader` through a load hook (`module.registerHooks`), and treats them as `childSessions.ts` treats the server's. Patching one extension's launcher would cover that extension, in that version.

**The tools run in the server.** The other process gets each tool's name and description; a call is sent to the server over a local socket, and the project's own tool runs it. There is one implementation of the sandbox, with its grants, its runner and its rules as they are at that moment. Rebuilding the tools over there would need the whole server in a second process, and its settings would age.

**Fail closed.** No state file, no answering server, no known project, or a pi without the two classes: no tool, or no session. Never pi's own.

**Only pi's tool names are relayed.** The tools that ask the user to widen the sandbox stay with the project's own session, as for sub-agents in the server.

**Who may ask.** The socket's address and a random token are in a file under the agent directory, which no confined command can read. A process that has them gets confined tools.

**What the user starts is left alone.** The guard is taken out of the environment of terminals, of commands typed with `!`, of commands approved to run outside the sandbox, of pi-outpost's own `pi --mode rpc`, and of a restarted server. Confined commands never had it: their environment is a list of names.

**One plain file.** The guard is written from the bundle to the agent directory, named by its content: a bundled server has no file of its own beside it, and a process that outlives the server may start others.

## Limits

- A pi that does not run on Node (its standalone executable, built with Bun) ignores `NODE_OPTIONS`. So does one bundled inside another program, whose files are not recognised. The documentation says so.
- An extension's own code is not confined, here as before: it can clear its environment.

`record_decision` was unavailable (OpenLore's native binding failed to load); this file is the record.
