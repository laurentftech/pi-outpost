# Tasks

- [x] 1. One upload store for the websocket and a stream (`server/src/fileBrowser.ts`); `POST /files/upload`, `uploads.maxBytes` and `uploadMaxBytes`.
- [x] 2. The composer and the tree send the file over HTTP; the websocket copy for a server without the route.
- [x] 3. Tests: `server/test/file-upload.test.mjs`, `ui/src/useAgent.test.ts`, `ui/src/components/FileTree.test.tsx`, `ui/src/App.test.tsx`; in the running app, `e2e/tree-file-import.spec.ts` and `e2e/document-tool-resume.spec.ts`.
- [x] 4. Documentation: `docs/configuration.md`, `docs/features.md`, `docs/integrations.md`.
