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
