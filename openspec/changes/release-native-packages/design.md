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

**What is proven is what is published.** The `native` job gates `publish`. It compiles, installs the package as a user does
with scripts blocked, unpacks the archive, runs the wire tests on both, and only then leaves the two files. `publish` and
`attach` take those files and build nothing again.

**Windows' confinement is proven on Windows 11 for ARM.** GitHub's x64 machines have no process container. The
`native-confined` job takes the files made on Windows x64 to `windows-11-arm`, which has one and runs them emulated, and
`sandbox doctor` verifies it there. Building on that machine instead would publish a program never run on a real x64.

**One download per system.** The archives replace the single files built on Node: two programs per system would leave the
user to choose between one that does everything and one that lacks its files. `build-exe` stays for whoever builds their
own, and the same job checks that it still works on each system, as nothing else runs it on macOS.

**A package npm does not know is left out, with a warning.** npm registers a trusted publisher only on an existing package.
Failing instead would block every release until the first publication by hand, which itself needs a release's files. Any
other answer than "no such package" stops the release.

**The terminal is Bun's own on Linux and macOS.** node-pty's ends at once under Bun on Linux. Nothing is then left to
compile at installation on any system. Windows keeps node-pty.

## Risks / Trade-offs

- [GitHub often has no Mac to lend: the job is cancelled after 15 minutes] → a release waiting on it must be able to run
  that job again alone.
- [Linux: a program built on the runner needs a C library at least as recent] → the oldest supported distribution is
  tried in a container before publishing, and named in the documentation.
- [macOS kills a program whose signature does not match] → signed ad hoc like the current executable, then run.

## Migration Plan

1. A release attaches the archives and leaves the three packages out.
2. The maintainer publishes that release's packages by hand, then registers `release.yml` as their trusted publisher.
3. The next releases publish them. To roll back, deprecate the version: `pi-outpost` is not affected.

Later, in a change of its own, the native program may take the place of the Node one under `pi-outpost`. That needs
the three packages, a launcher choosing between them, a fallback to Node where the
program is blocked, and Bun's compiler out of its experimental stage. Nothing here prevents it: both are built from the
same source.

## Open Questions

- Which signing service to use. Signing adds a step to the release job and changes nothing else.
