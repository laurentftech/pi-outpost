# Tasks

## 1. Probe and script foundation

- [x] 1.1 Add the spike script as `scripts/probes/windows-ocr-page.ps1` (fixed PowerShell, image path via `PI_OUTPOST_OCR_IMAGE`, WinRT bridge via reflection `AsTask<T>`); verify it OCR-izes a generated text image on this Windows host with `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts/probes/windows-ocr-page.ps1`
- [x] 1.2 Add a probe driver `scripts/probes/windows-ocr-pdf.mts` that rasterizes page 1 of `server/test/fixtures/pdf-scan.pdf`-style input to a temp PNG (via `rasterizePdf`) and runs the .ps1 end to end; verify recognized text appears on stdout

## 2. Config and server plumbing

- [x] 2.1 Add `pdf.ocr: "windows" | "never"` to `server/src/config.ts` with default `"windows"` on win32 and `"never"` elsewhere; verify `config` loads and rejects other values (`server/test` config tests pass)
- [x] 2.2 Create `server/src/pdfOcr.ts` owning the constant OCR script, the `RenderEnvironment.run` invocation (reusing `powershellPath`/`powershellArgs`), private temp dir (mkdtemp + rm in finally), per-page timeout and page cap; verify with unit tests using a fake `RenderEnvironment` (win32 + non-win32 + no-language-pack cases)

## 3. Extraction integration

- [x] 3.1 In `server/src/pdf.ts`, when a page has no text layer and OCR is enabled and the platform is win32, draw the page with `rasterizePdf` at ~1600 px (its own image is not sent as it is) to `pdfOcr.ts` and mark the section as OCR output; verify `server/test` pdf tests for the ScannedDocument/MixedScanAndText scenarios still pass with OCR off
- [x] 3.2 Add tests with a stubbed OCR runner covering: OCR text returned and marked, per-page budget exceeded → page falls back to the no-text-layer route, engine unavailable → one-line notice + image/`pdf_render` route, temp dir removed; verify the new tests pass
- [x] 3.3 Update the `pdf_extract` tool description in `server/src/pdfTool.ts` to mention the Windows OCR route and its marker; verify the description renders in the tool list

- [x] 3.4 Review fixes: stop sending pages once the engine is unavailable; report a ConstrainedLanguage PowerShell as unavailable; name pages past the per-call cap; say what happened instead of "OCR ran"; pass the call's abort signal to the engine; verify with `server/test/pdfOcr.test.ts` on the three-page scan fixture

## 4. Spec sync and validation

- [x] 4.1 Run `npx openspec validate --change windows-pdf-ocr --strict` and fix any warnings; verify validation passes
- [x] 4.2 Run the focused pdf test suites (`server/test/pdf*.test.ts`, `contentSearch.test.ts`) plus config tests; verify they pass on this Windows host
