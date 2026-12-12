# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| AScanIsDrawn | covered | `e2e/pdf-viewer.spec.ts`: one real file per encoding, opened from the tree in the built application, then all three in the widget on another origin; the dark pixels of the canvas are counted, and the page holds nothing but the picture. The application's three fail without the fix (0 pixels). `ui/src/components/PdfViewer.test.tsx`: "gives pdf.js the decoders of scanned pages, and says which file it has not got". |
