# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheHtmlReportSurvivesARedirection | covered | `server/test/bench.test.ts`: a page with accents, dashes and an emoji holds ASCII alone, which every code page reads alike, and decodes to the same text; no code lands in the style or the script |
