# Design

## Errors and warnings

An error is something a reader sees as broken, or that another BPMN tool may refuse. A warning is a choice the author may have meant: the file passes, and the report lists it. A missing business step is neither: no checker can know it, so the report says to reread the process.

## Geometry without false alarms

Pools, lanes, groups, sub-process content and boundary events share space by design and are not compared with what holds them. The content of a collapsed sub-process keeps coordinates but is not drawn, so it is ignored. An arrow may end anywhere inside its shape's outline, because some editors dock at the centre, or up to 5 units outside it for rounding. The outline is the diamond of a gateway and the circle of an event: measured against the box, a live model repaired its arrows onto empty corners and passed. An arrow docked at the centre is not reported for crossing its own shape. Routes through unrelated shapes and label collisions are not checked.

## The picture line

The path is relative to the workspace, percent-encoded, with forward slashes. It is omitted for a file outside the workspace, for a file with errors, and under `pi-outpost mcp`.
