# Spec Delta

## ADDED Requirements

### Requirement: UpdateCanMoveToTheNativePackage

On request, the update command SHALL replace the global package on Node with the native package published for the running system. It SHALL print each command that changes an installation before running it.

It MUST NOT remove the package on Node before the native program has been downloaded and has started on this machine. When the exchange fails after that, it SHALL put back the version that was installed, and SHALL exit non-zero.

A plain update MUST NOT change from one package to the other.

#### Scenario: SwitchesToTheNativePackage
- **GIVEN** pi-outpost is running from its global package on Node
- **WHEN** the operator runs the update command with `--native`
- **THEN** the native package replaces it, the command `pi-outpost` starts the native program, and the version is reported

#### Scenario: TheNativeProgramIsTriedFirst
- **GIVEN** a native program that cannot be downloaded, or does not start on this machine
- **WHEN** the operator asks for the native package
- **THEN** the command says why, and the installed package is not touched

#### Scenario: AFailedSwitchPutsTheNodePackageBack
- **GIVEN** the package on Node has been removed
- **WHEN** npm refuses the native package, or the program it installed does not start
- **THEN** the package on Node is installed again at the version it had, and the command exits non-zero

#### Scenario: TheCommandToTypeIsGivenWhenNothingCouldBePutBack
- **GIVEN** an exchange that failed
- **WHEN** the package on Node cannot be installed again either
- **THEN** the command says that pi-outpost may be missing and gives the exact command that installs it

#### Scenario: APackageInUseIsLeftAsItIs
- **GIVEN** npm cannot remove the package on Node, as on Windows while a server runs from it
- **WHEN** the operator asks for the native package
- **THEN** nothing is replaced, and the command says to stop the server

#### Scenario: BothPackagesBecomeTheNativeOne
- **GIVEN** both packages are installed, as 0.90.0 allowed
- **WHEN** the operator asks for the native package
- **THEN** the package on Node is removed and the native one is brought up to date

#### Scenario: TheNativePackageAloneIsOnlyUpdated
- **GIVEN** the native package is the only one installed
- **WHEN** the operator asks for the native package
- **THEN** it is updated as by a plain update

#### Scenario: CheckSaysWhatTheSwitchWouldDo
- **GIVEN** pi-outpost is running from its global package on Node
- **WHEN** the operator adds `--check`
- **THEN** both versions are named and nothing is installed or removed

#### Scenario: NoSwitchWithoutAFittingProgram
- **GIVEN** no native package for this system, none published yet, one older than what is installed, or update checking turned off
- **WHEN** the operator asks for the native package
- **THEN** the command says which, and nothing is changed

#### Scenario: APlainUpdateNeverSwitches
- **GIVEN** pi-outpost is running from its global package on Node
- **WHEN** the operator runs the update command without `--native`
- **THEN** the package on Node is the one installed
