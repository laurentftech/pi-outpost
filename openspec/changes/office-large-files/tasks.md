# Tasks

- [x] 1. Read a package from a file source in `office/src/zip.ts`, its directory once per source; `openFileSafely` in `server/src/readFileSafely.ts`.
- [x] 2. `docx_extract` and `pptx_extract` open the file and read it in place; picture bytes read again only when asked for.
- [x] 3. Part ceiling 20 000; default `docx.maxBytes` and `pptx.maxBytes` 512 MB.
- [x] 4. Tests: `server/test/officeLargeFiles.test.ts`, `server/test/pptx.test.ts`, `server/test/config.test.ts`; in the running app, `e2e/office-large-file.spec.ts`.
- [x] 5. Documentation: `docs/configuration.md`.
