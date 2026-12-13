# Spec Delta

## ADDED Requirements

### Requirement: OcrPageKeepsItsPictures

A page read by OCR SHALL still name the pictures it draws, as any other page does: the picture markers SHALL follow the OCR text in that page's section, and the result SHALL say that OCR returns words only and how to ask for those pictures. A page that draws no picture SHALL get neither markers nor that note. In `tables` mode no picture is named, as on any other page.

#### Scenario: OcrPageKeepsItsPictures
- **GIVEN** OCR enabled and a textless page that draws a picture (a scan, JBIG2 included)
- **WHEN** the document is extracted
- **THEN** the page's section holds the OCR text followed by the picture's marker, the note says OCR returns words only and to ask for the picture with images, and that picture is the one `images` returns

#### Scenario: OcrPageWithoutPictureNamesNone
- **GIVEN** OCR enabled and a textless page drawn as vectors, or `tables` mode
- **WHEN** the document is extracted
- **THEN** no picture marker and no picture note appear
