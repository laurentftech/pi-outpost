# Proposal

## Why

The precompiled program starts faster and uses less memory than the package on Node, but npm gives the command
`pi-outpost` to one package only. Moving to it takes two npm commands, the name of the package for one's system, and leaves
no pi-outpost at all if the second one fails. Users are told to type `pi-outpost update` and nothing else.

## What Changes

- `pi-outpost update --native` replaces the package on Node with the precompiled program for this system.
- The program is downloaded and started apart first; what was installed is put back if the exchange fails.
- `--check` with it says what would be replaced. A plain `update` never changes package.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `update`: moving from the package on Node to the native one.

## Impact

- **Code:** `server/src/updateNative.ts` (new), `update.ts`, `cli.ts`, `index.ts`.
- **Checks:** `native/check.mjs --cli`, run by `release.yml` on each system, makes the exchange with real packages.
- **Documentation:** `docs/getting-started.md`, `docs/command-line.md`, `docs/deployment.md`, `README.md`, `native/README.md`.
