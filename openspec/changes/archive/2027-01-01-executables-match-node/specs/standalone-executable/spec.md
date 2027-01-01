# Spec Delta

## ADDED Requirements

### Requirement: OneCommandCompilesTheNativeProgram

On every system a native program is published for, `build-exe --native` SHALL compile it from the installed package,
place beside it the files it needs, run it, and print its path. It SHALL use a compiler already present on the machine, and SHALL NOT
download one.

#### Scenario: CompilingFromTheInstalledPackage
- **GIVEN** `pi-outpost` installed from npm and the supported compiler present
- **WHEN** the user runs `pi-outpost build-exe --native`
- **THEN** a program is produced, its path is printed, and it reports the package's version

#### Scenario: TheCompilerIsMissing
- **GIVEN** no compiler on the machine
- **WHEN** the user runs `pi-outpost build-exe --native`
- **THEN** it exits non-zero, gives the npm command that installs the supported version, and downloads nothing

#### Scenario: TheCompilerIsAnotherVersion
- **GIVEN** a compiler of another version than the supported one
- **WHEN** the user runs `pi-outpost build-exe --native`
- **THEN** it exits non-zero naming both versions, and leaves no file behind

#### Scenario: EverySystemWithAPublishedProgramCompilesIt
- **GIVEN** a system a native program is published for, and the supported compiler present
- **WHEN** the user runs `pi-outpost build-exe --native`
- **THEN** a program that runs is produced under the name that system expects

#### Scenario: NativeIsRefusedElsewhere
- **WHEN** `build-exe --native` runs on a system no native program is published for
- **THEN** it exits non-zero saying so, and names `build-exe` without the option

### Requirement: ABuiltExecutableDoesWhatThePackageDoes

The installed npm package running on Node is the functional reference. An executable made by `build-exe`, native or not,
SHALL offer the same features: bundled skills, integrated terminal, pictures of PDF, Word and slide pages, Mermaid
diagrams, local dictation and benchmark tasks.

#### Scenario: DiagramsAreDrawnInAnExecutable
- **GIVEN** an executable outside any checkout, with the files placed beside it
- **WHEN** the agent writes a Word document holding a Mermaid diagram and an SVG, in the embedded or the RPC runtime
- **THEN** both are in the document as pictures

#### Scenario: AnExecutableDictatesOnThisMachine
- **GIVEN** an executable with the files placed beside it, the speech engine installed, and no Node on the search path
- **WHEN** a recording is sent
- **THEN** it is answered with its text

### Requirement: BuildExePlacesWhatABundleCannotHold

`build-exe` SHALL place beside the executable what those features need and a
bundle cannot hold, in a folder of their own, and the executable SHALL find it there, including from the RPC runtime's process. What is not
installed on the building machine SHALL be named with what the executable will lack.

#### Scenario: ABuiltExecutableHasWhatThePackageHas
- **GIVEN** a complete installation
- **WHEN** an executable is built in another folder
- **THEN** the files' folder beside it holds the files and packages these features need, each with its dependencies, for this machine's system only
- **AND** folders of the same names already there are untouched

#### Scenario: WhatIsNotInstalledIsSaid
- **GIVEN** an installation lacking some of them
- **WHEN** an executable is built
- **THEN** the build succeeds, places the rest, and names each absence with its consequence

### Requirement: AnExtensionGetsTheProgramsOwnSdk

Inside an executable, an extension that imports the agent SDK SHALL receive the copy the program itself uses, whatever
its file type and even when another copy is installed beside it. Otherwise the sessions it creates would escape the
sandbox.

#### Scenario: AnExtensionBesideAnotherSdkStaysConfined
- **GIVEN** an executable, and an `.mjs` extension with its own copy of the SDK in a neighbouring `node_modules`
- **WHEN** a session that extension creates reads a file outside the sandbox root
- **THEN** the read is refused, and no unapproved project extension is loaded

### Requirement: AnExtensionsHelpersRunUnderNode

Inside an executable, a program an extension starts with the runtime's own path SHALL run under the Node found on the
search path, confined as it is with the installed package. Without a Node there, it SHALL NOT start.

#### Scenario: AnExtensionsSubAgentStartsFromAnExecutable
- **GIVEN** an executable, and Node on the search path
- **WHEN** an extension starts a sub-agent in a process of its own
- **THEN** the sub-agent runs, and what it reads or writes outside the sandbox is refused

#### Scenario: NoNodeForAnExtensionsHelper
- **GIVEN** an executable, and no Node on the search path
- **WHEN** an extension starts a helper with the runtime's own path
- **THEN** the helper does not run, and the server goes on

### Requirement: TheRpcRuntimeStartsFromAnExecutable

An executable configured for the RPC runtime SHALL start it with pi-outpost's own tools, with no file of pi-outpost's
installed on the machine.

#### Scenario: AnExecutableStartsTheRpcRuntime
- **GIVEN** an executable alone in a directory, configured for the RPC runtime with an installed pi
- **WHEN** it starts
- **THEN** the session opens and pi-outpost's tools are offered to the model

### Requirement: ExtensionCardsRenderInAnExecutable

An executable SHALL draw the cards extensions render for their tools as the installed package does.

#### Scenario: ACodemodeCardListsItsCallsInAnExecutable
- **WHEN** a codemode script calls two tools in an executable
- **THEN** its card lists both calls, during the run and after a reload

## MODIFIED Requirements

### Requirement: AnExecutableSaysWhatItCarries

A standalone executable SHALL contain the server and the built web interface, and
SHALL serve the interface from inside itself with nothing beside it on disk.

What it does not carry SHALL be stated rather than discovered: some features need files beside it, which
`build-exe` places there and an executable downloaded alone does not have. The documentation SHALL name each file
and what is missing without it. This degrades rather than breaks: the server starts and the other features work.

#### Scenario: TheInterfaceIsInside
- **GIVEN** an executable alone in an empty directory
- **WHEN** it is run
- **THEN** it serves the web interface without any other file being present

#### Scenario: SkillsAreAbsentAndSaidToBe
- **WHEN** an executable runs with no skills folder beside it and none configured
- **THEN** it starts and works, and the documentation states what is missing and how to supply it
