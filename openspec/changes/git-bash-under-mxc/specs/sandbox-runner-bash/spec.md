# Spec Delta

## ADDED Requirements

### Requirement: UnderMxcOnWindowsGitBashMayBeTheShell

Under MXC on Windows, `sandbox.bashShell` MAY name Git Bash, by its `bin\bash.exe` or its `usr\bin\bash.exe`. The agent
SHALL then have its `bash` tool, confined by the same policy as any other shell. Git Bash's own programs SHALL be found
before Windows' programs of the same name, and its installation SHALL be readable and never writable. The confinement
check at startup SHALL decide whether it runs, whatever version its runtime reports.

#### Scenario: OnWindowsGitBashRunsConfined
- **GIVEN** MXC on Windows and a Git Bash whose runtime supports the container
- **WHEN** the agent runs a command with a pipe, a subshell, a command substitution and a background job, ending in `exit 3`
- **THEN** each gives its output and the command's exit status is 3

#### Scenario: EitherGitBashPathWorks
- **GIVEN** the same Git for Windows named by `bin\bash.exe`, then by `usr\bin\bash.exe`, installed outside Program Files
- **WHEN** the agent runs `cat` and `git --version` with each
- **THEN** both commands succeed with both paths

#### Scenario: GitBashStaysConfined
- **GIVEN** Git Bash as the confined shell and `sandbox.allowedHosts` naming one host
- **WHEN** a command reads a file beside the root, writes one there, writes in Git's installation and connects to another host
- **THEN** all four are refused

#### Scenario: AShellHookRunsInACommit
- **GIVEN** Git Bash as the confined shell, a repository whose `.git` the command may write, and a `#!/bin/sh` pre-commit hook using a pipe
- **WHEN** the agent commits
- **THEN** the hook's output appears and the commit is made

#### Scenario: CancellingEndsGitBash
- **GIVEN** a `sleep 60` running in Git Bash, confined
- **WHEN** the command is cancelled
- **THEN** it ends promptly and leaves no process of that Git installation running

### Requirement: AnOlderGitBashIsRefusedWithItsRemedy

When the configured shell is a Git Bash whose runtime does not support the container and the startup check fails, no
command SHALL run, and the reason shown SHALL say that this Git Bash is too old for the sandbox, name the first Git for
Windows version that works, and name PowerShell as the alternative. Support SHALL NOT be deduced from the version
number alone, which fixed and unfixed runtimes share.

#### Scenario: AnOlderGitBashNamesTheRemedy
- **GIVEN** `sandbox.bashShell` naming a Git Bash whose runtime lacks the fix
- **WHEN** the server checks the confinement
- **THEN** the shell is refused, with the version to install and PowerShell as the alternative

#### Scenario: TheSameVersionNumberIsToldApart
- **GIVEN** two runtimes reporting `3.6.12`, one with the fix and one without
- **WHEN** each is examined
- **THEN** only the one with the fix is described as able to run in the sandbox

#### Scenario: AWorkingGitBashIsNeverRefusedByDetection
- **GIVEN** a Git Bash that passes the startup check but whose runtime is not recognised as fixed
- **WHEN** the agent runs a command
- **THEN** the command runs

### Requirement: UnderMxcOnWindowsGitBashHasAPrivateTmp

With Git Bash as the confined shell under MXC on Windows, `/tmp` SHALL exist, be writable, and be private to the command,
removed when it ends. The runtime's warning that `/tmp` is missing SHALL NOT reach the agent; any other output SHALL. The
command's exit status and the line numbers in its errors SHALL be those of the command as written.

#### Scenario: GitBashWritesInTmp
- **GIVEN** Git Bash as the confined shell
- **WHEN** a command writes `/tmp/a`, reads it back and runs `mktemp /tmp/x.XXXX`
- **THEN** all succeed, without a warning about `/tmp`

