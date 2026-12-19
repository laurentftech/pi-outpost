# BPMN files of other tools

## Why

The BPMN Model Interchange Working Group publishes [22 reference diagrams](https://github.com/bpmn-miwg/bpmn-miwg-test-suite/tree/master/Reference), as various tools write them. `bpmn_check` refused 12 of them, most for no defect, one of them being data objects, which our own palette adds. The viewer refused any file with a part it could not read. And saving a touch-up wrote most of them out anew instead of keeping their text.

## What Changes

- `bpmn_check` no longer reports data objects without a shape, the declaration of another encoding, a called process that is not drawn, or one drawn inside its expanded call activity. It reports characters that are not UTF-8.
- The viewer draws what it can of a file and says what it could not read. A file whose characters were lost in reading is not offered for touch-up.
- Saving keeps the text of these files: the order of steps, what the editor adds or leaves out as it opens a file, and their own prefixes. What is written is declared as UTF-8.
- The reference models join the tests, so CI runs on them.

## Impact

- `server`: `bpmn.ts`, `bpmnLayout.ts`. `ui`: `bpmnKeepText.ts`, `bpmnWarnings.ts`, `BpmnEditor`, `BpmnCanvas`, `BpmnBlock`.
- `server/test/fixtures/bpmn-miwg` (1.4 MB, CC BY 3.0, not published).
- `docs/features.md`, `docs/quality.md`.
