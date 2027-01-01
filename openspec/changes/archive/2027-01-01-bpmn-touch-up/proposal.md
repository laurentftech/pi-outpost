# BPMN touch-up and editor

## Why

A `.drawio` diagram can be touched up where it is drawn. A `.bpmn` one is read-only: to move a step or correct a word, the reader asks the agent, edits XML or leaves for another program. draw.io has a complete editor on the desktop that the file can be handed to; nothing comparable is associated with `.bpmn` on most machines, so a touch-up alone would leave no way to add a step.

## What Changes

- The file viewer and the full-size view offer **✎ touch up** on a `.bpmn` diagram, with the bar, saving, conflict refusal, Escape and questions of the draw.io touch-up.
- Shapes move and resize, arrows are re-attached, drawn and bent, names are edited in place, the selection is deleted, and everything can be undone.
- Saving keeps the file's own text wherever the touch-up changed nothing, comments included.
- The touch-up behaviour moves out of `DrawioBlock` into code both formats share.

- It is a complete editor: a palette, the next step from a shape, a change of type, pools and lanes, copy and paste, search.
- A details panel edits what the drawing does not show: documentation, conditions, timers, and what messages, signals, errors and escalations are called.
- An empty `.bpmn` file can be started from.
- Drawings and their editor follow the dark theme.
- BPMN drawings and their editor are styled inside the embedded widget, which did not see their stylesheets.

There is no wire style, as BPMN has none to store. Engine-specific properties (Camunda and others) are kept, not edited.

## Impact

- `ui`: new `touchUp.tsx`, `BpmnEditor.tsx`, `BpmnDetails.tsx`, `bpmnKeepText.ts` and `bpmnStyles.ts`; `DrawioBlock`, `BpmnBlock`, `BpmnCanvas` and `FileViewer`.
- `docs/features.md`.
