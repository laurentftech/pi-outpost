## Why

Since `windows-pdf-ocr`, a page with no text layer that Windows OCR reads comes back as its OCR text alone. The `[picture N: …]` markers that page would otherwise carry were dropped, and so was the note telling the caller how to look at it. The pictures stayed in the result's list, so `images: "all"` still returned them, but nothing named them: a caller reading the OCR text could not know the page drew a photo, a chart, a stamp, handwriting or a signature that OCR does not render, nor that the scan itself was there to check the reading against.

## What Changes

- An OCR-read page's section keeps the markers of the pictures it draws, under the OCR text, in drawing order (`text` and `both` modes; `tables` mode names no picture on any page).
- When any OCR-read page draws pictures, a note says OCR returns words only and how to ask for them.
- `pdf_extract`'s description says the pictures stay named.

## Capabilities

### Modified Capabilities

- `pdf-documents`: adds `OcrPageKeepsItsPictures`.

## Impact

`server/src/pdf.ts`, `server/src/pdfTool.ts`, `docs/how-to.md`, `docs/features.md`. A page with no picture (drawn as vectors) is unchanged.
