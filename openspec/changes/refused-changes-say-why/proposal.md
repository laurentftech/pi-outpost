## Why

The card of a `write` or an `edit` draws the change from the call's arguments. When the call was refused, it drew the same change, in green, inside a red card: "+ hello" for a file that was never written, with the reason behind "raw output". Seen in the conversation of a sub-agent; in the main one, pi's own rendering comes first.

## What Changes

- A `write` or `edit` that failed shows the reason first, then the change, introduced as what the call asked for.

## Capabilities

### Modified Capabilities

- `tool-result-presentations`

## Impact

`ui/src/components/ToolCard.tsx`, `ui/src/presentations/builtin.tsx`, `ui/src/presentations/types.ts`.
