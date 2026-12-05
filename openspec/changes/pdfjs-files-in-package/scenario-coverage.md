# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/pdfjs-files-in-package/` (3 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| PackagedPdfJsDecodesJbig2 | covered | `server/test/pdf.test.ts`, "PackagedPdfJsDecodesJbig2: …". `server/src/pdf.ts` is bundled with esbuild and the CLI's banner into a temporary folder outside the checkout, and run on `pdf-scan-jbig2.pdf`. It asserts that `pdfjs-dist` does not resolve there (`wasmUrl` null), that without files the picture is "its bitmap is not in the page's object store", and that with `wasm/`, `cmaps/` and `standard_fonts/` copied into `pdfjs/` beside the bundle, `wasmUrl` is that folder and the picture decodes. "takes the first place that holds the JBIG2 decoder…": the candidate order and `verbosity: 0`. By hand: the packed CLI installed outside the checkout read the fixture's text through Windows OCR, and without `dist/pdfjs` it read nothing. |
| PublishedPackageCarriesPdfJsFiles | covered | `scripts/check-cli-package.mjs`, run as `npm run check:cli` in `.github/workflows/release.yml` before publishing. It requires `dist/pdfjs/wasm/jbig2.wasm`, `dist/pdfjs/wasm/openjpeg.wasm`, a cMap, a standard font and `dist/pdfjs/LICENSE` in the `npm pack` file list. By hand, with `cli/dist/pdfjs` moved away, it fails naming all five; with it, it passes. |
| AnExecutableGetsPdfJsFilesBesideIt | covered | `server/test/buildExe.test.ts`, "pdf.js's files beside an executable": the files land in `pdfjs/` beside the target with their content, an existing folder is kept and `--force` is named, `force` replaces it, and no source logs that JBIG2 or JPEG 2000 will not decode. |
