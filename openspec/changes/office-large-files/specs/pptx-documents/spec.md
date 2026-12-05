# Spec Delta

## ADDED Requirements

### Requirement: LargePresentationReadInPlace

`pptx_extract` SHALL read a presentation in place, as `docx_extract` reads a document: never the whole file, the directory once, the parts it needs. A package of up to 20 000 parts SHALL be read, and the default size ceiling SHALL be 512 MB.

#### Scenario: ThousandsOfPartsRead
- **GIVEN** a presentation over 25 MB holding more than 2048 parts
- **WHEN** the agent calls `pptx_extract` on it under the default ceiling
- **THEN** its slides' text comes back

#### Scenario: AbsurdDeckDirectoryRefused
- **GIVEN** a package declaring more than 20 000 parts
- **WHEN** it is extracted
- **THEN** it is refused with a message naming the limit
