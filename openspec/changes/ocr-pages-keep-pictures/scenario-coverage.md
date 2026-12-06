# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/ocr-pages-keep-pictures/` (2 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| OcrPageKeepsItsPictures | covered | `server/test/pdfOcr.test.ts`, "OcrPageKeepsItsPictures: the OCR text comes first, then the page's picture marker, and the picture can be returned": on `pdf-text-then-image.pdf` with a stubbed engine, page 2's section matches the OCR marker, the text, then `_The page draws:_` and `[picture 1: JPEG 8×8]`; page 1 names no picture; the note "OCR returns words only … Ask for it with images" is present; with `pictures: "all"` picture 1 is returned with its bytes. "…a JBIG2 scan read by OCR is still named, decoded, under the text": `pdf-scan-jbig2.pdf`, the marker follows the OCR text and is not "not in the page's object store". Both fail with the change reverted. In the running app on Windows: `e2e/pdf-ocr-windows.spec.ts`, "ScannedPageIsOcredOnWindows", asserts the marker under the recognized text and the note in what the model receives, and the marker in the opened tool card (Windows only; skipped elsewhere). |
| OcrPageWithoutPictureNamesNone | covered | `server/test/pdfOcr.test.ts`, "OcrPageKeepsItsPictures: a drawn page with no picture gets no picture line and no note" (`pdf-scan.pdf`) and "…tables mode names no picture, as on any other page" (`pdf-text-then-image.pdf`, `mode: "tables"`): neither `The page draws`, `OCR returns words only` nor `[picture` appears. |
