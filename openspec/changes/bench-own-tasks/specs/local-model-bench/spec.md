## ADDED Requirements

### Requirement: BenchOwnTasks

`--tasks-dir` SHALL add the tasks of each given folder to the shipped tasks. Two tasks with the
same id SHALL be refused with both folders named. `report` and `compare` SHALL name on stderr every
task whose results they left out because the suite does not hold it.

#### Scenario: OwnTasksJoinTheShippedSuite
- **GIVEN** a folder holding one task of its own
- **WHEN** `bench list` runs with `--tasks-dir` on that folder
- **THEN** it lists every shipped task and that task, and a tag filter selects it

#### Scenario: ReportNamesResultsItCannotPlace
- **GIVEN** a result for a task of one's own
- **WHEN** `bench report` runs without its `--tasks-dir`, then with it
- **THEN** the first names the task on stderr and ranks over the shipped suite, the second counts it with no warning

#### Scenario: DuplicateTaskIdIsRefused
- **GIVEN** a folder holding a task whose id is already shipped
- **WHEN** `bench list` runs with `--tasks-dir` on that folder
- **THEN** it exits 1 naming both folders
