# Proposal

## Why

Reaching pi-outpost from a phone works today, but takes six manual steps: turn on Tailscale's HTTPS,
make a token, write the exact origin into the configuration, restart, run `tailscale serve`, then open a
URL carrying a 64-character secret on the phone. Every device then holds the server's one shared token,
so a lost phone can only be shut out by changing the token for everyone.

The idea of pairing by QR code comes from hhaswan's fork, `hhaswan/pi-outpost-redesign`.

## What Changes

- **Connect a phone**, in Settings: shows a QR code. Scanning it with the phone's camera opens the
  interface there, already signed in. The same code can be typed by hand.
- The code works once and for two minutes. The phone never receives the shared token: it gets an access of
  its own.
- **Connected devices** are listed in Settings with a name and last use, and can be removed one by one.
  Removal disconnects the device at once.
- **Guided Tailscale setup**: pi-outpost detects Tailscale, says what is missing, and on the user's
  confirmation shares itself on the private tailnet with `tailscale serve`. No configuration edit and no
  restart. It can be turned off from the same place. It never uses the public `tailscale funnel`, and never
  replaces something already served.
- Without Tailscale, a QR code is still offered when the interface is itself open at an HTTPS address.
- `pi-outpost pair` prints the same QR code in a terminal, for a server with no browser.
- The token screen also accepts a pairing code.

Nothing existing changes: the shared token, `?token=` links, the embed widget and manual Tailscale or
proxy deployments keep working.

Out of scope: the phone layout (a separate change), a local certificate authority, push notifications,
the fork's bridge to a terminal `pi`, and access without a private network or an HTTPS address.

## Capabilities

### New Capabilities

- `phone-access`: pairing codes, device access and its removal, the Settings panel, and sharing on the
  tailnet through Tailscale Serve.

### Modified Capabilities

- `auth`: a device's own token is accepted wherever the shared token is, and the browser flow accepts a
  pairing link or a typed code.
- `architecture`: the security model admits the tailnet origin the user chose to share.
- `api`: cross-origin answers use that same enlarged set of origins.
- `cli`: the `pair` subcommand.

## Impact

- **Server**: a device store and a Tailscale module (new files), the token check and origin and host
  checks in `server/src/index.ts`, new HTTP routes, `server/src/cli.ts`.
- **UI**: `SettingsMenu.tsx` (new section), `TokenGate.tsx`, `authToken.ts`, `useAgent.ts`.
- **Dependency**: one small QR code generator with no dependencies of its own.
- **Docs**: `docs/deployment.md`, `docs/how-to.md`, `docs/command-line.md`, `docs/features.md`.
- **Overlap**: the in-flight `multi-user-local-accounts` change reworks the same token check. See
  design.md, D7.
