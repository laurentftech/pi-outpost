# Data kept when a BPMN step changes type, and saves that survive a held file

## Why

Changing the type of a step that reads or writes data cut it from that data: the saved file named inputs and outputs it no longer held. It happened in 8 of the 22 reference models. In a ninth, where a process is drawn beside a pool without one of its own, changing a type or adding a step failed halfway.

Saving any file could also fail once on Windows because an antivirus, an indexer or a synchronised folder had it open at that moment.

## What Changes

- A step keeps its inputs, outputs, properties and loop, with their ids, when its type changes, and undoing gives the file back.
- Steps of a process without a pool can be changed, added and linked beside a pool.
- A save refused because another program holds the file is tried again for under a second. Each time, the file is checked again for changes first.
- An Escape pressed as the editor appears is the diagram's.

## Impact

- `ui`: `bpmnDataLinks.ts`, `bpmnLooseProcess.ts`, `BpmnEditor`, `touchUp`. `server`: `fileBrowser.ts`.
