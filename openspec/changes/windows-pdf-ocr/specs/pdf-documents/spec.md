# Spec Delta

## ADDED Requirements

### Requirement: WindowsOcrOfTextlessPages
When `pdf.ocr` is `"windows"` and the host is Windows, pages that have no text layer SHALL be sent to the Windows built-in OCR engine (WinRT `OcrEngine`, the engine Edge and PowerToys Text Extractor use), and the recognized text SHALL be returned with those pages.

#### Scenario: ScannedPageIsOcredOnWindows
- **GIVEN** Windows with at least one OCR language pack installed and `pdf.ocr: "windows"`
- **WHEN** `pdf_extract` is called on a scanned PDF
- **THEN** the pages' recognized text is returned, each page's section marked as OCR output

#### Scenario: OcrOffByDefaultElsewhere
- **GIVEN** a non-Windows host, or `pdf.ocr: "never"`
- **WHEN** `pdf_extract` is called on a scanned PDF
- **THEN** no OCR runs and the no-text-layer report of `ReportMissingTextLayer` is returned unchanged

### Requirement: OcrRunsAsAFixedHostScript
OCR SHALL run as one fixed script spawned by the server through the host's Windows PowerShell. The model MUST NOT control any part of the command line, and no "outside the sandbox" approval prompt SHALL be involved.

#### Scenario: NoModelControlledCommandLine
- **GIVEN** any OCR invocation
- **WHEN** the spawned process is inspected
- **THEN** its argv contains only the fixed `-NoProfile -NonInteractive -ExecutionPolicy Bypass` flags and the constant script (host: `SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe`); the file paths appear only in the process environment, never on the command line

#### Scenario: NotAnOutsideSandboxGrant
- **GIVEN** OCR enabled on Windows
- **WHEN** a scanned page is extracted
- **THEN** the user is not asked to approve an outside-the-sandbox command: the sandbox confines the agent's shell, not the server's own render/automation processes

### Requirement: OcrWorksOnPrivateCopies
Each page sent to OCR SHALL be rasterized (or taken from the page's own image at its native resolution) into a private temporary directory created for the call; the OCR text SHALL be read back from there and the directory SHALL be removed afterwards, so nothing is written beside the user's files.

#### Scenario: TempDirIsRemoved
- **GIVEN** an OCR run that completes or fails
- **WHEN** the call returns
- **THEN** the temporary directory it created no longer exists

### Requirement: OcrOutputIsMarkedAsOcr
Text recognized by OCR SHALL be distinguishable from the document's own text layer: each OCR-derived section SHALL carry an explicit marker naming it as OCR output, and the extraction note SHALL say which pages were OCR-ized. The system SHALL NOT present OCR text as the document's native text, and SHALL NOT assert OCR confidence beyond reporting what the engine returned.

#### Scenario: OcrTextIsMarked
- **GIVEN** a mixed PDF with one text page and one scanned page, OCR enabled on Windows
- **WHEN** the document is extracted
- **THEN** the text page is unmarked, the scanned page's section is marked as OCR output, and the note names the OCR-ized page

### Requirement: OcrIsBoundedInTimeAndPages
OCR SHALL respect a per-page time budget and a per-call page cap. A page whose OCR exceeds its budget SHALL be reported as not OCR-ized (falling back to the no-text-layer route for that page), never silently dropped; a document exceeding the cap SHALL name the pages it left.

#### Scenario: OcrPageCapIsReported
- **GIVEN** a scanned document with more textless pages than the per-call OCR cap
- **WHEN** it is extracted
- **THEN** pages past the cap are neither drawn nor sent to the engine, and the note names them as not OCR-ized

#### Scenario: SlowPageFallsBack
- **GIVEN** a page whose OCR does not finish within the per-page budget
- **WHEN** the document is extracted
- **THEN** that page is reported with the no-text-layer route (image / `pdf_render`) and the rest of the document is unaffected

### Requirement: OcrFailureIsReportedWithARoute
When OCR cannot run — not Windows, no OCR language pack installed, a PowerShell held in ConstrainedLanguage mode, engine unavailable, script error — the extraction SHALL say so in one line and SHALL still return the no-text-layer route for the affected pages (page image, `pdf_render`), never an empty result. Once the engine is known to be unavailable, no further page of the call SHALL be sent to it. The note SHALL NOT say OCR ran on pages it did not read.

#### Scenario: UnavailableStopsRetrying
- **GIVEN** a scanned document of several pages and an engine reported unavailable on the first
- **WHEN** it is extracted
- **THEN** the engine is called once, and every page gets the no-text-layer route with the reason

#### Scenario: RestrictedPowerShellIsUnavailable
- **GIVEN** a Windows PowerShell held in ConstrainedLanguage mode by an application-control policy
- **WHEN** a page is sent to OCR
- **THEN** the script stops before loading WinRT, and the result names the language mode and the policy as the reason OCR is unavailable

#### Scenario: NoLanguagePackInstalled
- **GIVEN** Windows without any OCR language pack and `pdf.ocr: "windows"`
- **WHEN** `pdf_extract` is called on a scanned PDF
- **THEN** the result says OCR is unavailable on this machine and offers the page's own image / `pdf_render` for each scanned page

## MODIFIED Requirements

### Requirement: ReportMissingTextLayer
The system SHALL detect a PDF with no extractable text — a scan, or a page rendered entirely as images — and SHALL report it explicitly as having no text layer, naming the affected pages. It MUST NOT return an empty or whitespace-only result as though the document were blank, and it MUST NOT attempt to guess the content of an image.

The report SHALL name what can see such a page: the OCR text where Windows OCR read it, the page's own image, or drawing the page. A note about a page nobody can read as text SHALL always carry the route to looking at it. OCR output is reported as recognized text, never as the document's own words.

#### Scenario: ScannedDocument
- **WHEN** the tool is called on a PDF whose pages carry no text, on a host where OCR is off or unavailable
- **THEN** it reports that the document has no extractable text layer, that OCR is not provided, and how the pages can be looked at instead

#### Scenario: MixedScanAndText
- **GIVEN** a PDF where some pages have text and others are scans
- **WHEN** the tool is called across both
- **THEN** the text-bearing pages are returned and the image-only pages are named as having no text layer (OCR-ized first when the Windows OCR route is enabled)
