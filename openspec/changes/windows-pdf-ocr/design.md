# Design

## Context

`pdf_extract` (server/src/pdf.ts, tool in server/src/pdfTool.ts) reads only the PDF text layer and today reports scanned pages as "no text layer — OCR is not available". The server already spawns fixed host scripts for office automation (`docxCompare.ts` drives Word via PowerShell COM through `RenderEnvironment`, server/src/presentationRender.ts), so there is an established, model-uncontrolled channel to the host. A spike (scripts/probes/windows-ocr-page.ps1) proved the WinRT `OcrEngine` is drivable from Windows PowerShell 5.1 in ~0.7 s/page. See proposal.md for motivation.

## Goals / Non-Goals

- Goals: OCR scanned pages on Windows via the built-in engine; mark the output as OCR; keep every existing guarantee (path confinement, budgets, no model-controlled command line).
- Non-goals: OCR on non-Windows hosts (no engine there); OCR via the agent's "outside the sandbox" grant (deliberately not used — see Decisions); producing a searchable PDF file as output (the text goes into the extraction result, not back into a PDF); any cloud OCR.

## Decisions

1. **Server-spawned fixed script, not the outside-sandbox grant.** The `sandbox-approved-grants` mechanism approves *agent-chosen* commands and cannot create a durable "always" rule for an interpreter prefix like `powershell`. The docx_compare pattern is strictly safer: one constant script, paths in env vars, private temp dir. The sandbox confines the agent's shell; the server already runs host processes for rendering.
   - Alternative considered: route through `sandboxOutsideTool` — rejected (per-call user prompt, no durable rule possible, larger attack surface).

2. **Host = Windows PowerShell 5.1 (`powershellPath`)**, not pwsh 7: on the spike machine pwsh 7.6 could not load WinRT projections at all, while PS 5.1 could. PS 5.1 quirks handled in the script: no `.AsTask()`/`.GetResults()`/`Completed` on the raw WinRT ComObject, so each `IAsyncOperation<T>` is bridged via reflection on the generic `System.WindowsRuntimeSystemExtensions.AsTask<T>` (`MakeGenericMethod` + `Invoke` — the interface QI works there). Forward slashes in paths are normalized to `\` because WinRT rejects them.

3. **Image source: the page rasterized at ~1600 px width** (`rasterizePdf`, injected into `extractPdf` as a callback from `pdfTool.ts` to avoid an import cycle with `presentationRender.ts`). Probed end to end on Windows: 1600 px reads print text, accents and punctuation reliably.

4. **Language = the user profile's OCR packs** (`OcrEngine.TryCreateFromUserProfileLanguages()`), same as Edge. If no pack is installed, fail with the one-line "OCR unavailable" route, never silently. (Spike machine: `fr-FR`.)

5. **Config: `pdf.ocr: "windows" | "never"`, default `"windows"` on Windows, `"never"` on other platforms** (user decision, 2026-12-05). On Windows the route is on out of the box when an OCR language pack is installed; `"never"` restores today's behavior exactly.

6. **Output marking**: each OCR-ized page's section is prefixed with an explicit "OCR" marker and the summary note names the OCR-ized pages, so OCR text is never presented as the document's native text.

## Risks / Trade-offs

- [Engine quality varies with scan quality and language pack] → Mitigation: OCR text is marked as OCR; page image / `pdf_render` remain offered as the visual route; per-page budget falls back gracefully.
- [PowerShell startup + engine load ~0.6–0.7 s/page] → Mitigation: per-call page cap and per-page timeout (`PER_PAGE_TIMEOUT_MS` = 5 s already exists); batch pages per call where possible.
- [WinRT projection differences across Windows builds / PS hosts] → Mitigation: probe script in scripts/probes/ run in CI on Windows; explicit failure message when the engine cannot be created.
- [Privacy: page pixels leave the PDF library into a host process] → Mitigation: private temp dir, deleted after the call; opt-in config; no network involved (engine is on-device).

## Migration Plan

No migration needed: the default is `"windows"` on Windows, so scanned PDFs become readable out of the box where a language pack exists. Rollback or opt-out = `pdf.ocr: "never"` in config.

## Open Questions

- Should OCR also feed `viewer-find-in-page` (search inside scanned PDFs in the viewer), or only `pdf_extract`? Out of scope for this change; find-in-page has its own spec.
