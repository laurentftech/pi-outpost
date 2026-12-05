# Scenario coverage — windows-pdf-ocr

Every `#### Scenario:` in `openspec/changes/windows-pdf-ocr/specs/pdf-documents/spec.md` (delta), mapped to the test that
would fail if the scenario broke. The real Windows engine is exercised on Windows by
`scripts/probes/windows-ocr-pdf.mts`; the committed tests stub the runner so they run on
every platform.

| Scenario | Status | Test |
|---|---|---|
| ScannedPageIsOcredOnWindows | covered | With the real engine on Windows: `server/test/pdfOcr.test.ts` "ScannedPageIsOcredOnWindows: …" OCR-izes `pdf-scan-text.pdf` (French text drawn as an image, no text layer) through `windowsOcrRunner` and `rasterizePdf`. It asserts `ocrPages` `[1]`, the marker, "Rapport trimestriel" on its own line, "toutes les régions", and the line "Les co?ts restent stables sur un an." on its own (an English OCR profile, CI's, reads "û" as "ü") and "Page 1 was read with Windows OCR"; it skips, saying why, off Windows or without a language pack. In the running app, `e2e/pdf-ocr-windows.spec.ts` "ScannedPageIsOcredOnWindows: …": a scripted agent calls `pdf_extract` on the scan in the project. The result the model receives holds the marker and the recognized French text, and the opened tool card shows them. With a stubbed runner on every platform: "a textless page is OCR-ized, and its section is marked as OCR output". |
| OcrOffByDefaultElsewhere | covered | `pdfOcr.test.ts` "no ocr option keeps the text-layer-only behavior" + `config.test.ts` "pdf.ocr defaults to windows on Windows and never elsewhere…" |
| NoModelControlledCommandLine | covered | `pdfOcr.test.ts` "runs the fixed script with the image path only in the environment, and returns stdout" (asserts argv is the fixed flags + constant script, path only in env) |
| NotAnOutsideSandboxGrant | covered | same test — the runner spawns via `RenderEnvironment.run` with no grant broker in the path; `windowsOcrRunner` is built without any `SandboxGrantBroker` |
| TempDirIsRemoved | covered | `pdfOcr.test.ts` "removes its temporary directory afterwards" |
| OcrTextIsMarked | covered | `pdfOcr.test.ts` "a mixed document OCR-izes only its textless pages" (marker + `ocrPages: [2]`) |
| SlowPageFallsBack | covered | `pdfOcr.test.ts` "a failed page (budget, engine error) falls back without failing the document" |
| NoLanguagePackInstalled | covered | `pdfOcr.test.ts` "a missing language pack is an unavailable, not a failure" + "an unavailable engine falls back to the no-text-layer route with a one-line notice" |
| ScannedDocument | covered | `server/test/pdf.test.ts` "a page with no text says how to look at it, images before drawing" (OCR-off wording) + `pdfOcr.test.ts` unavailable fallback |
| MixedScanAndText | covered | `pdfOcr.test.ts` "a mixed document OCR-izes only its textless pages" + existing `pdf.test.ts` mixed tests with OCR off |
| OcrPageCapIsReported | covered | `server/test/pdfOcr.test.ts` "OcrPageCapIsReported: …": on `pdf-scan-three` with `maxPages: 2`, only pages 1 and 2 are drawn (`seen` is `[1, 2]`), `ocrPages` is `[1, 2]`, and the note says "OCR stops after 2 pages in one call: page 3 was not OCR-ized". |
| UnavailableStopsRetrying | covered | `server/test/pdfOcr.test.ts` "UnavailableStopsRetrying: …": on `pdf-scan-three` with a runner that throws unavailable, the runner is called exactly once and pages 1-3 are reported without a text layer, with the reason. With the guard removed from `pdf.ts`, this test fails. "a failed engine says it read nothing…": no "OCR ran on" claim. |
| RestrictedPowerShellIsUnavailable | covered | `server/test/pdfOcr.test.ts` "RestrictedPowerShellIsUnavailable: …": the script checks `LanguageMode -ne FullLanguage` before `Add-Type`, and a `PowerShell language mode: ConstrainedLanguage` exit becomes an `OcrError` "unavailable" naming ConstrainedLanguage and AppLocker or WDAC. Not run against a real policy-restricted host. |
