# Design

## Official rendering, loaded only when needed

`bpmn-js` owns BPMN parsing and rendering. A small React canvas wraps `NavigatedViewer`, fits the diagram to its viewport and exposes `saveSVG`. The canvas and its styles sit behind a lazy import so sessions that never open BPMN do not pay for the viewer. The block owns file reading, error display, enlargement and downloads; the file viewer and replies share that block.

The viewer destroys its diagram-js instance on unmount. Imports are serialized on that instance and import generations ignore late completions after the XML changes or the component closes, so two parses never share the viewer concurrently and an old file cannot be drawn under a new one. Fitting waits for a measurable canvas; a repair that was hidden by an error is fitted by the ResizeObserver when it becomes visible.

## Untrusted XML remains inert

The viewer path uses modular browser code rather than the globals and dynamic evaluation that forced draw.io into a frame. Source inspection of `Viewer` and `NavigatedViewer` found no XML-driven script evaluation or network loader, and diagram labels are assigned through `textContent`. The running-app tests must prove that hostile labels remain text, create no executable markup and cause no external request. A failure of that boundary requires moving the canvas into an opaque-origin frame rather than weakening the test.

## Semantic XML and display XML are both required

BPMN semantics alone do not tell a viewer where to draw anything. The skill therefore requires a `bpmndi:BPMNDiagram` with a plane, a shape and bounds for every flow node, and an edge with at least two waypoints for every sequence flow. `bpmn_check` uses `bpmn-moddle`, the same metamodel family as the viewer, and treats parser warnings such as duplicate ids and unresolved references as errors. It adds checks for the diagram, plane, DI references, bounds and waypoints that `fromXML` does not require.

The checker refuses DOCTYPE and entity declarations, reads only inside the configured read zone and waits for an in-flight write to the same file before reporting. It writes nothing.

## One generation loop

The bundled skill follows the existing draw.io loop: plan the process, write a `.bpmn` with ordinary file tools, run `bpmn_check` after the write, fix every error, then show the checked file as `![name](./path/file.bpmn)`. The tool is deferred like `drawio_check` and registered for embedded, RPC and sandboxed sessions. Export code treats the reference as a link because a standalone HTML or Word document cannot carry the interactive viewer.
