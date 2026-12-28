## Why

Opening a binary file from the file tree shows an empty page with "preview not supported". The user wants the file, and
the machine often has a program for it: a CAD part, a Visio drawing, an archive.

## What Changes

- Opening a file from the tree (double-click, Enter, **Open**) hands a binary one to its associated application. What was
  shown before stays on screen, and no tab is left.
- Nothing starts when the file is itself a program, since the agent may have written it and it would run outside the
  sandbox. The menu's **Open with associated app** stays the deliberate way.
- Nothing starts for a browser on another machine: the program would open on the server's screen. The viewer says to
  download the file.
- A binary file above the preview limit is recognised as one, instead of being refused for its size.
- Word, Excel and PowerPoint files are binary: they open in Office. Pictures and PDFs stay in the viewer.

## Capabilities

### Modified Capabilities

- `file`: opening from the tree.

## Impact

`server/src/nativeOpening.ts` (new), `fileBrowserMessageHandlers.ts`, `index.ts`; `read_file` gains the optional `orOpen`,
which an older server ignores. `ui/src/useAgent.ts`, `App.tsx`.
