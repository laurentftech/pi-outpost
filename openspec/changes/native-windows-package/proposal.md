# Proposal

## Why

On Windows, pi-outpost takes about 2 s to become ready and holds about 300 MB at rest (measured 2026-12-28, Node or
the current executable). The same bundle compiled ahead of time by Bun is ready in 0.65 s with 71 MB, and with a real
extension set opens its session in 1.3 s instead of 2.5 s. Users install with npm, some of them through an internal
registry, so the gain has to arrive the same way: a download from a release page is not enough.

## What Changes

- A new npm package, `@pi-outpost/native-windows-x64`, holds the precompiled program and the files it needs beside it.
  Its command is `pi-outpost-native`. It is installed on request; `pi-outpost` neither depends on it nor changes.
- `pi-outpost-native update` updates the package it was installed from, instead of pointing at the release page.
- Each release builds the package on Windows, checks its confinement, and publishes it with `pi-outpost`.
- The same package for Linux x64 and macOS on Apple silicon, built by the release on each system. Each is published only
  once its own confinement is verified there; Windows comes first and does not wait for them.
- Each release attaches an archive per system, holding the executable and the files beside it.

## Capabilities

### New Capabilities

- `native-package`: the precompiled packages, one per system: what installing it takes, what it must do as the Node version
  does, how it confines, and how it is released.

### Modified Capabilities

- `update`: an executable installed by a package manager is updated through it.

## Impact

- **Code:** `server/src/update.ts`; a new package folder. The program itself comes from `executables-match-node`.
- **Release:** a Windows job in `release.yml`, and a third-party tool, Bun 1.5.0, pinned. Its ahead-of-time compiler is
  documented as experimental.
- **npm:** a new package name, with its own trusted publisher. The archive is about 130 MB.
- **Documentation:** `docs/getting-started.md`, `command-line.md`, `deployment.md`, `sea-packaging.md`,
  `sandboxing.md`, `development.md`.
- **Unchanged:** `pi-outpost` on Node.
