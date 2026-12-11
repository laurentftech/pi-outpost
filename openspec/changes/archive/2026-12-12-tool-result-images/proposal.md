# Proposal

## Why

A tool's result can hold pictures: an MCP server's image tool (`get_tiny_image` of the reference
`everything` server), `get_annotated_message` with its image, a page a document tool renders.
The model receives them; the browser never did. pi-outpost turned each into the text `[image]`
in a card that opens folded, so a tool whose whole point was a picture looked like it had shown
nothing — and the model, having seen the picture, told the user it was "rendered inline".

## What Changes

- A tool card shows the pictures of its result, under its header, folded or not.
- Only pictures a browser draws without running anything (PNG, JPEG, GIF, WebP), at most 8 per
  result, 2 MB each and 4 MB together as sent; the card says how many more the agent received.
- Live (with the tool's end) and in the snapshots a client gets later, alike.

## Impact

- `shared/src/protocol.ts` (tool item and `tool_end`: `images`, `imagesOmitted`),
  `server/src/convert.ts` (`toolResultImages`), `server/src/index.ts`, `ui/src/useAgent.ts`,
  `ui/src/components/ToolCard.tsx`.
- Snapshots grow by the pictures they hold, within the bounds above.
