# Scenario coverage — posters-adopt-files

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| ADroppedPosterIsListedAndOpened | covered | `mcp/test/posters.test.ts` — listed through the client, shown at revision 1, the picture handed to the editor, the file's bytes and the folder's content compared. |
| ADroppedPosterIsRetouched | covered | `e2e/mcp-poster-app.spec.ts` — a real correction and Save in the editor; the file and both revisions read back. |
| AnUnusableFileIsRefused | covered | `mcp/test/posters.test.ts` — no format, and a script: each reason, unchanged bytes, no history left, another poster still opened. |
| DroppedFilesWithOneNameEachOpen | covered | `mcp/test/posters.test.ts` — three posters competing for one id, each id opened and its text checked. |
| AListedIdKeepsItsFile | covered | `mcp/test/posters.test.ts` — files sorting first added after the listing, one listed file removed; each id opened and its text checked, the removed one refused. |
| ALinkIsNotFollowed | covered | `mcp/test/posters.test.ts` — a symbolic link to an outside poster, not listed and refused; skipped on Windows, where creating one needs elevation. |
