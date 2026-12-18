## ADDED Requirements

### Requirement: OverlappingInventoriesShareGit

Inventories running at the same time SHALL NOT run the same git command twice at once: one that asks what is already being asked SHALL wait for that answer. An answer SHALL NOT be kept once given.

#### Scenario: OverlappingInventoriesShareTheirQuestions
- **WHEN** the same git question is asked several times while the first is pending
- **THEN** one git command runs and all get its answer or its failure, and the question asked again later runs git again

### Requirement: ASlowInventoryIsExplained

The log line of an inventory that takes longer than two seconds SHALL name the git command it waited longest for, its duration and its folder, when it asked git anything.

#### Scenario: ASlowInventoryNamesItsSlowestCommand
- **WHEN** an inventory has asked git about a repository
- **THEN** the command it waited longest for is reported once, and an inventory that asked nothing reports none