#### Scenario: TmpDoesNotOutliveItsCommand
- **GIVEN** a command that wrote `/tmp/a`
- **WHEN** a second command looks for it
- **THEN** it is absent, and nothing of it is left in the project

#### Scenario: PreparingTmpChangesNothingElse
- **GIVEN** a command whose second line names an unknown program and which ends in `exit 7`
- **WHEN** it runs
- **THEN** the error names line 2 and the exit status is 7

#### Scenario: OnlyTheRuntimesWarningIsHidden
- **GIVEN** a command that itself prints `warning: could not find /tmp, please create!` to its output
- **WHEN** it runs
- **THEN** that line reaches the agent

### Requirement: TheAgentIsToldGitBashsLimit

With Git Bash as the confined shell under MXC on Windows, the startup check SHALL try `mkdir -p` with an absolute path
inside the project. Only when that fails SHALL the guidance given to the agent with its shell say to give `mkdir -p` a
relative path. The failure SHALL NOT refuse the shell.

#### Scenario: MkdirsLimitIsToldOnlyWhereItExists
- **GIVEN** a server with Git Bash as the confined shell, on a Windows that refuses to enter a read-only folder, then on one that allows it
- **WHEN** the agent's shell tool is described
- **THEN** only the first description holds the advice
- **AND** the shell runs commands on both

### Requirement: TheMsysNoteIsTrueOfTheRuntime

When the runtime of an MSYS2 program that failed to start does not support the container, the note SHALL say so, with
the Git for Windows version that does and the native alternatives. When it does, the note SHALL NOT claim that MSYS2
programs cannot run in the sandbox.

#### Scenario: AFixedRuntimeIsNotBlamed
- **GIVEN** a program of a runtime that supports the container
- **WHEN** it fails to start with `0xC0000142`
- **THEN** the note names it without saying that MSYS2 programs cannot run in the sandbox

## MODIFIED Requirements

### Requirement: AnMsysRuntimeFailureIsExplained

A command whose output carries the MSYS2 runtime's failure to create its object directory
(`NtCreateDirectoryObject(\BaseNamedObjects\msys-…)`) SHALL end with a note saying a program git
started (its credential helper, its shell) cannot run in the sandbox with this version of Git, which version of Git for
Windows can, and how to reach the remote meanwhile.

#### Scenario: AnMsysRuntimeFailureIsExplained
- **GIVEN** a command's output with `*** fatal error - NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-…): 0xC0000022`
- **WHEN** the command ends
- **THEN** its output ends with the note, once
- **AND** the note names the Git for Windows version to install

### Requirement: UnderMxcOnWindowsMsysProgramsLeaveTheSearchPath

Under MXC on Windows, a search-path folder holding `msys-2.0.dll` SHALL be left out of a confined command's
search path, so that an MSYS2 program never shadows a native one of the same name. The one exception is the
folder of the configured shell itself, when that shell is Git Bash. A command whose program fails to start with
`0xC0000142` from such a folder SHALL end with a note naming it.

#### Scenario: OnWindowsPerlIsTheNativeOne
- **GIVEN** PowerShell as the confined shell, and a search path holding `C:\Program Files\Git\usr\bin` before `C:\Strawberry\perl\bin`
- **WHEN** a confined command runs `perl -e "print 1"`
- **THEN** Strawberry's Perl runs and prints `1`, whatever the version of Git

#### Scenario: AnotherMsysInstallationStaysOut
- **GIVEN** Git Bash as the confined shell, and a separate MSYS2 installation on the search path
- **WHEN** a confined command prints its search path
- **THEN** it holds Git Bash's own programs first, and not the other installation's

#### Scenario: AnMsysProgramNamedDirectlyIsExplained
- **GIVEN** the agent's shell confined by MXC on Windows, and a Git whose runtime does not support the container
- **WHEN** a command runs `& "C:\Program Files\Git\usr\bin\perl.exe" -e 1`
- **THEN** it fails, and the output ends with a note saying this Git's MSYS2 programs cannot start in the sandbox and which version can
