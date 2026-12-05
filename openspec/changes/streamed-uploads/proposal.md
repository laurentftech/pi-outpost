## Why

A file dropped in the composer or on the file tree was refused above 25 MB. It travelled as one base64 message on the websocket: held whole in the browser and on the server, about 1 GB for a 300 MB document, and blocking the connection while it travelled. A colleague's 300 MB Word document, which the extractor now reads, could not get into the project this way.

## What Changes

- `POST /files/upload` takes the file's own bytes (`application/octet-stream`) and streams them to disk. The same store as before: the same permission, confinement, name, temporary-file and no-overwrite rules.
- The ceiling is a setting, `uploads.maxBytes`, 512 MB by default, enforced while writing and before writing when the length is declared. The snapshot announces it as `uploadMaxBytes`.
- The composer and the file tree send the `File` itself; nothing is read as base64 in the browser.
- A server that does not announce the route still gets the websocket `upload_file`, at 25 MB. The message stays for existing clients.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `api`: adds `StreamedUploadRoute`.
- `file`: adds `UploadsTravelAsTheirBytes`; `ImportExternalFilesIntoTreeFolders` no longer names 25 MiB.

## Impact

`server/src/fileBrowser.ts` (one store for both transports), `server/src/index.ts` (the route, `uploadMaxBytes`), `server/src/config.ts` (`uploads.maxBytes`), `shared/src/protocol.ts`, `ui/src/useAgent.ts`, `ui/src/uploads.ts`, `ui/src/attachments.ts`, `ui/src/App.tsx`, `ui/src/components/FileTree.tsx`, `ui/src/components/Sidebar.tsx`, documentation.
