## Why

When the agent rewrites a document, what it held before is gone unless the folder is a git repository with that state
committed. Most engineering folders are not: they hold Word and PowerPoint files, spreadsheets, diagrams and plans.
Undoing a bad rewrite today means asking the agent to redo the document from memory. Only a deletion made from the
Files tree can be undone, for a day at most.

## What Changes

- Before a file is replaced by one of the agent's tools or by a save in the viewer, its content is kept as a version.
- Before a shell command, the files the agent has read or written and those the user has opened are kept if they
  changed since their last version, so a script that overwrites one of them does not lose it.
- The viewer gets a **Versions** list: when, who changed the file next, the size. A version can be compared
  with the current file when it is text, downloaded, or restored. Restoring keeps the current content first.
- Versions are kept outside the project, for a limited time and size set in the configuration, and can be
  turned off or erased.

Works the same with and without git, and for any file type.

## Not in this change

- Versions of files a script changes that nobody opened or read before: their earlier content was never seen.
- Finding a deleted file again from the tree, and undoing a whole turn at once. Both can be built on these versions.
- A visual comparison of two Word or PowerPoint versions.

## Impact

- New: `server/src/fileVersions.ts` (store), a hook beside `server/src/pendingWrites.ts`, a versions panel in the viewer
- `shared/src/protocol.ts`: list, compare, restore and erase messages; `server/src/fileBrowserMessageHandlers.ts`
- `server/src/config.ts`: a `versions` section; docs: `configuration.md`, `features.md`, `how-to.md`, `sandboxing.md`
