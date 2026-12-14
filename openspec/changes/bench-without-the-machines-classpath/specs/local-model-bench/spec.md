## ADDED Requirements

### Requirement: HiddenTestsIgnoreTheMachinesClassPath

The programs a check runs SHALL NOT be given the `CLASSPATH` of the machine, and SHALL be given the rest of its environment.

#### Scenario: TheMachinesClassPathIsLeftOut
- **GIVEN** a machine with a `CLASSPATH` that does not hold the current folder
- **WHEN** the hidden tests of a Java task run on a right solution
- **THEN** they pass
