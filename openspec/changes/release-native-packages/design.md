# Design

## Context

`native-windows-package` builds the package and proves it from its archive (`npm run check:native`), by hand. Nothing
publishes it yet, and only Windows x64 is built.

## Goals / Non-Goals

**Goals:** every release publishes the native packages it has proven, and no other.

**Non-Goals:** making the native program the default.

## Decisions

**One job, one line per system.** The release already builds its executables on Windows x64, Linux x64 and macOS arm64;
the native build uses the same matrix, as Bun compiles only for the system it runs on. Packages are named alike:
`native-windows-x64`, `native-linux-x64`, `native-macos-arm64`. A system is added to the published ones when its
confinement and wire tests pass there. Local compilation stays on Windows, where an internal registry may need it.

**The release job gates `publish`.** It builds, runs `sandbox doctor` and the confinement tests against the program,
packs, installs the archive with scripts blocked, and hands that archive to `publish`.

**The program is compiled and tried on every system first, by hand.** The `native` job of `release.yml` runs on request
and publishes nothing. It installs the package as a user does, then runs the wire tests on that installation.

**Windows' confinement is proven on Windows 11 for ARM.** GitHub's x64 machines have no process container. The x64 package
runs emulated on `windows-11-arm`, which has one, and `sandbox doctor` verifies it there.

**The terminal is Bun's own on Linux and macOS.** node-pty's ends at once under Bun on Linux. Nothing is then left to
compile at installation on any system. Windows keeps node-pty.

## Risks / Trade-offs

- [GitHub often has no Mac to lend: the job is cancelled after 15 minutes] → a release waiting on it must be able to run
  that job again alone.
- [Linux: a program built on the runner needs a C library at least as recent] → the oldest supported distribution is
  tried in a container before publishing, and named in the documentation.
- [macOS kills a program whose signature does not match] → signed ad hoc like the current executable, then run.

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
