# Proposal

## Why

The page of a poster can still be lost. Scrolling has been bounded since v0.51.0, but dragging the page by the hand (space bar held) is not, and a pinch or the wheel with Ctrl or ⌘ zooms by its raw distance: one notch of a mouse wheel brings the zoom to zero or below, and the page is gone.

## What Changes

- Dragging by the hand is bounded as scrolling is.
- Zooming by a pinch or the wheel stays between 10 % and 400 %, the limits of the − and + buttons, and one wheel notch is one step.

## Capabilities

### Modified Capabilities
- `poster-editor`: `ThePageStaysInView` covers every gesture, and bounds the zoom.

## Impact

`posters/src/editor.ts`, shared by the three hosts; `e2e/mcp-poster-elements.spec.ts`.
