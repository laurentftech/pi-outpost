# Proposal

## Why

`native-windows-package` gives a package that installs and confines, built by hand on Windows x64. Users get it only when
releases publish it, and Linux and macOS users not at all.

## What Changes

- Each release builds the package on Windows, checks its confinement, and publishes it with `pi-outpost`.
- The same package for Linux x64 and macOS on Apple silicon, built by the release on each system. Each is published only
  once its own confinement is verified there; Windows comes first and does not wait for them.
- Each release attaches an archive per system, holding the program and the files beside it. **They replace the single-file
  executables built on Node**, which few people use and which lack those files. Published releases are left as they are.

## Capabilities

### New Capabilities

- `native-package`: adds how the packages are proven and released, one per system.

### Modified Capabilities

- `standalone-executable`: a release carries archives of the precompiled program instead of single files.

## Impact

- **Release:** new jobs in `release.yml`, and a third-party tool, Bun 1.5.0, pinned. Its ahead-of-time compiler is
  documented as experimental.
- **npm:** new package names, each with its own trusted publisher. The Windows archive is about 110 MB.
- **Documentation:** `docs/getting-started.md`, `deployment.md`, `sea-packaging.md`, `development.md`.
