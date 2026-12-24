# Scenario coverage — posters-pdf-export

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| APdfPageIsThePaper | covered | `posters/test/pdf.test.ts` — the five formats: one page, its box in millimetres, the picture over all of it. `e2e/poster-files.spec.ts` reads A4 with pdf.js. |
| APdfIsThePosterItself | covered | `e2e/poster-files.spec.ts` (APdfDownloads) — pdf.js's pixels compared one by one with the Word document's picture, after an unsaved edit that changes them. |
| ASecondExportIsNumbered | covered | `mcp/test/posters.test.ts` — a second Word file and a second PDF numbered, the first ones' bytes intact. |
| TheExportMenuOffersEveryFormat | covered | `e2e/poster-files.spec.ts` (Monkey: the Export menu) — the four entries, the menu inside a window 620 pixels wide, a file made from the keyboard, the menu closed. |
| OneMenuAtATime | covered | `e2e/poster-files.spec.ts` (Monkey: the Export menu) — Insert, Escape, a press in the page, on the bar, a double click on the button: closed each time. |
| APowerPointExportDownloads | covered | `e2e/poster-files.spec.ts` — name and signature of the downloaded file. |
| APdfDownloads | covered | `e2e/poster-files.spec.ts` — name, page, title and picture of the downloaded file. |
| AWordExportIsDownloaded | covered | `e2e/mcp-poster-app.spec.ts` — file in the folder and download through the host, names compared. |
| APdfIsKeptAndDownloaded | covered | `e2e/mcp-poster-app.spec.ts` — both files, the second numbered, the same bytes offered to the host, read by pdf.js. |
| AWordFileFromTheEmbed | covered | `e2e/openwebui-posters.spec.ts` — both sandboxes, name and signature, no request at all. |
| APdfFromTheEmbed | covered | `e2e/openwebui-posters.spec.ts` (AWordFileFromTheEmbed) — read-only and editable embeds, name and signature, no request at all. |
