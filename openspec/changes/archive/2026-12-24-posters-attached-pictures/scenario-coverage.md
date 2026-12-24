# Scenario coverage — posters-attached-pictures

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| PicturesAreListedByMessage | covered | `server/test/attachedPicturesTool.test.ts` — on a session of pi: numbers, message words, types and sizes compared line by line, the tool result's picture absent. `e2e/attached-pictures.spec.ts` lists pictures dropped in the composer. Offered on demand in the three runtimes: `server/test/deferredTools.test.ts`, `server/test/piOutpostTools.test.ts`, `server/test/sandbox-tools.test.ts`. |
| PicturesSurviveACompaction | covered | `server/test/attachedPicturesTool.test.ts` — a compaction made by pi's session manager, the picture checked to be out of the context, its number unchanged. |
| AnAbandonedBranchIsNotListed | covered | `server/test/attachedPicturesTool.test.ts` — a branch taken with pi's session manager: only the new branch's picture, numbered 1. |
| NoPictureIsSaidPlainly | covered | `server/test/attachedPicturesTool.test.ts` — no picture, and the context a sub-agent gives, both with a save asked for: refused, folder empty. |
| AForgottenPictureIsShownAgain | covered | `server/test/attachedPicturesTool.test.ts` — after a compaction, the bytes returned are those attached; eight at most; none for a model without vision. |
| PicturesBecomeProjectFiles | covered | `server/test/attachedPicturesTool.test.ts` and `e2e/attached-pictures.spec.ts` — folder created, files compared byte for byte with what was attached, answer compared in full. |
| AnExistingFileIsKept | covered | `server/test/attachedPicturesTool.test.ts` and `e2e/attached-pictures.spec.ts` — the file already there unchanged, the other written; the same path twice in one call keeps the first. |
| AWrongExtensionIsCorrected | covered | `server/test/attachedPicturesTool.test.ts` — a JPEG declared PNG and asked for as `.png`: refusal names JPEG and `.jpg`, folder empty. |
| AnUnsupportedPictureIsNamed | covered | `server/test/attachedPicturesTool.test.ts` — HEIC bytes declared PNG: named in the list and at saving, folder empty. |
| NothingIsWrittenOutsideTheZone | covered | `server/test/attachedPicturesTool.test.ts` — above the project, an absolute path elsewhere, a link leaving it, a read-only project: refused, both folders still empty. The link case is skipped where links cannot be made. |
| AScreenshotLeavesNoFile | covered | `openspec/changes/archive/2026-12-24-posters-attached-pictures/live-run.md` — a real model asked about three attached images answers without calling a tool, no file. `e2e/attached-pictures.spec.ts`: sending pictures leaves the project's file list as it was. |
| AttachedPicturesDecorateANewPoster | covered | `openspec/changes/archive/2026-12-24-posters-attached-pictures/live-run.md` — two requests with a real model, the posters then opened in the editor: every frame drawn. `e2e/attached-pictures.spec.ts` plays the same chain with a scripted model, up to the saved file. |
| AttachedPicturesDecorateAFinishedPoster | covered | `openspec/changes/archive/2026-12-24-posters-attached-pictures/live-run.md` — a real model: corrected text and own picture still there, eight frames drawn, no picture over a text, measured in the editor. |
| PicturesNotAttachedStillGetAFrame | covered | `posters/test/guide.test.ts` — the skill's step read: save and name the file for attached pictures, an empty frame only for the others. |
| ABorderOfPhotosCanBeSaved | covered | `e2e/attached-pictures.spec.ts` — 24 frames, each 405 × 270, saved, the file's size under 2 MB. Checked to fail with the sizing removed. |
| ALargeFrameKeepsItsSharpness | covered | `e2e/attached-pictures.spec.ts` — a 700-pixel frame gets a picture 1200 pixels wide. |
