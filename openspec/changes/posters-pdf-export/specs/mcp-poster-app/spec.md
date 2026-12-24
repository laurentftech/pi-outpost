## MODIFIED Requirements

### Requirement: ExportsAreSavedAndOffered

Exporting from the editor SHALL write the PDF, Word or PowerPoint file in the posters folder and offer it as a download through the host, its file name as the poster's, with spaces kept; when the host cannot download, the editor SHALL say where the file was saved.

#### Scenario: AWordExportIsDownloaded
- **WHEN** the reader exports to Word in Claude Desktop
- **THEN** the file is saved in the folder and downloaded under the poster's name, spaces intact

#### Scenario: APdfIsKeptAndDownloaded
- **WHEN** the reader exports to PDF twice in Claude Desktop
- **THEN** each file is saved in the folder, the second numbered, and offered as a download with the same bytes
