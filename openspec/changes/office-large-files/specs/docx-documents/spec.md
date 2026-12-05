# Spec Delta

## ADDED Requirements

### Requirement: LargeDocumentReadInPlace

`docx_extract` SHALL read a document in place, never loading the whole file: its directory once, then only the parts it needs. A picture's bytes SHALL be read again only when the picture is asked for. A package of up to 20 000 parts SHALL be read, and the default size ceiling SHALL be 512 MB; the ceiling on what one part expands to is unchanged.

#### Scenario: PictureHeavyDocumentIsRead
- **GIVEN** a document over 25 MB holding more than 512 parts, most of them pictures, and one large part nothing refers to
- **WHEN** it is extracted
- **THEN** every picture gets its marker, the large part is not read, and the bytes read are a small fraction of the file

#### Scenario: PictureBytesReadWhenAsked
- **GIVEN** a document extracted from a file source
- **WHEN** a picture's bytes are asked for, twice
- **THEN** they are read from the file the first time, not before, and kept for the second

#### Scenario: LargeDocumentUnderDefaultCeiling
- **GIVEN** that document on disk and the default size ceiling
- **WHEN** the agent calls `docx_extract` on it, naming its last picture
- **THEN** the text comes back with the picture's bytes

#### Scenario: AbsurdDirectoryRefused
- **GIVEN** a package declaring more than 20 000 parts
- **WHEN** it is read
- **THEN** it is refused before its directory is read, naming the limit
