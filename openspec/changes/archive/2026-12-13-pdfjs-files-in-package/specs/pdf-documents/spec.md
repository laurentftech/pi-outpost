# Spec Delta

## ADDED Requirements

### Requirement: PdfJsFilesTravelWithThePackage

The published package and an executable built from it SHALL carry pdf.js's standard fonts, cMaps and its JBIG2 and JPEG 2000 decoders, and pdf.js SHALL be given them, so that a scanned page encoded with JBIG2 or JPEG 2000 decodes where pi-outpost is installed and not only in a checkout.

#### Scenario: PackagedPdfJsDecodesJbig2
- **GIVEN** the PDF code bundled as the package bundles it, run outside the checkout where `pdfjs-dist` does not resolve
- **WHEN** a page whose only content is a JBIG2 image is extracted
- **THEN** without pdf.js's files beside the bundle the image does not decode, and with them it does, from that folder

#### Scenario: PublishedPackageCarriesPdfJsFiles
- **WHEN** the package tarball is checked before publishing
- **THEN** it is refused unless it holds the JBIG2 and JPEG 2000 decoders, the cMaps, the standard fonts and pdf.js's licence

#### Scenario: AnExecutableGetsPdfJsFilesBesideIt
- **WHEN** `build-exe` builds an executable
- **THEN** pdf.js's files are copied into `pdfjs/` beside it, an existing folder is kept unless `--force`, and none found is said
