# Scenario coverage — posters-picture-folder

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| APicturePutInTheFolderIsListed | covered | `mcp/test/poster-pictures.test.ts` — a name with a space, an accent, an apostrophe, parentheses and `&`: listed exactly, no data, and its marker placed in an attribute and in `url()`. |
| OnlyPicturesOfTheFolderAreRead | covered | `mcp/test/poster-pictures.test.ts` — a link, a hidden file, words named `.png`, a path above and an absolute one: none listed, each write refused by name, no poster made; a folder that is a link refused too. Link cases skipped on Windows. |
| SeveralPicturesAreAddedAtOnce | covered | `e2e/mcp-poster-pictures.spec.ts` — four files in one drop before any poster: three tiles decoded, three files on disk, one scaled to 1200 × 600, the text file named. |
| AnAddedPictureReplacesNothing | covered | `mcp/test/poster-pictures.test.ts` — both files' bytes compared; the same picture again kept once; a name cannot leave the folder. |
| PicturesAreAddedFromTheEditor | covered | `e2e/mcp-poster-pictures.spec.ts` — over a poster with an unsaved correction: added, put on the page, correction still there, both read back after Save. |
| SeveralPicturesAreRemoved | covered | `mcp/test/poster-pictures.test.ts` and `e2e/mcp-poster-pictures.spec.ts` — files and copies gone, the others left, the poster's own picture intact; in the card, a double click on Erase. |
| RemovingAsksFirst | covered | `e2e/mcp-poster-pictures.spec.ts` — Keep, Escape and a changed selection each take the question back; files on disk and calls to the server checked. |
| AReplacedFileIsNotErased | covered | `mcp/test/poster-pictures.test.ts` and `e2e/mcp-poster-pictures.spec.ts` — the new file's bytes intact, the card says so and draws the new one. |
| TheModelCannotRemove | covered | `mcp/test/poster-pictures.test.ts` — the tools offered to the model compared with the full list the server gives. |
| TheModelLearnsWhatWasAdded | covered | `e2e/mcp-poster-pictures.spec.ts` — one context update holding the names, no message sent; after a removal the erased names are gone from it. |
| AHostWithoutContextStillGuides | covered | `e2e/mcp-poster-pictures.spec.ts` — a host without the capability: file kept, status not an error, the next step said, no update sent. |
| OnlyTheNamedPicturesAreShown | covered | `mcp/test/poster-pictures.test.ts` — two of ten, each after its marker, data compared; ten asked for, eight shown and two named. |
| APosterIsCreatedWithPictures | covered | `mcp/test/poster-pictures.test.ts` — file deleted afterwards: picture in the page, marker and no data when read. |
| AFinishedPosterIsDecorated | covered | `mcp/test/poster-pictures.test.ts` and `openspec/changes/archive/2026-12-24-posters-picture-folder/live-run.md` — corrections saved by the person kept, the revision before unchanged; done by a real model too. |
| ABorderStoresEachPictureOnce | covered | `mcp/test/poster-pictures.test.ts` and `e2e/mcp-poster-pictures.spec.ts` — each picture once in the file; twenty elements drawn in the editor, their colours read, two pictures left after a save. |
| AnUnknownPictureIsRefused | covered | `mcp/test/poster-pictures.test.ts` — a missing name and a broken encoding: named, revision and markup unchanged. |
| ALargePhotoBecomesUsable | covered | `e2e/mcp-poster-pictures.spec.ts` — a photo above 6 MB: refused, prepared by the card alone, placed at 1200 × 800, its file's bytes unchanged. |
| AChangedPictureIsPreparedAgain | covered | `mcp/test/poster-pictures.test.ts` — refused rather than placed from the former copy, whose late arrival is refused too. |
| TheToolsSayWhatToDoWithAnAttachedPicture | covered | `mcp/test/poster-pictures.test.ts` — both descriptions read through the client. |
| TheModelShowsTheCard | covered | `openspec/changes/archive/2026-12-24-posters-picture-folder/live-run.md` — a real model with no other tool, two pictures attached: card shown, explained, then the poster made. Run by hand, not repeated by CI. |
| TheToolsSayHowToDecorateAFinishedPoster | covered | `mcp/test/poster-pictures.test.ts` — both descriptions read through the client. |
| UnsavedChangesAreMentioned | covered | `e2e/mcp-poster-pictures.spec.ts` — said on opening and after adding, and no longer once saved. |
| AnUpdateFromAnOldRevisionIsRefused | covered | `mcp/test/posters.test.ts` — unchanged scenario: refused, naming revision 2 and the user. |
