# test-coverage Specification

## Purpose

What the coverage run measures and when it fails: every file of `server/src`, `shared/src` and `ui/src`
held to a per-file floor, and each file's figures counted once, whichever suites ran it.

## Requirements

### Requirement: EveryFileReachesTheFloor

The coverage run SHALL fail when a file of any scope is below the per-file floor (75%) for lines,
branches or functions it has something to count in, naming the file, the measure and its
covered/total, even when the file's scope meets its thresholds. A file listed in the floor's
exceptions, with its reason, SHALL not fail the run while it is below the floor; an exception whose
file reached the floor or is no longer reported SHALL fail the run.

#### Scenario: AFileBelowTheFloorFailsCi
- **GIVEN** a scope that meets its thresholds and a file in it below 75% of its lines and functions
- **WHEN** the coverage run completes
- **THEN** the run fails, naming that file with each measure below the floor and its covered/total, and no file at or above the floor is named

#### Scenario: AnExceptionOnlyShrinks
- **GIVEN** a file below the floor listed in the exceptions, and an exception for a file that reached the floor
- **WHEN** the coverage run completes
- **THEN** the file below the floor is not failed, and the exception for the file at the floor fails the run until it is removed, as does one for a file no longer reported

### Requirement: SharedBranchesAreCountedOnce

A file run by more than one suite side (server and UI) SHALL have its branches counted from a single
side's list: the side that covers the largest share of them. The run SHALL NOT add the sides' branch
lists together, since the sides convert different JavaScript for the same source and their branches
do not correspond. Lines and functions remain the union of every side's hits.

#### Scenario: SharedBranchesAreCountedOnce
- **GIVEN** a shared file whose branches the server side covers at 25 of 26 and the UI side at 3 of 26
- **WHEN** the coverage run merges both sides
- **THEN** the file's branches are reported as 25 of 26, not 28 of 52

### Requirement: ServerCoverageIncludesIntegrationSuites
The server's coverage SHALL count the code run by the integration suites inside the server
processes they start, together with the code run by the unit suites, in one figure.

#### Scenario: CodeReachedOnlyThroughTheServerProcessIsCovered
- **GIVEN** a server function that only an integration suite reaches, through the server it starts
- **WHEN** the coverage run completes
- **THEN** that function's lines are reported as covered

#### Scenario: UnitAndIntegrationCountsAreMerged
- **GIVEN** a source file whose lines are run partly by a unit suite and partly by an integration suite
- **WHEN** the coverage run completes
- **THEN** the file's covered lines are the union of both

### Requirement: SharedCodeIsCreditedByEverySuite
The coverage of `shared/src` SHALL count the code run by the server suites and by the UI
suites together: a line, branch or function is covered when any suite runs it.

#### Scenario: SharedCodeRunOnlyByUiTestsIsCovered
- **GIVEN** a function in `shared/src` that only a UI test runs
- **WHEN** the coverage run completes
- **THEN** that function and its lines are reported as covered

#### Scenario: SharedCountsAreTheUnionOfServerAndUiSuites
- **GIVEN** a file in `shared/src` run partly by a server suite and partly by a UI suite
- **WHEN** the coverage run completes
- **THEN** its covered lines, branches and functions are the union of both, over one total

### Requirement: CoverageIsComputedOverTheFullInventory
Coverage SHALL be computed over every source file under `server/src`, `shared/src` and
`ui/src`, except the files on a published exclusion list, with a figure for each of the three.
A file that no test loads SHALL count with all its lines uncovered.

#### Scenario: UnloadedFileCountsAsUncovered
- **GIVEN** a new file under `server/src` that no test imports
- **WHEN** the coverage run completes
- **THEN** the report lists that file at 0% and its lines are in the total

#### Scenario: CentralEntryPointIsMeasured
- **WHEN** the coverage run completes
- **THEN** `server/src/index.ts` is in the report and counted in the total, not set aside

### Requirement: OnlyExecutableCodeIsCounted
A line SHALL count toward coverage only when it produces code: comments, blank lines and
what TypeScript erases (interfaces, type aliases, type-only imports) SHALL be neither covered
nor uncovered lines. A file that produces no code SHALL NOT be owed in the report.

#### Scenario: CommentLinesAreNotCounted
- **GIVEN** a source file with comment and blank lines inside a function the tests run
- **WHEN** the coverage run completes
- **THEN** those lines are absent from the file's line total, and its covered lines are lines of code

### Requirement: ExclusionsArePublishedWithTheirReason
Every file left out of the inventory SHALL be listed, with the reason, in one place that the
coverage run reads, and the run summary SHALL show that list.

#### Scenario: ExcludedFileIsNamedInTheSummary
- **GIVEN** a file on the exclusion list
- **WHEN** the coverage summary is written
- **THEN** it names that file and the reason it is excluded

#### Scenario: UnlistedFileCannotBeExcludedSilently
- **GIVEN** a file under `server/src`, `shared/src` or `ui/src` that is not on the exclusion list
- **WHEN** the coverage run completes
- **THEN** that file is part of its scope's total

### Requirement: SummaryPublishesCountsNotOnlyPercentages
The coverage summary SHALL report, for each scope and each file, and for lines, branches and
functions, the covered count and the total count behind each percentage.

#### Scenario: SummaryShowsNumeratorAndDenominator
- **WHEN** the coverage summary is written
- **THEN** each of lines, branches and functions shows covered/total and the percentage, per scope and per file

### Requirement: ThresholdsFailTheRun
The coverage run SHALL fail when a scope's line, branch or function coverage falls below the
threshold configured for that scope.

#### Scenario: CoverageBelowThresholdFailsCi
- **GIVEN** a change that leaves a scope's branch coverage below its threshold
- **WHEN** the coverage run completes
- **THEN** the run exits non-zero and names the scope and the measure that fell short

### Requirement: ChildCoverageCannotBreakTheRun
A server process's coverage data SHALL be reduced to the measured sources (`server/src` and
`shared/src`) before the run reads it, so its size stays bounded whatever the dependencies the process loaded.

#### Scenario: LargeDependencyDoesNotInflateCoverageData
- **GIVEN** an integration suite whose server loads pdf.js
- **WHEN** that server stops in a coverage run
- **THEN** the coverage kept for it contains only entries for files under `server/src` or `shared/src`

#### Scenario: UnreadableChildCoverageIsReported
- **GIVEN** a server killed before it finished writing its coverage
- **WHEN** the coverage run reads that server's data
- **THEN** the run reports the unreadable file and continues, rather than failing on a JSON parse error

### Requirement: CoverageStaysOutOfOtherChildren
Coverage collection SHALL reach only the server processes the test harness starts in
coverage mode. Agent, terminal and other processes the server starts SHALL NOT write
coverage, and outside coverage mode no child SHALL write coverage.

#### Scenario: AgentChildReceivesNoCoverageSink
- **GIVEN** a coverage run
- **WHEN** the server under test starts an agent child process
- **THEN** that child has no coverage directory set

#### Scenario: ServerChildWritesNoCoverageOutsideCoverageMode
- **GIVEN** a test run that is not a coverage run
- **WHEN** the harness starts a server
- **THEN** that server has no coverage directory set
