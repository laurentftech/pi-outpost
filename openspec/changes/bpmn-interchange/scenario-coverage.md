# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| ReferenceModelsPass | covered | `server/test/bpmn.test.ts` — `ReferenceModelsPass` checks each of the 22 files and compares its errors with the ones expected, none for 20 of them. |
| DataIsDrawnByItsReference | covered | `server/test/bpmn.test.ts` — `DataIsDrawnByItsReference` with and without the shape of the reference. `e2e/bpmn-editor.spec.ts` adds one from the palette and checks the saved file. |
| ACalledProcessMayBeDrawnOrNot | covered | `server/test/bpmn.test.ts` — `ACalledProcessMayBeDrawnOrNot`, with the counter-examples: half outside, in a collapsed activity, and a process nothing calls. |
| AnotherEncodingIsReadOrSaid | covered | `server/test/bpmn.test.ts` — `AnotherEncodingIsReadOrSaid` with an ASCII file, then with real Latin-1 bytes. |
| UnreadPartsAreSaidAndKept | covered | `e2e/bpmn-editor.spec.ts` — `UnreadPartsAreSaidAndKept` reads the message, renames a step and compares every line of the file. `ui/src/components/BpmnEditor.test.tsx` covers a reference next to the edit. |
| AMisreadFileIsNotTouchedUp | covered | `e2e/bpmn-editor.spec.ts` — `AMisreadFileIsNotTouchedUp` opens a file of Latin-1 bytes. Also `ui/src/components/BpmnBlock.test.tsx`. |
| DiagramsOfOtherToolsAreEdited | covered | `ui/src/components/BpmnEditor.test.tsx` — `DiagramsOfOtherToolsAreEdited`, for each of the 22 files and one of our own: after a move only drawing lines differ; after a rename, an addition, a change of type and a deletion, the text and every remaining extension are kept, and the file opens again with the edits. |
