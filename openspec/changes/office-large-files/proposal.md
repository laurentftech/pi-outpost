## Why

A colleague's 300 MB Word document, heavy with pictures, was refused. Two ceilings stood in the way: the default 25 MB size ceiling, and a fixed 512-part ceiling (2048 for presentations) — every picture is its own part. Neither protected anything: the extractor read the whole file into memory to then inflate only the text and look at each picture once.

## What Changes

- `docx_extract` and `pptx_extract` read the file in place: the end record and the directory once, then the parts they need. The file is never loaded whole.
- A picture's bytes are read once for its marker, let go, and read again only when the picture is asked for.
- The part ceiling goes to 20 000 for both formats. The 64 MB ceiling on what one part expands to, and the time budget, are unchanged.
- The default `docx.maxBytes` and `pptx.maxBytes` go from 25 MB to 512 MB. The tools that rewrite or render a file still load it whole; this ceiling still bounds them.

## Capabilities

### Modified Capabilities

- `docx-documents`: adds `LargeDocumentReadInPlace`.
- `pptx-documents`: adds `LargePresentationReadInPlace`.

## Impact

`office/src/zip.ts` (reading from a file source, directory read once per source), `server/src/readFileSafely.ts` (`openFileSafely`), `server/src/docx.ts`, `server/src/pptx.ts`, `server/src/extractedPictures.ts`, `server/src/docxTool.ts`, `server/src/pptxTool.ts`, `server/src/config.ts`, `docs/configuration.md`. Callers that pass bytes are unchanged.
