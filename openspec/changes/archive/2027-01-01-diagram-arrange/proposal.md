# Arrange draw.io and BPMN diagrams

## Why

The agent writes diagrams blind: it computes every coordinate, `drawio_check` or `bpmn_check` lists the defects, and it copies the fixes back by hand. Small models stop early or copy wrongly. Yet the fixes are mechanical. On 18 draw.io files from real runs, following `drawio_check`'s own advice took 77 defects to 34, and placing the shapes with `dagre`, which the project already ships, took them to 3. A live BPMN run repaired its arrows three times and still drew them onto empty corners.

## What Changes

- One tool, `diagram_arrange`, rewrites the layout of a `.drawio` or `.bpmn` file in place and nothing else: labels, colours, ids, links and the BPMN process stay as written.
- It first keeps the author's arrangement and repairs the connectors. It places the shapes again, as a flow, only when serious defects remain or when asked, and keeps a result only if it has fewer defects.
- For BPMN it also draws a process that has no `BPMNDiagram` yet, so the agent can write the semantics alone.
- The skills, and the two checks' guidance, tell the agent to use it instead of computing coordinates again.

## Impact

- `shared`: draw.io arranging and patching; `server`: BPMN arranging, the tool, its registration in each runtime and the sandbox's writing tools; `skills/drawio`, `skills/bpmn`, docs.
- No new dependency: `dagre` stays in `shared`, behind a small helper both formats use.
