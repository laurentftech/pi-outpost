## Purpose

A single-file pi-outpost: the server and the built web interface inside one
executable that carries its own runtime, so a machine with nothing installed can run
it. Covers how one is obtained — built from the installed package, or downloaded
from a release — and what it must contain, refuse, and say for itself.

## Requirements

### Requirement: OneCommandProducesAnExecutable

Building a standalone executable from an installed package SHALL take one command
and no hand-written files. The system SHALL generate the build configuration itself,
including every detail whose absence produces a failure the operator cannot read:
the module format the bundle requires, an encoding the runtime's own parser accepts,
and an output name the platform will execute.

On completion it SHALL print the path of the executable it produced. The executable
SHALL run on the machine that built it without further steps.

#### Scenario: BuildingFromTheInstalledPackage
- **GIVEN** the package installed and a runtime new enough to build one
- **WHEN** the operator runs the build command
- **THEN** an executable is produced, its path is printed, and running it with `--version` prints the package's version

#### Scenario: TheOutputIsNamedForItsPlatform
- **WHEN** an executable is built on a platform whose loader requires a particular file name
- **THEN** the produced file carries it, rather than requiring the operator to know

#### Scenario: NoConfigurationIsWrittenByHand
- **WHEN** an executable is built
- **THEN** the operator writes no build configuration file, and none of the generated file's content is theirs to get right

### Requirement: TheBuildRefusesRatherThanShipBroken

The build SHALL refuse, naming what is wrong and what to do, rather than produce an
artifact that fails later:

- a runtime too old to build one, where it SHALL say which version is needed and
  offer the path that works without it;
- a missing or unbuilt bundle;
- an existing file at the target path, unless overwriting was asked for.

Where the platform requires a signature for a modified binary to launch at all, the
build SHALL apply one. A signature is not optional presentation: without it the
executable is killed on start, and the operating system's message names neither the
signature nor the remedy.

#### Scenario: ARuntimeTooOldToBuild
- **GIVEN** a runtime older than the one the direct build needs
- **WHEN** the operator runs the build command
- **THEN** it either completes by the fallback path or exits non-zero naming the required version — and in neither case leaves a broken executable behind

#### Scenario: RefusingToOverwrite
- **GIVEN** a file already at the target path
- **WHEN** the operator runs the build command without asking for an overwrite
- **THEN** it exits non-zero, leaves the file untouched, and names the option that would replace it

#### Scenario: TheExecutableLaunchesOnAPlatformThatChecksSignatures
- **WHEN** an executable is built on a platform that refuses to launch a binary whose signature no longer matches it
- **THEN** the produced executable launches

### Requirement: ExecutablesAreAttachedToEveryRelease

Every published release SHALL carry an archive for each supported platform, named after it. The archive SHALL hold, in
one folder, the precompiled program built for that platform with every file it needs beside it. Unpacked on a machine
with no runtime installed, the program SHALL do what the npm package does, confinement included. The release page is a
complete answer for an operator running a downloaded program, which is what the update path points them at.

#### Scenario: DownloadAndRunWithNothingInstalled
- **GIVEN** a machine with no Node runtime and no pi-outpost installation
- **WHEN** the operator unpacks the archive for their platform from a release and runs the program in it
- **THEN** the server starts and serves the web interface, and `sandbox doctor` reports the confinement as verified where the system can confine

#### Scenario: EveryReleaseCarriesThem
- **WHEN** a release is published
- **THEN** it carries one archive per supported platform, and a release missing them is a failed release rather than a quiet omission

#### Scenario: ThePlatformIsLegibleFromTheName
- **WHEN** an operator looks at a release's files
- **THEN** each archive's name states the operating system and architecture it is for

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

### Requirement: ADoubleClickedExecutableIsAWholeApplication

Launching a standalone executable the way a person launches an application — from a
file manager, with no terminal — SHALL land them in the interface. The general rule
lives with the command surface (`StartingOpensTheInterface`); what this adds is that
the executable's own default SHALL be to open, since there is no terminal for it to
print an address to that anyone would read.

> Corpus edge: spec-cites-requirement StartingOpensTheInterface

#### Scenario: LaunchedFromAFileManager
- **WHEN** a person double-clicks the executable on a desktop machine
- **THEN** the browser opens on the interface, served by that executable, with no other step

#### Scenario: TheSameExecutableOnAServer
- **GIVEN** the same executable run over a remote shell with no desktop session
- **THEN** it starts and prints its address, and opens nothing

### Requirement: TheAgentsToolsWorkInsideTheExecutable

Inside the standalone executable, with nothing installed and no file beside it, the agent SHALL read an image and pass it to the model as an image, and SHALL run a codemode script, as it does from an installed package. A build whose bundled SDK no longer loads these the way the build expects SHALL fail rather than produce an executable without them.

#### Scenario: AnImageReadInTheExecutableReachesTheModel
- **GIVEN** the executable's bundle, run from a directory with no `node_modules` and no file beside it
- **WHEN** the agent reads a PNG with `read`
- **THEN** the result holds the image itself, not "[Image omitted …]", and the model's request carries it

#### Scenario: ACodemodeScriptRunsInTheExecutable
- **GIVEN** the executable's bundle, run from a directory with no `node_modules` and no file beside it
- **WHEN** the agent runs the codemode script `return 6 * 7`
- **THEN** the script completes and its output is `42`

### Requirement: AnExecutableRunsMxcInProcess

A standalone executable built where MXC's SDK is installed SHALL carry MXC's native parts beside it —
`koffi`, its platform package, and MXC's native library — and SHALL run MXC in process from them, as an
installed pi-outpost does. Built where the SDK is not installed, it SHALL say so, and `"mxc"` SHALL be
refused by it with the reason. On Linux, where MXC runs through its executor, the executable SHALL carry
`lxc-exec` beside it instead.

#### Scenario: AnExecutableConfinesThroughTheSdk
- **GIVEN** a standalone executable built on Windows 11 with MXC's SDK installed, and the files `build-exe` placed beside it
- **WHEN** it runs with `"mxc"` as `sandbox.bashRunner`, and the agent runs a command reading a file beside the root
- **THEN** the read is refused by MXC run in process, and no executor of MXC's was started

#### Scenario: AnExecutableWithoutTheSdkSaysSo
- **GIVEN** a standalone executable built where MXC's SDK is not installed
- **WHEN** it is built, and then run with `"mxc"` as `sandbox.bashRunner`
- **THEN** the build says MXC's native parts were not placed, and the configuration is refused naming what to install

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
