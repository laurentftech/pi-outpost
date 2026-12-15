## ADDED Requirements

### Requirement: BenchTrialsHaveSearchTools

A trial's agent SHALL have the programs its `find` and `grep` tools need, fd and ripgrep, as it has them in real use
on this machine, without downloading anything.

#### Scenario: FindWorksInATrial
- **GIVEN** a machine whose pi agent directory holds fd and ripgrep
- **WHEN** a trial runs
- **THEN** its fresh agent directory holds them too; and where one is neither there nor on the `PATH`, the run says which program is missing, which tool will fail, and where to put it
