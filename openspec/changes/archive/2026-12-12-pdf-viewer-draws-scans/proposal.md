# Proposal

## Why

A scanned PDF opened in the file viewer was a white page, without a message. Office scanners encode
pages in JBIG2, CCITT fax or JPEG 2000; pdf.js keeps the decoders of those three in separate
WebAssembly files, and the viewer gave it none. The agent's tools do (`pdfjs-files-in-package`), so
the agent read a document its user saw blank.

## What Changes

- The viewer gives pdf.js the two decoders that cover the three encodings. They are bundled with the
  interface and the widget, and loaded only when a document needs one.
- Credits name PDFium and OpenJPEG, whose code they are.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pdf-documents`: the viewer draws the encodings of scanned pages.

## Impact

- `ui/src/components/PdfViewer.tsx`, `ui/src/credits.ts`; 355 KB more in the interface, 480 KB in the
  widget's PDF chunk, which is loaded on demand.
- Not covered: the cMaps of CJK text without embedded fonts, and ICC colour profiles, as before.
