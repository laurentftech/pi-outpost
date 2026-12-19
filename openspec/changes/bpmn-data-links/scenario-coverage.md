# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| AStepKeepsItsDataWhenItsTypeChanges | covered | `ui/src/components/BpmnEditor.test.tsx` — `AStepKeepsItsDataWhenItsTypeChanges` reads each id and reference in the saved file, compares the file after an undo, and changes every task of the 22 reference models. `e2e/bpmn-editor.spec.ts` does it through the menu. |
| AProcessBesideAPoolIsEdited | covered | `ui/src/components/BpmnEditor.test.tsx` — `AProcessBesideAPoolIsEdited` reads the parent of both steps and of their arrow in the saved file. |
| SaveWhileAnotherProgramHoldsTheFile | covered | `server/test/fileBrowserFailures.test.ts` — two tests of that name: a replace refused twice then accepted, and a file written or removed between two attempts, which is left as it is. |
