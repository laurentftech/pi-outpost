# Design

## Context

pi-outpost ships as an npm package on Node, which is the functional reference, and as executables made from the same
bundle: by Node (`--build-sea`), and now by Bun, ahead of time. Compiled by Bun it is ready in 0.65 s with 71 MB at rest,
against 1.95 s and 305 MB. A bundle holds JavaScript only, so executables lacked whatever is a native module, a file of
its own or a folder.

## Goals / Non-Goals

**Goals:** every executable does what the npm package does, and one command compiles the native one.

**Non-Goals:** an npm package holding the native program (`native-windows-package`), and what a release attaches.

## Decisions

**Extensions never import from disk natively.** The jiti bundled in the executable refuses native imports other than
Node's own modules, and falls back to the program's copy of the SDK. The build fails if jiti no longer has the expected
shape, as for the existing patches in `sea-inline-assets.mjs`.

**The RPC tools are imported by Node, not translated by pi.** Written far from any `node_modules`, they could not name
the SDK, and pi translated 7.6 MB before running them: 11 s of the 15 allowed. A small entry now hands them pi's SDK;
starting a real child went from 14 s to 4 s.

**The program reads neither `.env` nor `bunfig.toml` where it starts.** The latter names code to run first, and the agent
may write in that folder. `--aot` does so by default; the build asks for it explicitly.

**Node is the reference; executables follow.** What a bundle cannot hold sits beside the program, in one folder, `pi-outpost-files`, every
feature looks in after its usual place (`office/src/beside.ts`). It is told to the RPC process, which runs from elsewhere.
The speech engine's process is the program itself when there is no Node, exchanging JSON: Bun and Node share no other format.
Remaining difference: a release executable is one file. `native-windows-package` plans an archive.

**Extensions find Node under `process.execPath`.** They start language servers and sub-agents with it, and in an
executable it names pi-outpost, which refuses the script. pi-outpost keeps its own path aside, then sets it to the Node
found on the `PATH`. Such a child loads the guard from `NODE_OPTIONS`, so it is confined as with the Node version.
- *Running the script with the executable itself:* rejected. Bun ignores `NODE_OPTIONS`, so the guard would not load and
  a sub-agent would run unconfined.

**`build-exe --native` finds Bun and never fetches it.** It looks at `--bun <path>`, then the installed
`@oven/bun-<system>` package, then the `PATH`, and accepts only the pinned version. The message suggests
`npm install -g @oven/bun-<system>@1.5.0`, which holds the compiler and needs no script. It shares the bundle, the
placement of files and the final run with `build-exe`.

## Risks / Trade-offs

- [Another path leads an extension to a second SDK] → the confinement tests run on both executables.
- [No Node on the `PATH`] → helpers of extensions do not start; documented. They never start unconfined.
- [`build-exe --force` replaces folders of the user's] → companion files go to a folder of their own.
- [Bun's ahead-of-time compiler is experimental] → exact version pinned, and only on request.
- [CI does not run the wire tests on executables] → run by hand with `PI_OUTPOST_TEST_EXE`; the release job of
  `native-windows-package` will.
