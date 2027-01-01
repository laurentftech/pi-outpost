# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| BpmnTouchUpBarIsTheDrawioOne | covered | `ui/src/components/BpmnBlock.test.tsx` — `BpmnTouchUpBarIsTheDrawioOne` compares the exact buttons and their order, their disabled state, and that each reaches the editor. |
| BpmnShapesMoveAndArrowsFollow | covered | `e2e/bpmn-touch-up.spec.ts` — `BpmnShapesMoveAndArrowsFollow` drags a task, reads its bounds and the arrow's end on it from the file, and requires no `checkBpmn` issue. |
| AnArrowIsReattached | covered | `e2e/bpmn-touch-up.spec.ts` — `AnArrowIsReattached` requires the same flow id with the new `targetRef` and the new task's `incoming`. |
| ABpmnLabelIsEditedInPlace | covered | `e2e/bpmn-touch-up.spec.ts` — `ABpmnLabelIsEditedInPlace` types markup characters and reads them escaped in the file, with only that line replaced. |
| AnArrowIsDrawn | covered | `e2e/bpmn-touch-up.spec.ts` — `AnArrowIsDrawn` drags the connect handle, reads the new flow and requires no `checkBpmn` issue. |
| TheSelectionIsDeleted | covered | `e2e/bpmn-touch-up.spec.ts` — `TheSelectionIsDeleted` presses Delete and requires the step and its arrow gone, the neighbours joined and no `checkBpmn` issue. |
| UndoRestoresTheBpmnDiagram | covered | `e2e/bpmn-touch-up.spec.ts` — `UndoRestoresTheBpmnDiagram` requires save and undo disabled after the undo, then the first file's text after undoing a saved change. |
| TheBendsOfArrowsAreRemoved | covered | `e2e/bpmn-touch-up.spec.ts` — `TheBendsOfArrowsAreRemoved` goes from six points to two in the file, in one undoable change. |
| ReadingBpmnIsReadOnly | covered | `e2e/bpmn-touch-up.spec.ts` — `ReadingBpmnIsReadOnly` drags and double-clicks outside touch-up and compares the file; split mode has no button. `ui/src/components/BpmnBlock.test.tsx` covers the reply and a draft. |
| BpmnEscapeCancelsTheGestureFirst | covered | `e2e/bpmn-touch-up.spec.ts` — Escape while typing and while dragging leaves the touch-up open with nothing to save; a further one leaves it. Also `ui/src/components/BpmnBlock.test.tsx`. |
| BpmnSavingKeepsTheRestOfTheFile | covered | `e2e/bpmn-touch-up.spec.ts` — only drawing lines differ after a move, and the file is the original again after a second save of the undone change. `ui/src/util/bpmnKeepText.test.ts` covers comments, CRLF, a byte order mark, insertion, removal and order. |
| BpmnFileChangedOnDiskIsNotOverwritten | covered | `e2e/bpmn-touch-up.spec.ts` — the save is refused, the other version is on disk unchanged, and an untouched touch-up then follows the file. |
| UnsavedBpmnTouchUpIsNotLostSilently | covered | `e2e/bpmn-touch-up.spec.ts` — Escape at full size asks, and refusing keeps the change, which is then saved. `ui/src/components/BpmnBlock.test.tsx` covers done. |
| AStepIsAdded | covered | `e2e/bpmn-editor.spec.ts` — `AStepIsAdded` drags from the palette, appends an end event, reads both, the flow and the drawing from the file, and requires every former line in it. |
| AStepChangesType | covered | `e2e/bpmn-editor.spec.ts` — `AStepChangesType` picks User task in the menu, requires the same id, name and arrows as a `userTask`, and the `task` again after undo. |
| APoolAndLanesAreDrawn | covered | `e2e/bpmn-editor.spec.ts` — `APoolAndLanesAreDrawn` requires the pool's `processRef`, two lanes listing all three steps, then the moved step listed in the other lane alone. |
| DetailsTheDrawingDoesNotShow | covered | `e2e/bpmn-editor.spec.ts` — `DetailsTheDrawingDoesNotShow` writes each field, reads the XML it gives, and undoes a message and its reference together. `ui/src/components/BpmnDetails.test.ts` covers where a condition is offered, kept languages and shared messages. |
| AnEmptyBpmnFileStartsADiagram | covered | `e2e/bpmn-editor.spec.ts` — `AnEmptyBpmnFileStartsADiagram` requires the file still empty before the save, then a task that `checkBpmn` accepts. `ui/src/components/BpmnBlock.test.tsx` covers the message shown. |
| StepsAreCopied | covered | `e2e/bpmn-editor.spec.ts` — `StepsAreCopied` copies with the keyboard, and requires two tasks of that name and no duplicate id from `checkBpmn`. |
| EscapeClosesAMenuFirst | covered | `e2e/bpmn-editor.spec.ts` — `EscapeClosesAMenuFirst` closes the menu, the search and a shape being placed, each with one Escape, with nothing to save, and leaves with the next. |
| TheEmbeddedWidgetEditsToo | covered | `e2e/bpmn-editor.spec.ts` — `TheEmbeddedWidgetEditsToo` checks the shadow root, the palette's layout, the loaded icon font, the menu's place, then a step dragged in and a type changed, read from the file. |
| LostCommentsAreSaid | covered | `ui/src/components/BpmnBlock.test.tsx` — `LostCommentsAreSaid` reads the message after such a save, and its absence after the next. |
| BpmnIsDrawnDark | covered | `e2e/bpmn-editor.spec.ts` — `BpmnIsDrawnDark` measures the painted pixels of the ground, a step, the palette, the menu and the details in both themes, and compares the two SVG files. |
| AThemeChangeKeepsTheEdits | covered | `e2e/bpmn-editor.spec.ts` — `AThemeChangeKeepsTheEdits` renames a step, changes the theme, requires the step and the unsaved state kept, undoes, redoes and saves. |
| BpmnIsReadableInBothThemes | covered | `e2e/bpmn-editor.spec.ts` — `BpmnIsReadableInBothThemes` measures the contrast of the painted pixels of each text in each theme, the pad's distance from its shape, and which search takes the typing. |
