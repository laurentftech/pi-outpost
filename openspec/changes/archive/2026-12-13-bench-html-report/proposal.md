## Why

`pi-outpost bench report` gives Markdown tables. Comparing several configurations across six
criteria and five languages, with their uncertainty, is far quicker on charts, and the ranking is
shared at the office as a file people open, often offline.

## What Changes

- `pi-outpost bench report --html` writes one self-contained HTML page (no network, no external
  script, style or font): small multiples, one panel per criterion and per language, one bar per
  configuration with its 95 % Wilson interval, the same configuration order in every panel (best
  overall first), a cross-panel highlight and tooltip on hover or keyboard focus, and a table twin
  under each panel.
- The page also carries the "as served" observations and every pairwise task-by-task comparison.
- One bar colour, validated in light and dark: configurations are told apart by their row label,
  so the page holds any number of them.

## Impact

- New `server/src/bench/html.ts`; `--html` flag in `server/src/bench/command.ts`.
- `docs/local-model-bench.md`.
