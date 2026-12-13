## Why

When a background sub-agent ends, `@gotgenes/pi-subagents` posts a notice that finishes with the path of the transcript. In a terminal the path can be opened; here it takes three lines, cannot be clicked, and names a conversation the sub-agent panel already shows.

## What Changes

- A notice about a sub-agent that can still be read has an **Open conversation** button, and is drawn without the path.
- Any other notice stays as its extension draws it.

## Capabilities

### Modified Capabilities

- `sub-agent-activity`

## Impact

`server/src/subAgents.ts`, `server/src/extensionRender.ts`, `server/src/convert.ts`, `server/src/index.ts`, `shared/src/protocol.ts`, `ui/src/components/CustomMessageCard.tsx`, `ui/src/App.tsx`, `docs/features.md`. Comes after `sub-agent-activity`, and is archived after it.
