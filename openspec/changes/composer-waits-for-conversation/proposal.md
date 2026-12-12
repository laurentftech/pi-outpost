# Proposal

## Why

The interface offered its composer as soon as the WebSocket opened. The server says which project
and conversation that connection is on later: by milliseconds on a warm project, by as long as the
agent takes to start on a cold one. The composer is remounted for the project when that answer
arrives, so what had been typed was erased without a word, and Enter then sent nothing.

Two intermittent e2e were this defect, not slow tests (run 48858282790): `tool-progress` and
`document-tool-resume` under WebKit. In both traces the composer was filled within 50 ms of the
socket opening, and the page afterwards shows an empty composer and no message.

Separately, seven server tests waited for a result file by its existence. A fixture writes it with
`writeFileSync`, which creates the file before filling it: a read in between returned an empty
string (`sandboxDelegatedBash`, Windows, run 48895115481).

## What Changes

- The composer stays disabled, saying "connecting…", until the server has sent the conversation
  of this connection — the first one and each reconnection.
- Server tests wait for a whole JSON document, through one shared helper.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `components`: `PromptComposition` — nothing is typed before the conversation arrives.

## Impact

- `ui/src/useAgent.ts` (`conversationReady`), `ui/src/App.tsx`.
- `server/test/harness.mjs` (`waitForJsonFile`) and the seven tests that had a copy of the wait.
