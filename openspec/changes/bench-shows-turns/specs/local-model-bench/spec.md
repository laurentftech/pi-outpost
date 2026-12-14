## ADDED Requirements

### Requirement: TheReportsShowTheTurns

The reports, and a comparison of two configurations, SHALL show for each task the median number of replies of the model over the trials it passed, with how many it passed when not all. A task no trial passed SHALL be shown without a number, and one not run as such. A comparison SHALL show the tasks both were given.

#### Scenario: TurnsAreCountedOnPassedTrials
- **GIVEN** results where a configuration passed a task twice of three trials, and another failed it each time after one or two replies
- **WHEN** the Markdown report, the HTML report and the comparison are built
- **THEN** each shows the first one's median over its two passed trials and "2/3", and no number for the second

#### Scenario: TurnsAreDrawnOnOneScale
- **GIVEN** results where one task took a configuration 30 replies and others took 3 to 6
- **WHEN** the HTML report is built
- **THEN** each task has a panel with a bar per configuration, all panels on the same scale, and a task never passed has no bar and says so

#### Scenario: AFailureCostsTurnsToo
- **GIVEN** a configuration that passed two trials of four, with 12 replies over the four
- **WHEN** the reports are built
- **THEN** beside its overall pass rate, each shows 6 turns per passed trial, not the fewer its successes alone took

#### Scenario: WhatAModelWritesIsShownBesideItsTurns
- **GIVEN** a configuration that passes in few replies and writes much, and one that takes many and writes little
- **WHEN** the reports are built
- **THEN** each shows the tokens written per passed trial, failed trials included, beside the turns

### Requirement: TheReportSaysWhichRunsAreUnfinished

The HTML report SHALL name the configurations that did not run every current task, with how many they ran.

#### Scenario: AnUnfinishedRunIsSaid
- **GIVEN** a configuration with results for two tasks of three
- **WHEN** the HTML report is built
- **THEN** it is named with "2 of 3"; with every task run, nothing is said
