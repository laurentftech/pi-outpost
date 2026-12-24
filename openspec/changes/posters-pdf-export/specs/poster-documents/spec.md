## ADDED Requirements

### Requirement: ExportToPdf

A poster SHALL export to a PDF of one page, the paper of its format, the poster covering the whole page with no margin added, under the poster's title. Its picture SHALL be stored without loss.

#### Scenario: APdfPageIsThePaper
- **WHEN** a poster of any format is exported to PDF
- **THEN** the file has one page of that format's paper, a 16:9 slide 338.667 × 190.5 mm, and the picture covers all of it

#### Scenario: APdfIsThePosterItself
- **GIVEN** a poster retouched in the editor and not yet saved
- **WHEN** it is exported to PDF and to Word
- **THEN** a PDF reader finds in the PDF the same pixels as in the Word document's picture, the unsaved change included

## MODIFIED Requirements

### Requirement: ExportsNeverOverwrite

Where a host keeps exported files beside the poster, an export SHALL take the poster's name with the extension of its kind and SHALL never replace a file already there; a later export SHALL be numbered.

#### Scenario: ASecondExportIsNumbered
- **GIVEN** `Class rules.docx` already beside the poster
- **WHEN** the poster is exported to Word again
- **THEN** the new file is `Class rules (2).docx`, and the first is unchanged
