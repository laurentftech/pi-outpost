# Proposal

## Why

Some teams hand out their own pi-outpost with a fixed set of extensions, one of them private. Today that means a program
plus an installation of packages on each machine, whose versions drift. `sea-extensions.ts` can already put an extension
inside, but only by editing the source and rebuilding everything.

It is also slow. On one Windows 11 machine, with three real extensions (OpenLore, pi-lens, pi-mcp-adapter), the program
compiled by Bun is ready in 2.5 s when it reads them from disk, 1.1 s when they are compiled in, and 0.5 s without them
(medians of four starts). The first start after an installation, once measured, took 8.1 s from disk.

## What Changes

- `pi-outpost build-exe --native` takes `--with-extension <path>`, once per extension, and compiles those into the program.
  What they read beside them (data files, native modules, their packages) is placed in the program's `pi-outpost-files` folder.
- The skills and prompts such a package declares come with it.
- A built-in extension is turned off as pi's own are: `"extensions": ["-builtin:<name>"]` in the settings.
- When the same package is also installed, the installed one runs and the built-in one does not.
- Settings lists the extensions built into the program apart from the installed packages: name, version, whether each runs,
  and no update or removal, since they change with the program.
- `sea-extensions.ts` and its page in the documentation go: this replaces them.

## Capabilities

### New Capabilities
- `built-in-extensions`: compiling chosen extensions into the native program, running them there, and telling them apart from installed ones

### Modified Capabilities

None. `standalone-executable` and `pi-package-updates` keep their requirements: without the option, nothing changes.

## Impact

- `server/src/nativeBuild.ts`, `cli.ts`, `exeCompanions.ts`; new `server/src/bundleExtensions.ts` (build) and `server/src/builtInExtensions.ts` (run time)
- `server/src/index.ts`, `rpcResourceArgs.ts`; `shared/src/protocol.ts` (one optional field)
- new `ui/src/components/BuiltInExtensions.tsx`, `SettingsMenu.tsx`, `useAgent.ts`
- `docs/sea-packaging.md`, `docs/command-line.md`, `docs/development.md`; CI fetches Bun for the server's tests
- No new dependency: Bun, which the build already requires, bundles the extensions.
