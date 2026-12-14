## ADDED Requirements

### Requirement: TheHtmlReportIsAscii

The HTML report SHALL hold ASCII characters alone, every other one written as a character reference, so that a shell that re-encodes what it redirects leaves it as it is.

#### Scenario: TheHtmlReportSurvivesARedirection
- **GIVEN** results whose configuration and model have accents
- **WHEN** the HTML report is written to the standard output, and redirected by a shell that re-encodes it
- **THEN** the page shows the same text as one written with `--out`
