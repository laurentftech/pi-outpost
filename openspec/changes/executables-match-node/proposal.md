# Proposal

## Why

An executable did less than the npm package: no terminal, no bundled skills, no picture of a document's pages, no Mermaid
diagram, no local dictation, and an RPC runtime that did not start. Extensions could not start their helpers. Separately,
the same bundle compiled ahead of time by Bun starts three times faster with a quarter of the memory.

## What Changes

- `build-exe` places beside the executable, in `pi-outpost-files/`, what a bundle cannot hold, and the program finds it.
- `build-exe --native` compiles the program with Bun, on every system a native program is published for. It never downloads Bun.
- In every executable, the RPC runtime starts, codemode cards render, and extensions start their helpers under Node.
- Extensions get the program's own SDK in the native program too, so that their sub-agents stay confined. The executables
  published so far already refuse another copy.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `standalone-executable`: what an executable does and needs beside it, native compilation, and extensions inside it.

## Impact

- **Code:** `server/src/` (`standalone.ts`, `exeCompanions.ts`, `nativeBuild.ts`, `buildExe.ts`, and what looks for files),
  `office/src/beside.ts`, `server/scripts/`, `cli/scripts/build.mjs`.
- **Documentation:** `docs/sea-packaging.md`, `command-line.md`, `configuration.md`, `features.md`, `how-to.md`, `development.md`.
- **Unchanged:** `pi-outpost` on Node, and the executables attached to releases, which are still one file each.
