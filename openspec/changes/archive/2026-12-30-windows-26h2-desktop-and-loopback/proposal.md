## Why

Measured on Windows 11 26H2 (build 26300.10253):

- A confined program can show windows on the desktop, which the documentation called out of reach.
- With `sandbox.hostLoopback: false`, a process reaches its own loopback and Python's asyncio starts: Microsoft
  fixed microsoft/mxc#1261.

Two real-MXC tests need to follow. CI shows neither: it skips one and does not run the other.

## What Changes

- The terminal spec states the clipboard rule as what is protected, reading and writing, and asks that the
  windows a program can show be documented.
- The loopback spec says asyncio starts with the loopback closed on a Windows measured as fixed.
- Both tests check that, and the clipboard one first shows that the same calls work outside the sandbox.
- `docs/sandboxing.md` and `docs/configuration.md` say the same.

No behaviour of pi-outpost changes: `hostLoopback` stays `true` by default, because closing it also stops the
server's relay for commit signing and saved credentials.

## Capabilities

### Modified Capabilities

- `terminal`: what a confined program can do to the desktop
- `sandbox-runner-bash`: a closed loopback on an updated Windows

## Impact

`docs/`, two test files and their probe, one comment in `server/src/config.ts`.
