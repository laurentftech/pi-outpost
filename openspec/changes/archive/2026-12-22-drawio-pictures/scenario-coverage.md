# Scenario coverage — drawio-pictures

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| APictureIsDroppedOnTheDiagram | covered | `e2e/drawio-pictures.spec.ts` — a real drop: its centre against the pointer, undo and redo, then the cell in the saved file. |
| APictureIsPastedOnTheDiagram | covered | `e2e/drawio-pictures.spec.ts` — the real clipboard, twice: positions compared, Delete, a drag, then the saved file. |
| APictureIsInsertedFromTheBar | covered | `e2e/drawio-pictures.spec.ts` — the file dialog; the saved PNG's own width and height. |
| APictureIsSentToTheBack | covered | `e2e/drawio-pictures.spec.ts` — the order of the cells in the file after each; buttons disabled without a selection. |
| AFigureTakesNoAddition | covered | `ui/src/components/DrawioFrame.test.tsx` — "ReadingIsReadOnly…": the frame is sent `insert: false` unless its holder asks, and only `DrawioBlock` asks (`ui/src/components/DrawioBlock.test.tsx`). |
| ShapesAreCopiedAndPasted | covered | `e2e/drawio-pictures.spec.ts` — labels, wires, unique ids, ends and steps in the saved file. |
| AShapeIsDuplicatedOrCut | covered | `e2e/drawio-pictures.spec.ts` — boxes drawn after each key, then the saved file. |
| ShapesPastedFromDrawio | covered | `e2e/drawio-pictures.spec.ts` — draw.io's encoded text, with a loose wire; a plain text refused, and typed into a label. |
| ADropOutsideTouchUpOpensNothing | covered | `e2e/drawio-pictures.spec.ts` — a real drop: tabs counted, file compared. |
| AFileWithPicturesOpensAndSaves | covered | `server/test/fileBrowser.test.ts` — 3, 4 and 17 MB; and in the browser, saved past 1.5 MB and opened again (`e2e/drawio-pictures.spec.ts`). |
| TheAgentReadsADiagramWithPictures | covered | `server/test/posterPictureHooks.test.mjs` — what the model receives from the real server. |
| TheAgentEditsADiagramWithPictures | covered | `server/test/posterPictureHooks.test.mjs` — files on disk after an edit, a rewrite and a refused write. |
