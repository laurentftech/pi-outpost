# Design

## Bundled, rather than served by the server

The server has the same files for its own use and could serve them. But a lone executable without
its `pdfjs/` folder would still show white pages, the widget would depend on another route across
origins, and there would be one more unauthenticated path to keep closed. The worker is already
bundled the same way.

## A data factory, rather than `wasmUrl`

pdf.js appends a file name to `wasmUrl`. A bundled file has a hash in its name, and in the widget it
is a `data:` address, so no base URL exists. pdf.js asks its `BinaryDataFactory` for each file by
name when the worker does not fetch: the viewer gives it one that knows the two.
