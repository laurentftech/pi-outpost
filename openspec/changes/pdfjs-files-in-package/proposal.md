## Why

A scanned PDF read with the published package returned its pages as pictures, and Windows OCR found no text on them. Office scanners encode a page's text as JBIG2 over a JPEG background. pdf.js decodes JBIG2 and JPEG 2000 with WebAssembly modules it loads from files, and the package bundles pdf.js without those files: `pdfjs-dist` is not installed with it, so `pdfjsAssetDirs()` found nothing and returned `{}`. The text layer was skipped ("Jbig2Error: JBig2 failed to initialize"), and standard fonts and CJK cMaps were missing too. In a checkout `pdfjs-dist` resolves from `node_modules`, so no test saw it.

## What Changes

- `cli/scripts/build.mjs` copies pdf.js's `wasm/`, `cmaps/`, `standard_fonts/` and its licence into `dist/pdfjs/`.
- `pdfjsAssetDirs()` looks for `pdfjs-dist` where Node resolves it, then `pdfjs/` beside the bundle, then beside the executable, and takes the first that holds the JBIG2 decoder. It also sets pdf.js's verbosity to errors only.
- `build-exe` puts `pdfjs/` beside the executable it builds.
- `check:cli` refuses a tarball without those files.

## Capabilities

### Modified Capabilities

- `pdf-documents`: adds `PdfJsFilesTravelWithThePackage`.

## Impact

`server/src/pdf.ts`, `server/src/buildExe.ts`, `cli/scripts/build.mjs`, `scripts/check-cli-package.mjs`, `docs/sea-packaging.md`; the package grows by about 3.8 MB. The executables attached to a release are single files and do not carry the folder yet; that is a separate change.
