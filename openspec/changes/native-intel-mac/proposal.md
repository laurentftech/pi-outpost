# Proposal

## Why

The precompiled program exists for Windows, Linux and Apple silicon. On an Intel Mac, where Node starts slowest, it is not
offered: GitHub's Intel machines are being retired, and a release must not wait 24 hours for one that no longer exists.
Tried on an Intel iMac (i5-7500, 3 rounds): ready in 1.5 s instead of 4.0, and 107 MB after 40 prompts instead of 531.

## What Changes

- A native package and an archive for Intel Macs, confined by Seatbelt: MXC has no library for them.
- A release builds and publishes them apart, after the other systems, which never wait for them.

## Capabilities

### Modified Capabilities

- `native-package`: a system that may come later than the others, or be missing from a release.

## Impact

- `native/`, `server/src/update.ts`, `release.yml`, the release notes and the installation guides.
- npm: a new package, `@pi-outpost/native-macos-x64`, whose first version is published by hand.
