# Scenario coverage — bench-own-tasks

One capability, `local-model-bench`, 3 scenarios, all in one test of `server/test/bench.test.ts`:
"your own tasks run next to the shipped ones, and the report says which results it could not place".

## local-model-bench

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| OwnTasksJoinTheShippedSuite | covered | `server/test/bench.test.ts`: `list --tasks-dir` shows a shipped task and the own task's row, the row count is the shipped count plus one, and the `office` tag selects only the own task. |
| ReportNamesResultsItCannotPlace | covered | `server/test/bench.test.ts`: without the folder stderr names `c3-own-sales` and the report is over the shipped count; with it no warning, the count is one more and the C3 column shows the pass. |
| DuplicateTaskIdIsRefused | covered | `server/test/bench.test.ts`: an own `c1-mail-total` makes `list` exit 1 with both folder paths and "give yours another id". |
