# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| AStepIsReadWithoutATouchUp | covered | `e2e/bpmn-step-links.spec.ts` — `AStepIsReadWithoutATouchUp` clicks a step whose documentation holds markup, compares the file, begins a touch-up on it and closes the panel. `ui/src/components/BpmnCanvas.test.tsx` covers names drawn outside a shape and letting go. |
| ALinkLeadsToAStep | covered | `e2e/bpmn-step-links.spec.ts` — `ALinkLeadsToAStep` follows two rows of a real table and reads which step is marked, its painted width, and the exported SVG. `ui/src/presentations/structuredExchangeNavigation.test.tsx` and `ui/src/util/bpmnStep.test.ts` cover the address, names holding a `#`, large diagrams and sub-processes. |
| ALinkedStepIsSelectedInATouchUp | covered | `e2e/bpmn-step-links.spec.ts` — the step is selected as the touch-up begins, changed through the menu and saved. Also `ui/src/components/BpmnEditor.test.tsx`. |
| ALinkToAMissingStepIsSaid | covered | `e2e/bpmn-step-links.spec.ts` — `ALinkToAMissingStepIsSaid` follows a link to an id that is not there. Also `ui/src/components/BpmnBlock.test.tsx`. |
