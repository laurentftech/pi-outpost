## ADDED Requirements

### Requirement: TheReportsShowTheTurns

The reports, and a comparison of two configurations, SHALL show for each task the median number of replies of the model over the trials it passed, with how many it passed when not all. A task no trial passed SHALL be shown without a number, and one not run as such. A comparison SHALL show the tasks both were given.

#### Scenario: TurnsAreCountedOnPassedTrials
- **GIVEN** results where a configuration passed a task twice of three trials, and another failed it each time after one or two replies
- **WHEN** the Markdown report, the HTML report and the comparison are built
- **THEN** each shows the first one's median over its two passed trials and "2/3", and no number for the second
