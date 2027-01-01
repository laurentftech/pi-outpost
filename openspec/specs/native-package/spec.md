# native-package Specification

## Purpose
A precompiled pi-outpost, one package per system, installed by npm like any package: what it takes to install, what it must do as
the Node version does, and what is proven about it before it is published.

## Requirements

### Requirement: TheNativeProgramInstallsFromTheRegistry

On Windows x64, the native program SHALL install from the npm registry the user's package manager is configured with,
in one command, with no install script needing approval, no compilation and no download from anywhere else.

#### Scenario: InstalledWithScriptsBlocked
- **GIVEN** a Windows x64 machine whose npm blocks every dependency install script
- **WHEN** the user installs the native package globally
- **THEN** `pi-outpost --version` prints the package's version

#### Scenario: InstalledFromAnInternalRegistry
- **GIVEN** npm configured with a registry other than the public one
- **WHEN** the user installs the native package
- **THEN** every file comes from that registry

#### Scenario: AnotherPlatformIsRefused
- **WHEN** the package is installed on a platform other than Windows x64
- **THEN** the package manager refuses it, naming the platform

### Requirement: TheNativeProgramIsAChoice

Installing or updating the `pi-outpost` package SHALL NOT download the native program. The native package SHALL give the
command `pi-outpost`, and `pi-outpost-native`, its name in 0.90.0. Installing it beside the `pi-outpost` package SHALL NOT
change which program `pi-outpost` starts.

#### Scenario: TheNodeVersionBringsNoNativeProgram
- **WHEN** a user installs `pi-outpost` on Windows
- **THEN** the native package is not installed, and `pi-outpost` runs on Node as before

#### Scenario: BothNamesStartIt
- **WHEN** the native package is installed globally, on its own or once the `pi-outpost` package is removed
- **THEN** `pi-outpost` and `pi-outpost-native` both start it

#### Scenario: TheOtherPackageKeepsTheCommand
- **GIVEN** the `pi-outpost` package installed globally
- **WHEN** the user installs the native package globally too
- **THEN** the package manager refuses, naming the file already there, and `pi-outpost` runs on Node as before

### Requirement: TheNativeProgramConfinesLikeTheNodeVersion

The native program SHALL apply the configured sandbox as the Node version does, to the agent's tools and to every
session an extension starts. Where it cannot, it SHALL refuse, saying why, rather than run unconfined.

#### Scenario: TheNativeSandboxIsVerified
- **GIVEN** the native package installed on Windows 11
- **WHEN** the user runs `pi-outpost sandbox doctor`
- **THEN** it reports the confinement as verified

#### Scenario: AWriteOutsideTheRootIsRefusedByTheNativeProgram
- **WHEN** the agent runs a command that writes, deletes or reads outside the sandbox root
- **THEN** it is refused, and the disk is unchanged

### Requirement: TheNativePackageCarriesWhatAnExecutableLacks

The native package SHALL provide the terminal, the bundled skills, and document rendering, which a lone executable
cannot all carry.

#### Scenario: TheTerminalOpensInTheNativePackage
- **GIVEN** the native package installed with every install script blocked, and the terminal enabled
- **WHEN** the user opens a terminal and types a command
- **THEN** its output is shown

#### Scenario: TheBundledSkillsReachTheAgent
- **WHEN** the native program starts with no skills directory configured
- **THEN** the agent is offered the bundled skills

#### Scenario: DocumentsAreRenderedOffTheBuildMachine
- **GIVEN** a machine without the repository the program was built from
- **WHEN** the agent renders a PDF page, a Word document and a slide
- **THEN** each picture is produced
