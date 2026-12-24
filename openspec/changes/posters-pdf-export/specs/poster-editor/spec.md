## ADDED Requirements

### Requirement: ExportsAreInOneMenu

The editor SHALL offer its exports in one **Export** menu: PDF, Word, PowerPoint and web page, in every host and also where the poster cannot be edited.

#### Scenario: TheExportMenuOffersEveryFormat
- **WHEN** the person opens the Export menu
- **THEN** it lists PDF, Word, PowerPoint and web page, inside the window even when that is narrow, and choosing one closes the menu and makes that file

#### Scenario: OneMenuAtATime
- **GIVEN** the Export menu open
- **WHEN** the person opens Insert, presses Escape, or presses anywhere else, the page included
- **THEN** the Export menu closes
