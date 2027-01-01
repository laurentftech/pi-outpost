# BPMN diagrams: let the agent produce them and show them

## Why

BPMN 2.0 is the notation teams use for business processes, but a `.bpmn` file currently opens as raw XML in pi-outpost. Mermaid can approximate a workflow, but it cannot display the BPMN semantics or the diagram interchange layout that makes a `.bpmn` file portable. The agent needs a guided way to produce a complete file, and the reader needs to see the result without leaving the conversation.

## What Changes

- A `.bpmn` file opens rendered by the official `bpmn-js` viewer, lazily loaded, with rendered / split / source modes. Split mode redraws the XML draft; a file changed on disk redraws the saved version.
- A workspace `.bpmn` referenced as a picture in a reply is drawn in place. Missing and malformed files name the problem instead of leaving a broken image. HTML and Word exports carry a link to the file.
- Diagram controls offer full-size display, SVG download, original `.bpmn` download and, in a reply, opening the file in the file viewer.
- `bpmn_check` reads a `.bpmn` inside the agent's read zone and reports malformed BPMN, unresolved references, missing diagram interchange data and unusable geometry.
- A bundled `bpmn` skill teaches the agent to write both the BPMN semantics and their `BPMNDiagram` layout, check the file and reference it as a picture in its reply.

## Impact

- `ui`: a lazy `bpmn-js` canvas and block, file-viewer and reply integration, export handling and tests.
- `server`: BPMN parsing and checking, the confined `bpmn_check` tool and its registration in each agent runtime.
- `shared`: diagram-reference handling for document exports.
- `skills/bpmn/`: generation and verification guidance with a complete example.
- `openspec/changes/bpmn-agent-diagrams/`: requirements, design, tasks and scenario coverage.
