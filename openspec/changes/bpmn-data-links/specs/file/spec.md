# File Specification

## ADDED Requirements

### Requirement: SavingAFileAnotherProgramHolds

When the operating system refuses to replace a file because another program has it open, a save SHALL be tried again for a short time before it fails. Before each new attempt the system SHALL check again that the file exists and has not changed.

#### Scenario: SaveWhileAnotherProgramHoldsTheFile
- **WHEN** replacing the file is refused for a moment
- **THEN** the save succeeds once it is released
- **AND** it is refused as a conflict if the file was written or removed meanwhile
