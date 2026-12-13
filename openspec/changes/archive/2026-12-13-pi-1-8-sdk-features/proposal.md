## Why

Pi's SDK reports things pi-outpost did not pass on:

- **Problems found building a session.** `takeUnreportedDiagnostics()` (Pi 1.6.0) returns, once each, an extension that failed to load after `/new` or a resume, an invalid `models.json` (1.7.0), an `enabledModels` pattern that matches nothing. pi-outpost handed the diagnostics to Pi and showed none of them; extension load errors reached the server's console only.
- **What a dialog waits for.** Since 1.6.1 an extension's `select`, `confirm` and `input` take `blockedKind` (`permission`, `question`, `auth`). The bridge dropped it.
- **The cost of /btw.** `/btw` calls the model outside the conversation, so the session's usage, summed from the conversation's assistant turns, never counted it. Pi 1.8.0 adds `pi.appendUsage()`, which records such usage in the session.

This change also moves to Pi 1.8.0, which `appendUsage()` needs.

## What Changes

- Pi 1.7.0 → 1.8.0 (all eight packages), with `cross-spawn` 7.1.2 and `minimatch` 11.0.9.
- Pi's diagnostics are told to the project's clients as notices, once each, and to a client that connects later.
- The bridge passes `blockedKind`; the dialog names it above its title.
- `/btw` records its usage with `pi.appendUsage()`. The server sums the usage recorded on the displayed branch, with the snapshot and as it arrives (`recorded_usage`); the session's usage adds it and names the side questions in its breakdown.
- Two tests pinned `claude-sonnet-4-5`, which left Pi's catalog in 1.8.0; they now use `claude-haiku-4-5`.

## Capabilities

### Modified Capabilities

- `extension-startup`: adds `PiProblemsAreShown`.
- `components`: adds `ADialogSaysWhatItWaitsFor`.
- `session-usage`: adds `SideQuestionsAreCounted`.

## Impact

`server/src/embeddedRuntime.ts`, `agentRuntime.ts`, `extensionUiBridge.ts`, `btwExtension.ts`, `index.ts`; `shared/src/protocol.ts`; `ui/src/useAgent.ts`, `App.tsx`, `util/sessionUsage.ts`, `components/ModelBar.tsx`, `components/ExtensionDialog.tsx`; `docs/how-to.md`, `docs/configuration.md`. The RPC runtime reports no diagnostics and no recorded usage.

Users: on Windows, an MCP `command` written with its arguments (`"npx -y foo"`) now fails to start under Pi 1.8.0; the arguments go in `args`.
