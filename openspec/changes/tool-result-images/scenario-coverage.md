# Scenario coverage — tool-result-images

One capability: `tool-result-images` (3 scenarios). Over the wire, a real extension tool returns
text, a PNG and an SVG (`server/test/fixtures/picture-tool-extension.mjs`), called by the scripted
provider. The bounds are unit-tested on `toolResultImages`, which builds both the live end and the
snapshot items; the card is tested folded.

In the running app (built CLI, the maintainer's configuration, a session reloaded): the MCP logo of
`get_tiny_image` and of both `get_annotated_message` calls with an image is drawn (20×20, decoded)
under the folded cards; toggling a card 11 times and leaving and reopening the session kept them.

## tool-result-images

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AToolsPictureIsShown | covered | `server/test/toolImagesWire.test.mjs`, "a tool's picture reaches the browser…": the `tool_end` carries the PNG exactly. `ui/src/components/ToolCard.test.tsx`, "shows them while the card is folded…": the card is folded (`aria-expanded` false) and the image's `src` is the PNG's data URL. |
| APictureNotShownIsCounted | covered | `server/test/toolImagesWire.test.mjs`: `imagesOmitted` is 1 for the SVG. `server/test/convert.test.ts`, "keeps the drawable pictures in order and counts the rest" and "leaves out a picture over its own bound…": SVG, no data, over 2 MB, past 8, past 4 MB. `ui/src/components/ToolCard.test.tsx`: "2 more images not shown here". |
| APictureSurvivesAReload | covered | `server/test/toolImagesWire.test.mjs`: a client connecting after the call finds the PNG and the count on the tool item of its `hello`. |
