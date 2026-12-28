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
- *Optional dependency of `pi-outpost`:* rejected. Every Windows user would download 130 MB, and the Node launcher it
  needs holds 57 MB.
- *Compiling in `postinstall`:* rejected. The script is blocked by default, takes 45 s and 1.65 GB of memory, and leaves
  each machine with a program nobody tested.
- *Program without its runtime (`--no-compile-runtime`):* rejected. It saves 80 MB of 274, and then needs exactly the
  same Bun installed.

**The command is `pi-outpost-native`.** Two global packages cannot both own `pi-outpost`.

**Native modules are ordinary dependencies.** `koffi` and `node-pty` at the versions `pi-outpost` uses; both ship
prebuilt Windows files, so their blocked scripts do not matter. koffi was verified this way. The program does not yet
find `node-pty` there: it must look beside itself, as `mxcSdk.ts` does for koffi.

**One job, one line per system.** The release already builds its executables on Windows x64, Linux x64 and macOS arm64;
the native build uses the same matrix, as Bun compiles only for the system it runs on. Packages are named alike:
`native-windows-x64`, `native-linux-x64`, `native-macos-arm64`. A system is added to the published ones when its
confinement and wire tests pass there. Local compilation stays on Windows, where an internal registry may need it.

**The release job gates `publish`.** It builds, runs `sandbox doctor` and the confinement tests against the program,
packs, installs the archive with scripts blocked, and hands that archive to `publish`.

## Risks / Trade-offs

- [Bun's ahead-of-time compiler is experimental] → exact version pinned, never the default, Node version untouched.
- [An antivirus or an application control rule blocks an unsigned program] → documented, with the Node version as the
  way out. Compiling locally does not help: that program is unsigned too.
- [An internal registry refuses a 130 MB package] → `build-exe --native`, if it accepts Bun, which is as large.
- [Linux: a program built on the runner needs a C library at least as recent] → the oldest supported distribution is
  tried in a container before publishing, and named in the documentation.
- [macOS kills a program whose signature does not match] → signed ad hoc like the current executable, then run.
- [Updating while the server runs leaves files npm cannot remove] → npm warned but the update worked; `update` says to
  restart.

## Migration Plan

1. The maintainer publishes a first version of the new package by hand, then registers `release.yml` as its trusted
   publisher.
2. Publish on the `beta` channel, and try it on a second machine.
3. Publish on `latest`. To roll back, deprecate the version: `pi-outpost` is not affected.

Later, in a change of its own, the native program may take the place of the Node one under `pi-outpost`. That needs
the three packages, a launcher choosing between them, a fallback to Node where the
program is blocked, and Bun's compiler out of its experimental stage. Nothing here prevents it: both are built from the
same source.

## Open Questions

- Which signing service to use. Signing adds a step to the release job and changes nothing else.
