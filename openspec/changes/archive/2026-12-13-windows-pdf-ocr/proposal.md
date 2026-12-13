# Proposal

## Why

A scanned PDF — a Word export printed to image, a photocopied page — has no text layer, and today `pdf_extract` can only report that: "OCR is not available". On Windows, the machine already carries a high-quality OCR engine (the WinRT `OcrEngine` that Edge and PowerToys Text Extractor use), and a spike on a real Windows host proved a fixed PowerShell script can drive it end to end in under a second per page. pi-outpost should use that engine instead of leaving the user with a dead end.

## What Changes

- On Windows, pages of a PDF that have no text layer can be OCR-ized through the Windows built-in engine, so their text becomes extractable, searchable and answerable by the LLM.
- The OCR runs as a **fixed script spawned by the server** (same pattern as `docx_compare`'s Word automation): the model never controls a command line, paths travel in environment variables, work happens on private copies in a temporary directory. No "command outside the sandbox" grant is involved — the sandbox confines the agent's shell, not the server.
- Configuration `pdf.ocr: "windows" | "never"`, defaulting to `"windows"` on Windows hosts (when an OCR language pack is installed) and `"never"` elsewhere; on non-Windows hosts or when disabled, the current behavior (report "no text layer", offer the page image / `pdf_render`) is unchanged.
- The `pdf-documents` spec stance "OCR is not available / MUST NOT guess image content" is relaxed for this explicit, user-visible, Windows-only route: OCR text is returned **marked as OCR output**, never asserted as the document's own text.

## Capabilities

### New Capabilities

- (none — the behavior belongs to the existing PDF capability)

### Modified Capabilities

- `pdf-documents`: the no-text-layer report gains a Windows OCR route (opt-in), with requirements for the fixed-script execution model, platform guard, output marking, budgets and failure reporting.

## Impact

- `server/src/pdf.ts` / `server/src/pdfTool.ts`: detect no-text pages and route them to OCR when enabled; mark OCR text in the output.
- New module (e.g. `server/src/pdfOcr.ts`) owning the fixed PowerShell script, the WinRT bridge, temp-dir handling and timeouts — modeled on `server/src/docxCompare.ts` and reusing `RenderEnvironment` / `powershellPath` / `powershellArgs` from `server/src/presentationRender.ts`.
- `server/src/config.ts`: new setting (e.g. `pdf.ocr: "windows" | "never"`, default `"never"` or `"windows"` — decision in design).
- `scripts/probes/windows-ocr-page.ps1`: the spike script, kept as a runnable probe.
- `openspec/specs/pdf-documents/spec.md`: delta for the new route.
