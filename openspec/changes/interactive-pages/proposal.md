# Proposal

## Why

The agent can draw a diagram or return a structure that pi-outpost draws, but nothing the reader can handle: a curve whose
parameter moves, a simulation, a chart to hover. Explaining how something behaves, or exploring data, then stays text, or
becomes an HTML file of the project that nobody wanted to keep.

## What Changes

- A new tool, `present_page`, takes a title and the body of a small HTML page. The page is drawn in the conversation, in
  the card of its call. It is on from the start, without setting or search.
- The page is the call's own argument: the session keeps it, a reopened conversation draws it again, and no file is
  written in the project.
- The page has no network and no way to the application. D3 7 is served by pi-outpost itself and loaded only by the pages
  that use it.
- The reader can enlarge it, download it as one `.html` file that works alone, and read its source. An error of its script
  is shown under it, with a button that prepares the request for a correction.

## Impact

- New: `server/src/interactivePageTool.ts`, `ui/src/util/interactivePage.ts`, `ui/src/components/InteractivePageFrame.tsx`,
  `web/public/vendor/d3/`.
- Every session sends the tool's definition, about 1 650 characters with its guideline.
- The page's source stays in the model's context, as any tool argument does.
- Out of scope: a page that talks back to the agent or keeps its state (extension apps do that), a library other than D3,
  and the page itself in the exported conversation, which holds no script by design: the export names it and keeps its source.
