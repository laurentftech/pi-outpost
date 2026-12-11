# Scenario coverage — bench-html-report

One capability, `local-model-bench`, 3 scenarios, all in `server/test/bench.test.ts`. The page was
also rendered in Chromium (Playwright), light and dark, with a hover over one configuration: the
same configuration lit in all 12 panels, the tooltip showed rate, count and interval, and the
console logged no error.

## local-model-bench

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| TheHtmlReportChartsEveryCriterionAndLanguage | covered | `server/test/bench.test.ts`, "the HTML report draws one panel per criterion and language, each with its table, and fetches nothing": 8 panels, 8 tables, Fortran panel, order, tooltip interval, served row and pairwise row. |
| TheHtmlReportIsSafeAndOffline | covered | `server/test/bench.test.ts`, same test: the markup name is absent and present escaped; no `src`/`href` to `//`, no `@import` or `url(`. |
| ReportHtmlFromTheCommandLine | covered | `server/test/bench.test.ts`, "bench report --html writes the page". |
