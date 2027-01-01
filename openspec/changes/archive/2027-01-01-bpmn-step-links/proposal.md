# Links to a step of a BPMN process

## Why

A structured table can carry requirements, and each row a link to a file. Pointed at a BPMN process, the link opened the whole diagram, and the reader had to look for the step.

## What Changes

- A location such as `diagrams/order.bpmn#Task_Review` opens the diagram with that step standing out, and a touch-up begins with it selected.
- Outside a touch-up, a click on a step shows its details, to read. A link shows them for its step.
- A link to a step the diagram no longer has says so.
- The `bpmn` skill tells the agent to link requirements to steps this way.
- A film on the web page shows it: meeting notes turned into requirements and a process. The README and the page picture the BPMN editor.

## Impact

- `shared`: `resourceTarget.ts`. `ui`: `bpmnStep.ts`, `BpmnCanvas`, `BpmnEditor`, `BpmnBlock`, `FileViewer`, and the `openFile` action.
- `skills/bpmn`, `docs/`, `scripts/demo`.
