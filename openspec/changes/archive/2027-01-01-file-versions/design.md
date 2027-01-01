## Context

- Pi awaits an extension's `tool_call` handler before running a tool. The extension that carries pi-outpost's tools runs in both
  runtimes, so one hook sees every call, embedded or RPC. `tool_execution_start` is not enough: nothing waits for it.
- The trash (`server/src/trash.ts`) already keeps user files under `<agentDir>`, outside every project, where the confined agent
  cannot read. It lives in memory and is emptied at each start, so it cannot hold versions.
- The file watcher follows only what is displayed and reports after the fact: the earlier content is already gone.
- PI-Desktop keeps two things: the bytes before each `Write`/`Edit`, for a guarded rollback, and the files a session delivered. It
  does not attribute what a script writes elsewhere, and sets no storage limit.

## Decisions

1. **Keep the content before a change, not after.** The current file is always on disk; what gets lost is what it replaced.
2. **Three moments.** (a) A tool that names the file it writes: `path` or `output_path`. (b) A save or a restore from the viewer.
   (c) A shell command, or any tool that does not say what it writes (an extension's, an MCP server's): the *followed* files, the last
   500 read or written by the agent or opened by the user in this project. The list outlives a restart. A followed file whose identity,
   size and times have not moved since its last copy costs one `stat` and the reading of its descriptions. The command waits ten seconds
   at most for the copies.
   Copying the whole project before each command would cover more and is refused: a documents folder is often several gigabytes.
3. **One version per file and agent turn**, the state before the turn's first change. The user's saves within five minutes make one
   version too: a diagram being arranged is saved at each move.
4. **Storage** under `<agentDir>/outpost-versions/<digest of the file's path>/`: for each version its bytes and a small description,
   the description written last. No index: in the RPC runtime the agent's process and the server both write here, and a shared index
   would need a lock between them. A description that cannot be read hides one version, not the project's.
5. **Bounds**, all in the `versions` section of the configuration, since what is small on one machine is large on another: 30 days, 50
   versions a file, 500 MB in all, 50 MB for one file. The oldest go first; for the total, copies of what a file still holds go before
   them. A file over the limit is listed without its content, so its absence is explained. The whole store is read again only when a
   limit may be passed, at start and hourly: two processes may pass the total in between.6. **Never blocks the work.** A copy that fails is logged and the change goes on: a full disk must not stop the agent. The viewer
   then shows no version rather than a wrong one.
7. **Left out**: `.git`, `.pi`, `node_modules`, and files that hold secrets by name (`.env*`, private keys): a copy would outlive
   the file its owner removes.
8. **Access**: the same confinement as the viewer. A version is reached by project, path and id, never by a storage path, and is
   restored only where the user may write. The agent has no tool to read versions.

## Risks

- Copies of confidential documents outside their project. The configuration guide says where, the bounds limit it, and the panel
  erases a file's versions.
- A renamed or moved file starts a new list; the earlier one is found again only under the old name.
- A write a tool makes to a path it does not name is missed, unless the file is followed and a command comes later.
