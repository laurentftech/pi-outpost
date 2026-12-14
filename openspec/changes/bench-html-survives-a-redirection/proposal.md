## Why

`pi-outpost bench report --html > page.html` in Windows PowerShell 5.1 gave a page with three odd characters for each dash: that shell reads a program's output in the console's code page before writing it.

## What Changes

- The HTML report is ASCII alone, every other character written as its code.

## Capabilities

### Modified Capabilities

- `local-model-bench`: the HTML report.

## Impact

`server/src/bench/html.ts`; `docs/local-model-bench.md`. The Markdown report has no such codes: `--out` writes it whole.
