# Design

## One tool for both formats

The extension decides. Two tools would cost two definitions and offer the same three choices. It is deferred like the checks.

## Least change first

`layout: "auto"` tries, in order: the file as it is, the same arrangement with its connectors repaired, and a flow layout. A later one wins only with strictly fewer defects, so a good diagram is never rearranged for nothing. `keep` stops before the flow. `flow` goes straight to it, for a file written with rough positions, and is still refused if it makes the file worse. The reading direction is the one most connectors already have; without one, both are tried.

Defects are those the checks report. Shapes of similar size lying on one another are added: the draw.io check accepts a shape wholly on another, since a badge is one, and a pile of boxes at the origin would pass.

## What is never touched

- **draw.io:** pages are arranged one by one on a normalised copy with ids of its own, because ids repeat between pages and the advice is applied by id. Only positions, waypoints and connector styles are then patched into the original text, cell by cell in document order. The patched file is read back and must hold the same cells, labels, styles of shapes and links, or nothing is written.
- **BPMN:** only the `BPMNDiagram` element is written again; every byte outside it is kept, comments and vendor extensions included.

## Where a flow layout is refused

draw.io: shapes drawn on a larger zone that is not their container, connectors with a free end, or too many shapes. Containers move as a whole and keep their content. BPMN: pools, lanes or groups, whose shapes the layout cannot place; their connectors are still repaired. The report says which applied.

## Routes

draw.io routes its own connectors, so only their ends are fixed, spread along the side facing the other shape. BPMN has no router: forward flows cross the ranks where dagre reserved room for them and turn only in the gaps between ranks; loops go back above the diagram. A flow therefore never crosses a shape it does not join.

## Alternatives measured

ELK gave 6 to 10 defects on the same files for 237 KB compressed against 18 KB, and its bundle carries no licence notice. draw.io's own Tidy Up gave 41 of 48 and needs a browser.
