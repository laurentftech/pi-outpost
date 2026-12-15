## ADDED Requirements

### Requirement: BenchHardTasks

Tasks tagged `hard` SHALL be a suite apart, for models the others no longer separate. They SHALL be selected only
when `--tasks` names them, by id or by tag, and never change a ranking made without them. Every one SHALL have a
reference answer that its checks accept.

#### Scenario: HardTasksComeOnlyWhenNamed
- **GIVEN** tasks tagged `hard` among the shipped ones
- **WHEN** tasks are loaded without a filter, or by criterion
- **THEN** no hard task is among them; `hard`, or a task's own id, selects them, and `all` selects every task

#### Scenario: HardResultsAreRankedApart
- **GIVEN** a results folder with results for usual and hard tasks
- **WHEN** `report` or `compare` runs
- **THEN** only the usual tasks count, and `report` says the others are apart; with `--tasks hard` only the hard ones count

#### Scenario: EveryHardTaskHasAReferenceAnswer
- **GIVEN** each hard task whose toolchain is installed
- **WHEN** its checks run on the files given, then on its reference answer
- **THEN** its hidden tests fail first, and every check passes second
