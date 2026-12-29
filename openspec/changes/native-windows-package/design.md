# Design

## Context

The exploration compiled the bundle the npm package already ships (`dist/pi-outpost.sea.mjs`) with Bun 1.5.0
`--compile --aot --aot-allow-code-from-disk`. Measured on one Windows 11 machine with 4 cores:

| | Node | current executable | native |
|---|---|---|---|
| ready | 1,995 ms | 1,955 ms | 653 ms |
| memory at rest | 310 MB | 305 MB | 71 MB |
| private memory after 40 turns | 462 MB | 470 MB | 105 MB |

All 362 wire tests that apply pass on both executables.

What `executables-match-node` built is used as it is: detection, companion files, `build-exe --native`.

Constraints:
- npm 12 and Bun block dependency install scripts by default (`npm-install-security`).
- Bun compiles ahead of time only for the platform it runs on.

## Goals / Non-Goals

**Goals:** a native program that npm installs, and one bundle for every executable.

**Non-Goals:** making the native program the default; replacing the release executables; an in-place
switch from one to the other.

## Decisions

**A package of its own, with the `.exe` as its command.** npm 12, `npx` and Bun were tried with a package whose `bin` is
the `.exe`: all three ran it, and the sandbox was verified with every install script blocked.
- *Optional dependency of `pi-outpost`:* rejected. Every Windows user would download 110 MB, and the Node launcher it
  needs holds 57 MB.
- *Compiling in `postinstall`:* rejected. The script is blocked by default, takes 45 s and 1.65 GB of memory, and leaves
  each machine with a program nobody tested.
- *Program without its runtime (`--no-compile-runtime`):* rejected. It saves 80 MB of 274, and then needs exactly the
  same Bun installed.

**The command is `pi-outpost`.** One name to learn, and the one the documentation uses. Two global packages cannot both own
it: npm refuses the second with `EEXIST` and leaves the first as it was, so one replaces the other.
- *A command of its own, `pi-outpost-native`, to install both side by side:* what 0.90.0 did. Rejected since: a longer name
  every day, for a comparison few make. It is kept as a second name, so that nothing that types it breaks.

**Native modules are ordinary dependencies.** npm leaves `node_modules` out of an archive, and a registry serves them
like any package. Their versions are exact, those the program was built and tried with. They ship prebuilt Windows files,
so their blocked scripts do not matter. The program finds them from its own folder upwards, wherever npm or Bun put them.

**The bundle is compiled from a temporary folder.** The program remembers where its source was, and looks there first:
compiled in the checkout, it took native modules from the build machine and no test could tell.

**The manifest is generated.** Its version is `pi-outpost`'s, so they cannot differ. The folder is not a workspace: npm
would refuse to install the repository on Linux and macOS.

## Risks / Trade-offs

- [Bun's ahead-of-time compiler is experimental] → exact version pinned, never the default, Node version untouched.
- [An antivirus or an application control rule blocks an unsigned program] → documented, with the Node version as the
  way out. Compiling locally does not help: that program is unsigned too.
- [An internal registry refuses a 110 MB package] → `build-exe --native`, if it accepts Bun, which is as large.
- [Updating while the server runs leaves files npm cannot remove] → npm warned but the update worked; `update` says to
  restart.
