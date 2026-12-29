# Proposal

## Why

On Windows, pi-outpost takes about 2 s to become ready and holds about 300 MB at rest (measured 2026-12-28, Node or
the current executable). The same bundle compiled ahead of time by Bun is ready in 0.65 s with 71 MB, and with a real
extension set opens its session in 1.3 s instead of 2.5 s. Users install with npm, some of them through an internal
registry, so the gain has to arrive the same way: a download from a release page is not enough.

## What Changes

- A new npm package, `@pi-outpost/native-windows-x64`, holds the precompiled program and the files it needs beside it.
  Its command is `pi-outpost`, so it takes the place of the package on Node (`pi-outpost-native` alone in 0.90.0, kept since).
  It is installed on request; `pi-outpost` neither depends on it nor changes.
- Its `update` updates the package it was installed from, instead of pointing at the release page.

Publishing it, and the same package for Linux and macOS, are in `release-native-packages`.

## Capabilities

### New Capabilities

- `native-package`: what installing the precompiled program takes, what it must do as the Node version does, and how it
  confines.

### Modified Capabilities

- `update`: an executable installed by a package manager is updated through it.

## Impact

- **Code:** `server/src/update.ts`, `nativeBuild.ts`; a new folder, `native/`. The program itself comes from `executables-match-node`.
- **Documentation:** `docs/getting-started.md`, `docs/development.md`.
- **Unchanged:** `pi-outpost` on Node.
