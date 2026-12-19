# Scenario coverage

Evidence is in `server/test/diagramArrange.test.ts`, under tests named after the scenario, unless another file is cited.

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| OnlyTheLayoutChanges | covered | `server/test/diagramArrange.test.ts` arranges every draw.io fixture, automatically and as a flow, and compares each cell's id, label, shape style, size, parent and links; a second file has ids reused between pages, a wrapped cell, an HTML label, text that looks like attributes and a clean page whose exact text must remain. |
| TheProcessIsKeptToTheByte | covered | `server/test/diagramArrange.test.ts` compares everything before and after the diagram for a CRLF file with comments, CDATA naming the diagram, vendor elements and a vendor attribute on a shape. |
| AGoodDiagramIsLeftAlone | covered | `server/test/diagramArrange.test.ts` requires identical text for a clean draw.io page, for the skill's BPMN example, and for the file on disk after the tool ran. |
| NothingWorseIsWritten | covered | `server/test/diagramArrange.test.ts` keeps pages with defects it cannot cure, with dangling connectors, and a process with an unresolved flow, each with its reason; every fixture ends with no more defects than it had. |
| ConnectorsAreRepairedInPlace | covered | `server/test/diagramArrange.test.ts` requires zero defects with no shape moved more than 40 units on four real files, and unchanged BPMN shapes with a flow rerouted or drawn. |
| AMessIsLaidOutAgain | covered | `server/test/diagramArrange.test.ts` takes three real piles and one of boxes at a single place to zero defects without two boxes meeting, and a BPMN flow off the shape it ran through. |
| TheReadingDirectionIsKept | covered | `server/test/diagramArrange.test.ts` checks both directions and the override, for both formats, on the resulting positions. |
| UnsupportedStructuresAreNotLaidOut | covered | `server/test/diagramArrange.test.ts` covers a zone, a loose end, pools, lanes and groups: the reason is given, shapes stay, BPMN flows are still repaired. |
| AProcessWithoutADiagramIsDrawn | covered | `server/test/diagramArrange.test.ts` draws a process with decisions, a loop and a boundary event both ways, requires every element, no check issue and no flow through another shape. `e2e/bpmn-viewer.spec.ts` draws one in the running app. |
| TheToolStaysInTheWritableZone | covered | `server/test/diagramArrange.test.ts` refuses outside paths, links, other kinds, missing, large, unreadable and non-UTF-8 files with the files unchanged; a read-only sandbox has no such tool, and one with a writable folder refuses a file above it. |
| AWriteInTheSameMessageLandsFirst | covered | `server/test/diagramArrange.test.ts` starts two arrangements and a check during a write and requires their order, and that none waits for itself until the timeout. |
| TheAgentArrangesAndShows | covered | `server/test/diagramArrange.test.ts` reads the report and both skills. `e2e/bpmn-viewer.spec.ts` — `TheAgentArrangesAndShows` writes, searches, arranges and draws in the running app, then removes the file under it. |

The running-app test plays a scripted agent: it proves the loop, not that a given model chooses the tool.
