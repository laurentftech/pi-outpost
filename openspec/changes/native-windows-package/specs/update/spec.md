# Spec Delta

## MODIFIED Requirements

### Requirement: UpdateActsOnTheRunningInstallation

The system SHALL determine which installation the running process belongs to, and SHALL act only on that one. It MUST NOT run an installation command whose effect would land somewhere other than the copy being executed.

Before installing, the command SHALL print the exact command it is about to run.

For an installation it cannot upgrade itself, the command SHALL refuse and SHALL name the action the operator should take instead. Refusing SHALL exit non-zero.

#### Scenario: UpgradesAGlobalPackageInstall
- **GIVEN** pi-outpost is running from a globally installed package
- **WHEN** the operator runs the update command
- **THEN** it prints the install command, runs it, and reports the version it moved to

#### Scenario: RefusesToUpgradeARepositoryCheckout
- **GIVEN** pi-outpost is running from a source checkout
- **WHEN** the operator runs the update command
- **THEN** it refuses, explains that the copy is a working tree, and names the version-control command instead of installing a second copy elsewhere

#### Scenario: ExplainsThatAnEphemeralRunIsAlreadyCurrent
- **GIVEN** pi-outpost is running through a one-off package runner that fetches on every invocation
- **WHEN** the operator runs the update command
- **THEN** it explains that the next run already fetches the newest version, and installs nothing

#### Scenario: RefusesToReplaceASelfContainedExecutable
- **GIVEN** pi-outpost is running as a single-file executable that no package manager installed
- **WHEN** the operator runs the update command
- **THEN** it refuses to replace the running file and points at where a newer build is published

#### Scenario: UpgradesANativePackageInstall
- **GIVEN** the native program is running from its globally installed package
- **WHEN** the operator runs the update command
- **THEN** it prints and runs the install command for the native package, not for `pi-outpost`, and reports the version it moved to
