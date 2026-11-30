# Spec Delta

## ADDED Requirements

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
