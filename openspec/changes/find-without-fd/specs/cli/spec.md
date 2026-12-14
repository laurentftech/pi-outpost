## ADDED Requirements

### Requirement: DoctorChecksRipgrep

`pi-outpost doctor` SHALL say whether ripgrep, which the agent's `grep` tool runs, is found in the agent directory or
on the `PATH`. Its absence is a warning, since pi may download it.

#### Scenario: DoctorNamesAMissingRipgrep
- **GIVEN** a machine without ripgrep
- **WHEN** `pi-outpost doctor` runs
- **THEN** it warns that `grep` will fail where pi cannot download it, naming the file for this platform and the folder to put it in, and still exits 0 if nothing else is wrong
