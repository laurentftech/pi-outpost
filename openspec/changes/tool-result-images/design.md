# Design

## Shown folded

The card keeps its folded default: a tool's text output is usually long and secondary. A
picture is not secondary — it is what an image tool is called for — so the strip sits under the
header, outside the fold. Text keeps its `[image]` markers, which say where each picture was.

## Bounds, on the server

Pictures travel in every snapshot of the transcript, not once: the server, which builds both the
live message and the snapshot items with one function (`toolResultImages`), decides what is sent.
SVG is left out: drawn from a data URL in an `<img>` it runs no script, but nothing here needs it
and a raster-only rule is one less thing to reason about. What is left out is counted, so the card
never claims to show everything when it does not.

## Not the MCP annotations

MCP content carries `audience` and `priority`; pi's conversion of MCP results drops them before
pi-outpost sees the result. Showing a user-addressed block first, or folding an assistant-only one,
waits for pi to keep them (proposed upstream separately).
