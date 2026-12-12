# Spec Delta

## ADDED Requirements

### Requirement: ViewerDrawsScannedPages

The viewer SHALL draw the pictures of a page in the encodings document scanners use (JBIG2, CCITT
fax and JPEG 2000), in the application and in the embedded widget. The decoders SHALL come with the
interface, never from a third party, and SHALL be loaded only for a document that needs one.

#### Scenario: AScanIsDrawn
- **GIVEN** a PDF whose page is one picture in JBIG2, CCITT fax or JPEG 2000
- **WHEN** the user opens it in the viewer
- **THEN** the picture is drawn on the page
