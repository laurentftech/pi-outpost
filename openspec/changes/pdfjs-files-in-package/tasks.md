# Tasks

- [x] 1. Copy pdf.js's files into `cli/dist/pdfjs` and resolve them beside the bundle or the executable (`server/src/pdf.ts`, `cli/scripts/build.mjs`).
- [x] 2. `build-exe` places `pdfjs/` beside the executable (`server/src/buildExe.ts`).
- [x] 3. `check:cli` requires the files (`scripts/check-cli-package.mjs`).
- [x] 4. A JBIG2 fixture without a JBIG2 encoder (`server/test/fixtures/make-pdf-jbig2.py`) and the tests in `server/test/pdf.test.ts` and `server/test/buildExe.test.ts`.
- [x] 5. Documentation: `docs/sea-packaging.md`.
