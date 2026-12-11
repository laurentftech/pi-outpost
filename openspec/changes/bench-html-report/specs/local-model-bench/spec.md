## ADDED Requirements

### Requirement: BenchHtmlReport

`pi-outpost bench report --html` SHALL write one self-contained HTML page that loads nothing from
the network. It SHALL show one panel for all tasks, one per criterion and one per language, each
with one bar per configuration, its pass rate and its 95 % interval, configurations in the same
order in every panel, and a table with the same values under each panel. It SHALL also show the
served observations and the pairwise task-by-task comparisons. Every name SHALL be escaped.

#### Scenario: TheHtmlReportChartsEveryCriterionAndLanguage
- **GIVEN** results of two configurations on a C1 task and a Fortran C5 task
- **WHEN** the HTML report is rendered
- **THEN** it has eight panels each with a table, the better configuration first, the interval in each bar's tooltip, the served observations and the pairwise comparison

#### Scenario: TheHtmlReportIsSafeAndOffline
- **GIVEN** a configuration whose model name is markup
- **WHEN** the HTML report is rendered
- **THEN** the name appears escaped, and the page references no external URL, import or `url()`

#### Scenario: ReportHtmlFromTheCommandLine
- **WHEN** `bench report --html` runs on a results folder
- **THEN** it exits 0 and prints an HTML document with the criterion panels
