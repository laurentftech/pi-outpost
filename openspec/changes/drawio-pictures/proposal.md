# Proposal

## Why

People want to decorate a diagram: a logo, a photo, a background. Touch-up draws and moves a picture already in the file, but offers no way to add one, and nothing can be copied. A file dropped on a diagram opens in a new browser tab.

## What Changes

- Touch-up takes pictures pasted, dropped, or chosen in the bar, scaled down and embedded in the file.
- Shapes are copied, cut, pasted and duplicated, with the wires between them, in the text format draw.io uses.
- The selection goes behind everything or in front.
- A `.drawio` file opens and saves up to 16 MB in the file viewer, the size the agent's tools accept.
- The agent reads a marker in place of each picture's data, and its writes put the pictures back.
- A file dropped on a diagram that is only being read does nothing.

Not included: a library of icons, and additions in a structured document's figure, whose touch-up reads back only places.

## Capabilities

### Modified Capabilities
- `drawio-diagrams`: adding pictures and copies in touch-up, file size, and what the agent reads.

## Impact

`ui/src/util/drawioPage.ts`, `DrawioFrame.tsx`, `DrawioBlock.tsx`; `server/src/fileBrowser.ts`, `posterPictureHooks.ts`; `posters/src/markers.ts`; the `drawio` skill.
