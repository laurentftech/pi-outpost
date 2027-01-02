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

#### Scenario: NodeOnThePathKeepsTheSandbox
- **GIVEN** a machine with Node on its search path
- **WHEN** the native program runs as a server
- **THEN** the agent's shell is confined, as `sandbox doctor` reports it

### Requirement: TheProgramLoadsOnlyItsOwnModules

The program runs outside the sandbox. It SHALL load its native modules from beside itself, and never from the project it is
opened on, nor from the directory it is started from.

#### Scenario: TheProjectsModulesNeverRunInTheProgram
- **GIVEN** a project whose `node_modules` holds a package named as one of the program's native modules
- **WHEN** the program is started from that project
- **THEN** none of that package's code runs in it, and the program uses its own module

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

### Requirement: AnIntelMacHasItsOwnPackage

A native package SHALL exist for macOS on Intel. It SHALL confine the agent with Seatbelt, and SHALL do what the packages of
the other systems do.

#### Scenario: InstalledOnAnIntelMac
- **GIVEN** the package for an Intel Mac
- **WHEN** the user installs it with install scripts blocked, or unpacks its archive with no Node installed
- **THEN** `pi-outpost --version` prints the version, and `sandbox doctor` reports the confinement as verified

#### Scenario: UpdatedOnAnIntelMac
- **GIVEN** the package installed globally on an Intel Mac
- **WHEN** the user runs its `update`
- **THEN** npm installs the newer version of that package, not of `pi-outpost`

### Requirement: TheIntelMacNeverHoldsARelease

A release SHALL publish the other systems without waiting for the Intel Mac's build, whether that build is late, fails, or
finds no machine.

#### Scenario: TheOthersNeverWaitForIt
- **WHEN** the Intel Mac's build is queued or has failed
- **THEN** the other packages and archives are published, and the release notes link no Intel Mac archive

#### Scenario: ItJoinsTheReleaseOnceProven
- **GIVEN** a published release
- **WHEN** the Intel Mac's build passes the same checks as the others
- **THEN** its package is published, its archive is attached with its provenance, and the release notes link it

### Requirement: EachSystemIsPublishedOnItsOwnProof

A native package for Linux x64 or macOS on Apple silicon SHALL be built on that system by the release, and SHALL be
published only when its confinement is verified there.

#### Scenario: ASystemNotYetProvenIsNotPublished
- **GIVEN** a system whose native build does not have its confinement verified
- **WHEN** a release is published
- **THEN** no native package for that system is published, and those already supported are held to their own checks

#### Scenario: InstalledOnAnotherSupportedSystem
- **GIVEN** a published native package for the machine's system
- **WHEN** the user installs it with install scripts blocked
- **THEN** `pi-outpost --version` prints the version, and `sandbox doctor` reports the confinement as verified

### Requirement: ANativePackageIsProvenBeforeItIsPublished

A release SHALL publish the native package at the version of `pi-outpost`, from a build made on Windows for that
release. A build whose confinement is not verified, or whose version differs, SHALL stop the release before anything is
published.

#### Scenario: AnUnconfinedBuildStopsTheRelease
- **GIVEN** a native build for which `sandbox doctor` does not report the confinement as verified
- **WHEN** the release runs
- **THEN** it fails, and no package is published

#### Scenario: TheVersionsMatch
- **WHEN** a release is published
- **THEN** the native package and `pi-outpost` carry the same version
