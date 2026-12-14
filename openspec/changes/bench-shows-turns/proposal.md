## Why

Two models that pass the same tasks look alike in the report, though one got there in 8 replies and the other in 32. The time does not tell them apart fairly: it depends on the server and on the machine. Each result has held the number of replies from the start; no report showed it.

## What Changes

- `bench report`, in Markdown and HTML, and `bench compare` show the median number of replies per task, over the trials passed. The page draws them, a panel per task on one scale.
- The page says which configurations did not run every task, sets the intervals off from the bars, and lists first the pairs the sign test tells apart. It is titled "Model benchmark": hosted models are measured too.

## Capabilities

### Modified Capabilities

- `local-model-bench`: the reports.

## Impact

`server/src/bench/report.ts`, `server/src/bench/html.ts`; `docs/local-model-bench.md`. Results already recorded are shown too.
