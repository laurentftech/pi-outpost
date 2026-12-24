## MODIFIED Requirements

### Requirement: ExportsDownloadInTheBrowser

Exporting to PDF, Word or PowerPoint in pi-outpost SHALL download the file in the browser under the poster's name.

#### Scenario: APowerPointExportDownloads
- **WHEN** the person exports a poster to PowerPoint
- **THEN** the browser downloads a `.pptx` named after the poster

#### Scenario: APdfDownloads
- **WHEN** the person exports a poster to PDF
- **THEN** the browser downloads a `.pdf` named after the poster
