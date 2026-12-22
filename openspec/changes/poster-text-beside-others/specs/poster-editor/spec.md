# poster-editor

## ADDED Requirements

### Requirement: WordsBesideOthersAreCorrected

An element holding words of its own beside empty elements, icons, pictures or emphasised words, a table's cell included, SHALL be corrected in place like any text. What stands beside the words SHALL be kept.

#### Scenario: ATextBesideABoxIsCorrected
- **GIVEN** a line made of a box to tick and a sentence, a table, and lines holding an icon or a picture
- **WHEN** the reader double-clicks each text, changes a word and saves
- **THEN** the poster holds the new words, with the boxes, the icon and the picture still beside them
- **AND** one undo takes a correction back
