# built-in-extensions Specification

## Purpose

Extensions compiled into the native program by whoever builds it: which ones, what they need beside the program, how they
run, and how a user tells them from the packages they install and update.

## Requirements

### Requirement: ChosenExtensionsAreCompiledIn

`pi-outpost build-exe --native` SHALL accept `--with-extension <path>`, repeated, each naming an extension file or the
folder of a package, and SHALL compile exactly those into the program. A folder's extensions SHALL be the ones pi would
load from it. What an extension needs beside it — its package's files, its dependencies, their native modules — SHALL be
placed with the program, so that the program runs on a machine where the extension was never installed.

#### Scenario: AnExtensionRunsWhereItWasNeverInstalled
- **GIVEN** a package whose extension registers a command, imports a dependency, and reads a file beside itself
- **WHEN** the program is built with it, and the package is then deleted
- **THEN** the program starts, the command exists, and it answers with what the dependency and the file hold

#### Scenario: OnlyTheNamedExtensionsAreIn
- **GIVEN** extensions installed for the agent on the building machine
- **WHEN** the program is built with one other extension named
- **THEN** it holds that one only

#### Scenario: TheOptionNeedsTheNativeBuild
- **WHEN** `--with-extension` is given without `build-exe --native`
- **THEN** the command is refused, saying where the option belongs

### Requirement: AnExtensionThatCannotBeCompiledInStopsTheBuild

The build SHALL refuse, naming the extension and why, and SHALL leave no program behind, when a named extension does not
exist, holds no extension, names its extensions by pattern, imports a package that is not installed, cannot be bundled, or
has the name of another one. It SHALL never leave one out silently.

#### Scenario: AMissingImportIsNamed
- **GIVEN** an extension that imports a package that is not installed
- **WHEN** the program is built with it
- **THEN** the build fails naming the extension and the package, and no program is left

#### Scenario: AFolderWithoutAnExtensionIsRefused
- **WHEN** the program is built with a folder that holds no extension
- **THEN** the build fails naming the folder, and no program is left

### Requirement: ABuiltInExtensionUsesTheProgramsPi

A built-in extension SHALL be given the program's own copy of pi's packages and of TypeBox, under every name pi lends
them. Neither the program nor the files beside it SHALL hold another copy for it: a session created through one would
escape the sandbox.

#### Scenario: NoSecondCopyOfPi
- **GIVEN** an extension whose own `node_modules` holds a copy of `@earendil-works/pi-coding-agent`
- **WHEN** the program is built with it and the extension imports that package
- **THEN** it receives the program's classes, and the copy is not among the files placed with the program

### Requirement: ABuiltInExtensionStartsAfresh

A built-in extension's modules SHALL be evaluated again wherever pi would read an extension from its files again: for
another project, and on a reload. State held by its modules SHALL NOT be shared between two projects.

#### Scenario: TwoProjectsDoNotShareState
- **GIVEN** a built-in extension counting in a module variable
- **WHEN** it is loaded for two projects
- **THEN** each counts from zero

#### Scenario: AReloadStartsAfresh
- **GIVEN** a built-in extension counting in a module variable, loaded for a project
- **WHEN** that project's extensions are reloaded
- **THEN** it counts from zero

### Requirement: ABuiltInExtensionCanBeTurnedOff

`"-builtin:<name>"` in the `extensions` setting SHALL turn a built-in extension off, a project's setting overriding the
agent's, and `noExtensions` SHALL turn all of them off. The code of one turned off SHALL NOT run, and its skills and prompts
SHALL NOT be offered.

#### Scenario: TurnedOffInTheSettings
- **GIVEN** `"extensions": ["-builtin:<name>"]` in the agent's settings
- **WHEN** a session starts
- **THEN** that extension's code does not run and its skills are absent, and the others run

### Requirement: AnInstalledCopyRunsInstead

When a package built into the program is also configured and installed for the agent, or named by its path in the
configuration, that copy SHALL run and the built-in one SHALL NOT.

#### Scenario: TheInstalledCopyRuns
- **GIVEN** a program with a package built in, and another version of it installed for the agent
- **WHEN** a session starts
- **THEN** only the installed version's code runs

#### Scenario: AConfiguredCopyThatIsMissingDoesNotCount
- **GIVEN** a program with a package built in, and that package configured for the agent but not installed
- **WHEN** a session starts
- **THEN** the built-in one runs

### Requirement: BuiltInExtensionsRunInEveryRuntime

A built-in extension SHALL run in the embedded runtime and in the RPC runtime alike. Its skills and prompts SHALL be
offered in both, after those the user configured, so that the user's keep precedence.

#### Scenario: TheRpcRuntimeGetsThemToo
- **GIVEN** a program with an extension built in, and `agentRuntime.mode` set to `rpc`
- **WHEN** the arguments of the RPC process are made
- **THEN** they name the extension's files placed with the program, and its skills after the user's

### Requirement: SettingsTellsBuiltInFromInstalled

Settings SHALL list the extensions built into the program under a heading of their own, each with its version and whether
it runs, is turned off, or gives way to an installed copy, whose version it SHALL name. It SHALL offer neither update nor
removal for them, and SHALL say that they change with the program. Installed packages SHALL keep their own list and
actions. A program without built-in extensions SHALL show no such heading.

#### Scenario: TheTwoKindsAreApart
- **GIVEN** a built-in extension and an installed package
- **WHEN** Settings is opened
- **THEN** each is under its own heading, and only the installed one can be updated or removed

#### Scenario: AReplacedOneSaysByWhat
- **GIVEN** a built-in extension whose package is also installed at another version
- **WHEN** Settings is opened
- **THEN** the built-in one is said not to be used, naming the installed version

#### Scenario: NothingBuiltInShowsNothing
- **GIVEN** a program without built-in extensions
- **WHEN** Settings is opened
- **THEN** no heading for them is shown
