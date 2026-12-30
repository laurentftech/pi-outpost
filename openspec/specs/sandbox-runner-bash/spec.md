# sandbox-runner-bash Specification

## Purpose
Confines the agent's own shell without handing it to an extension: every command pi-outpost's `bash`
runs goes through a sandbox runner named in the configuration, with the policy of a confined terminal,
so a deployment — on Windows 11 with MXC, on Linux with landstrip — can let the agent run commands that
stay inside its project and never see the server's keys.

## Requirements

### Requirement: TheSandboxMayNameARunnerForBash

The configuration's `sandbox` MAY declare `bashRunner`, the path of a sandbox runner (resolved against
the configuration file), and `bashShell`, the shell its commands run in. `bashRunner` SHALL apply only
while `allowBash` is on. Declaring both `bashRunner` and `bashFrom` SHALL be refused when the
configuration loads. The values `"auto"` and `"none"` SHALL NOT be resolved as paths: `"auto"` asks
the server to choose a runner (see `sandbox-defaults`), and `"none"` runs the shell unconfined.

#### Scenario: BashRunnerAndBashFromAreExclusive
- **WHEN** the configuration declares `sandbox.bashRunner` and `sandbox.bashFrom` together
- **THEN** it is refused, naming both settings

#### Scenario: TheRunnerPathIsResolved
- **WHEN** the configuration declares a relative `sandbox.bashRunner` and `sandbox.bashShell`
- **THEN** both load as absolute paths, resolved against the configuration file's directory

#### Scenario: AutoAndNoneAreNotPaths
- **WHEN** the configuration declares `sandbox.bashRunner` as `"auto"`, then as `"none"`
- **THEN** each loads as that keyword, not as a path under the configuration file's directory

### Requirement: EveryBashCommandRunsInsideTheRunner

While `allowBash` is on and `bashRunner` is set, every command the agent runs with `bash` SHALL run
inside the runner, in `bashShell`, with the policy of a confined terminal in the same workspace: reading
limited to the sandbox root (and what the runner needs to run the shell), writing limited to the writable
zone and a private temporary directory, the agent directory and the configuration unreadable. The
command's output, exit status, timeout and cancellation SHALL behave as for an unconfined `bash`.

#### Scenario: ACommandCannotReadOutsideTheRoot
- **GIVEN** `bash` confined by a runner, in a workspace whose sandbox root is `app`
- **WHEN** the agent runs a command reading a sibling project's file, then the agent directory's `auth.json`
- **THEN** both reads are refused, and neither file's content reaches the agent

#### Scenario: ACommandWritesOnlyInTheWritableZone
- **GIVEN** `bash` confined by a runner, with sandbox root `app` and writable zone `app/out`
- **WHEN** the agent writes a file in `app/out`, then in `app`
- **THEN** the first file exists and the second write is refused

#### Scenario: OutputAndExitStatusComeBack
- **GIVEN** `bash` confined by a runner
- **WHEN** the agent runs a command that prints to standard output and to standard error, then exits with status 3
- **THEN** the agent receives both outputs and the command is reported as failed with status 3

#### Scenario: CancellingACommandEndsIt
- **GIVEN** `bash` confined by a runner, running a command that sleeps for a minute
- **WHEN** the call is aborted or its timeout expires
- **THEN** the call ends promptly and the confined command no longer runs

### Requirement: AConfinedCommandGetsAMinimalEnvironment

A command run by a confined `bash` SHALL receive the environment of a confined terminal — search path,
locale, terminal type, shell, a home inside the sandbox root, a private temporary directory and npm cache,
the user's git configuration (read-only, nothing beside it), and on Windows the system's locations — and SHALL NOT receive the server's other variables, provider keys
included.

#### Scenario: KeysDoNotReachTheAgentsCommands
- **GIVEN** the server started with `OPENAI_API_KEY` in its environment and `bash` confined by a runner
- **WHEN** the agent lists its command's environment
- **THEN** `OPENAI_API_KEY` is absent

#### Scenario: TheAgentsCommitsCarryTheUsersIdentity
- **GIVEN** a user whose git configuration names them and does not require signing, and `bash` confined by a runner
- **WHEN** the agent commits, then appends to that configuration, then asks npm for its cache
- **THEN** the commit's author is the user, the append is refused and the file unchanged, and npm's cache is in the command's private temporary directory

### Requirement: AnUnusableRunnerRefusesEveryCommand

When `bashRunner` is set but the runner is missing, fails its self-check, or (on Windows) no `bashShell`
is named, every `bash` call SHALL be refused with the reason, and no command SHALL run, confined or not.
The session SHALL start and its other tools SHALL keep working.

#### Scenario: AMissingRunnerRefusesTheCommand
- **GIVEN** `sandbox.bashRunner` pointing at a path that does not exist
- **WHEN** the agent calls `bash`
- **THEN** the call fails with a reason naming that path, and the command did not run

#### Scenario: AFailedSelfCheckRefusesTheCommand
- **GIVEN** `sandbox.bashRunner` pointing at a runner whose self-check fails
- **WHEN** the agent calls `bash`
- **THEN** the call fails with the runner's reason, and the command did not run

### Requirement: SettingsPreserveTheRunner

Applying sandbox settings from the browser SHALL keep `bashRunner` and `bashShell`, which Settings do not
edit.

#### Scenario: ApplyingSettingsKeepsTheRunner
- **GIVEN** `sandbox.bashRunner` and `sandbox.bashShell` in the configuration
- **WHEN** the browser applies a sandbox change (turning `allowWrite` off)
- **THEN** the running configuration still names the same runner and shell, and `bash` is still confined

### Requirement: PowerShellMayBeTheConfinedShell

When `bashRunner` is set and `bashShell` names PowerShell (`powershell.exe`, `pwsh.exe` or `pwsh`), the
agent SHALL be given pi's `powershell` tool instead of `bash`, and every command it runs SHALL run
inside the runner, in that shell, with the policy, environment and refusals of a confined `bash`.

#### Scenario: ThePowerShellToolReplacesBash
- **GIVEN** `allowBash`, a `bashRunner`, and `bashShell` naming `powershell.exe`
- **WHEN** the session's tools are built
- **THEN** the agent has a `powershell` tool and no `bash` tool, and no unconfined shell is registered

#### Scenario: APowerShellCommandRunsInsideTheRunner
- **GIVEN** the `powershell` tool confined by a runner
- **WHEN** the agent runs a command
- **THEN** the runner starts PowerShell with `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File` on a script holding the command, written UTF-8 with a byte-order mark, under the policy a confined `bash` gets

### Requirement: AConfinedPowerShellCommandRunsAsAScript

A confined PowerShell command SHALL run from a script file written UTF-8 with a byte-order mark, in a
PowerShell started without profile, non-interactive, with the execution policy given for the process,
progress display off and output in UTF-8, as plain text. Its exit status SHALL be the one set with `exit`; otherwise,
when its last statement failed, the native program's exit code or 1; otherwise 0. Setting that status SHALL
NOT cut the command's output short: a command that does not exit itself gives back everything it printed.

#### Scenario: PowerShellExitStatusComesBack
- **GIVEN** the `powershell` tool confined by a runner
- **WHEN** the agent runs a command ending in `exit 3`, one whose last native program fails with 5, one whose last cmdlet fails, and one that succeeds
- **THEN** the statuses reported are 3, 5, 1 and 0, and both outputs come back

#### Scenario: PowerShellOutputIsUtf8AndProgressIsOff
- **GIVEN** the `powershell` tool confined by a runner
- **WHEN** the agent runs a command printing non-ASCII text and reading `$ProgressPreference`
- **THEN** the text comes back intact and the preference is `SilentlyContinue`

#### Scenario: PowerShellOutputCarriesNoEscapeCodes
- **GIVEN** the `powershell` tool confined by a runner, PowerShell 7 or Windows PowerShell 5.1
- **WHEN** the agent runs a command printing a table and failing a cmdlet
- **THEN** the table and the error come back as plain text, with no terminal escape sequence

#### Scenario: AFormattedObjectDoesNotCutTheOutputShort
- **GIVEN** the `powershell` tool confined by a runner, PowerShell 7 or Windows PowerShell 5.1
- **WHEN** the agent runs a command printing a line, then an object PowerShell formats as a table (`Get-Location`), then another line, and one doing the same and ending on a failed cmdlet
- **THEN** both lines and the table come back, in order, and the statuses are 0 and 1

### Requirement: MxcComesWithPiOutpost

MXC's SDK (`@microsoft/mxc-sdk`) SHALL be an optional dependency of pi-outpost, and the value `"mxc"` in
`sandbox.bashRunner` or `terminal.sandbox` SHALL name MXC. On Windows and macOS it SHALL run in process
through the SDK, as Microsoft recommends: no executor of MXC's (`wxc-exec.exe`, `mxc-exec-mac`) SHALL run
for the agent's shell, its diagnosis or the self-check; the one exception is the confined terminal on
Windows (`OnWindows11MxcMayConfineTheTerminal`). On Linux it SHALL run MXC's executor (`lxc-exec`),
started with the command's own environment (`OnLinuxMxcMayConfineBash`). A path whose file
is one of those executors SHALL be read as `"mxc"`, and the startup line SHALL say so. When MXC's parts
for this machine are not installed the configuration SHALL be refused at load, naming what to install.

#### Scenario: MxcNamesTheBundledExecutor
- **GIVEN** pi-outpost installed with its optional dependencies
- **WHEN** the configuration names `"mxc"` as `sandbox.bashRunner` and as `terminal.sandbox`
- **THEN** both run MXC in process through the SDK, no executor process is started, and a path such as `./mxc` stays a path

#### Scenario: AStandaloneExecutableFindsTheExecutorBesideIt
- **GIVEN** a standalone executable, with no `node_modules`
- **WHEN** `build-exe` produces it where MXC's SDK is installed, and `"mxc"` is resolved by it
- **THEN** MXC's parts are placed beside the executable (existing ones kept unless `--force`) — its native parts on Windows and macOS, where `"mxc"` runs MXC in process from them, and `lxc-exec` on Linux

#### Scenario: AnExecutorPathIsReadAsMxc
- **GIVEN** a configuration written before, naming `C:\mxc\wxc-exec.exe` as `sandbox.bashRunner`
- **WHEN** the server starts
- **THEN** it runs MXC through the SDK, and its startup line says the executor's path was read as `"mxc"`

### Requirement: BashMayRunInAWslcContainer

With MXC as `bashRunner`, `sandbox.bashImage` SHALL run every command of the agent's `bash` in a Linux
container of that image through MXC's WSLC backend: a container per command, under a name of its own,
with only the root (read-only, or writable with `allowWrite`) and the command's temporary folder mounted,
the container's own environment, and one image store shared by every command. Commands SHALL run one at
a time. A writable zone narrower than the root SHALL refuse the command rather than run it with more or
less than configured.

#### Scenario: ABashImageNeedsMxcAndNoShell
- **GIVEN** a configuration with `sandbox.bashImage`
- **WHEN** it is loaded with MXC as `bashRunner`, with no runner, with landstrip, or beside a `bashShell`
- **THEN** only the first is accepted, and the others are refused naming `sandbox.bashImage`

#### Scenario: AWslcCommandRunsInTheImage
- **GIVEN** `bash` confined by MXC with a `bashImage` and `allowWrite`
- **WHEN** the agent runs a command
- **THEN** MXC is asked for a `wslc` container of that image running `/bin/bash` on the script at its `/mnt/<drive>/` path, with the root and the temporary folder mounted writable, a container name of its own, a shared image store, and none of the server's environment

#### Scenario: AWritableZoneInsideTheRootIsRefusedUnderWslc
- **GIVEN** `bash` confined by MXC with a `bashImage`, and a `writableRoot` inside the root
- **WHEN** the agent runs a command
- **THEN** the command is refused with a reason naming `writableRoot`, and nothing is run

#### Scenario: WslcRunsOneAtATime
- **GIVEN** `bash` confined by MXC with a `bashImage`
- **WHEN** a turn runs several commands in parallel, one of which fails
- **THEN** they run one after another, never overlapping, and the failure does not prevent the next

### Requirement: OnLinuxMxcMayConfineBash

On Linux, `"mxc"` SHALL run MXC's Bubblewrap backend through MXC's executor (`lxc-exec`), not in process,
and a path whose file is `lxc-exec` SHALL name MXC too. The executor SHALL be started with the command's
minimal environment and nothing of the server's: Bubblewrap's own process is visible inside the sandbox
and holds the environment it was started with, which run in process is the server's, keys included. Its
commands SHALL run with the same limits as a confined command elsewhere: the root writable or read-only,
the agent directory and the configuration denied, the minimal environment for the command, and none of
the server's processes or of its environment visible.

#### Scenario: MxcNamesTheLinuxExecutor
- **GIVEN** a Linux host with `@microsoft/mxc-sdk` installed
- **WHEN** the configuration names `"mxc"` as `sandbox.bashRunner`, or a path ending in `lxc-exec`
- **THEN** it is treated as MXC, and commands run in its Bubblewrap backend through `lxc-exec`, the SDK not loaded

#### Scenario: OnLinuxACommandCannotReadOutsideTheRoot
- **GIVEN** `bash` confined by MXC on Linux in a container that allows it, a file beside the root and an agent directory with a key
- **WHEN** a command reads both, writes in the root and beside it, lists the processes it sees, and runs git
- **THEN** both reads fail, only the write in the root lands, no server process is visible, no process it sees holds the server's key in its environment, and git answers

### Requirement: OnLinuxAnMxcHostThatCannotConfineIsRefused

The Linux self-check SHALL run one confined command with the network shape the configuration needs, and
a host that cannot run it SHALL make every command refuse with MXC's own reason.

#### Scenario: AContainerWithoutNamespacesRefusesWithTheReason
- **GIVEN** MXC as `bashRunner` in a Docker container with the default seccomp and AppArmor profiles
- **WHEN** a command is run
- **THEN** it is refused, and the reason names the user namespaces the host refused

### Requirement: OnLinuxTheNetworkFollowsAllowedHosts

Under MXC on Linux, the agent's shell SHALL keep an open network without `sandbox.allowedHosts`, and with
it SHALL reach only the listed hosts through the server's proxy, with outbound and inbound traffic denied.

#### Scenario: OnLinuxAnAllowedHostIsReachedAndOthersAreRefused
- **GIVEN** `sandbox.allowedHosts` naming `registry.npmjs.org`, and `bash` confined by MXC's real Linux executor
- **WHEN** a command fetches that host, an unlisted host, and that host again ignoring the proxy, and reaches another service on the container's loopback
- **THEN** only the first succeeds, through the proxy, and the output ends with the note naming the unlisted host

#### Scenario: OnLinuxWithoutAnAllowlistTheNetworkIsOpen
- **GIVEN** `bash` confined by MXC on Linux and no `sandbox.allowedHosts`
- **WHEN** its request is built
- **THEN** outbound traffic is allowed and no proxy is set

### Requirement: OnMacOsMxcMayConfineBash

On macOS on Apple silicon, `"mxc"` SHALL run MXC's Seatbelt backend in process through the SDK, and a
path whose file is `mxc-exec-mac` SHALL name MXC too. Its commands SHALL run with the limits of a confined
command elsewhere, and SHALL signal no process outside the command.

#### Scenario: MxcNamesTheMacOsExecutor
- **GIVEN** a Mac on Apple silicon with `@microsoft/mxc-sdk` installed
- **WHEN** the configuration names `"mxc"` as `sandbox.bashRunner`, or a path ending in `mxc-exec-mac`
- **THEN** it is treated as MXC, and commands run under Seatbelt through the SDK

#### Scenario: OnAnIntelMacMxcIsRefused
- **GIVEN** a Mac on an Intel processor
- **WHEN** the configuration names `"mxc"` as `sandbox.bashRunner`
- **THEN** loading the configuration fails, saying MXC does not run on this architecture

#### Scenario: OnMacOsACommandCannotReachOutsideTheRoot
- **GIVEN** `bash` confined by MXC on macOS, a file beside the root, an agent directory with a key, and a process of the server's user
- **WHEN** a command reads both files, writes in the root and beside it, and signals that process
- **THEN** both reads fail, only the write in the root lands, the signal is refused and the process lives, and no key is in the command's environment

#### Scenario: OnMacOsGitAnswersQuietly
- **GIVEN** `bash` confined by MXC on macOS in a git repository that is its writable root
- **WHEN** a command runs `git status`
- **THEN** git answers, prints no warning about temporary or cache directories, and leaves no new file in the root

#### Scenario: OnMacOsWithoutAnAllowlistTheNetworkIsOpen
- **GIVEN** `bash` confined by MXC on macOS and no `sandbox.allowedHosts`
- **WHEN** a command fetches a public host
- **THEN** it is reached

### Requirement: OnMacOsTheNetworkFollowsAllowedHosts

Under MXC on macOS, the agent's shell SHALL keep an open network without `sandbox.allowedHosts`, and with
it SHALL reach only the listed hosts through the server's proxy, with outbound and inbound traffic denied.

#### Scenario: OnMacOsAnAllowedHostIsReachedAndOthersAreRefused
- **GIVEN** `sandbox.allowedHosts` naming `registry.npmjs.org`, and `bash` confined by MXC's real macOS executor
- **WHEN** a command fetches that host, an unlisted host, and that host again ignoring the proxy, and reaches another service on the loopback
- **THEN** only the first succeeds, through the proxy, and the output ends with the note naming the unlisted host

### Requirement: AConfinedShellMayReachOnlyNamedHosts

`sandbox.allowedHosts` MAY list host names, exact or as a `*.` suffix. When it is set and MXC's process
container confines the agent's shell, every command SHALL run with outbound traffic denied and the
server's proxy as its only way out, and the proxy SHALL relay a connection to a listed host.

#### Scenario: AnAllowedHostIsReached
- **GIVEN** `sandbox.allowedHosts` naming `registry.npmjs.org`, and the agent's shell confined by MXC
- **WHEN** a command fetches `https://registry.npmjs.org/` with curl, and runs `git ls-remote` against an allowed git host
- **THEN** both succeed, through the server's proxy

#### Scenario: PowerShellFetchesThroughTheProxy
- **GIVEN** the same configuration with a PowerShell `bashShell`
- **WHEN** a command calls `Invoke-WebRequest` on an allowed host without naming a proxy
- **THEN** it succeeds

#### Scenario: NoAllowlistKeepsTheNetwork
- **GIVEN** the agent's shell confined by MXC and no `sandbox.allowedHosts`
- **WHEN** its request is built
- **THEN** outbound traffic is allowed and no proxy is set, as before

### Requirement: AnUnnamedHostIsRefusedAndNothingBypassesTheProxy

Under `sandbox.allowedHosts`, a host the list does not name SHALL be refused, unless the user, asked while
the connection waits, allows it (see `sandbox-approved-grants`). Refused without anyone to ask, the
proxy's response SHALL name that host and `sandbox.allowedHosts`, the command's output SHALL end with a note
naming every host refused while it ran, and the server SHALL log the refusal. A direct connection, and any
other service on the host's loopback, SHALL be unreachable from a command.

#### Scenario: AnotherHostIsRefusedWithTheReason
- **GIVEN** `sandbox.allowedHosts`, the agent's shell confined by MXC, and no one to ask about a host
- **WHEN** a command fetches a host the list does not name
- **THEN** it fails, the command's output ends with a note naming that host and `sandbox.allowedHosts` — curl, git and Windows PowerShell print only the status code — the proxy's own answer names them too, and the server logs the refusal

#### Scenario: NoOneToAskKeepsTheListAlone
- **GIVEN** `sandbox.allowedHosts`, the agent's shell confined by MXC, and `sandbox.grants: "never"`
- **WHEN** a command fetches a host the list does not name
- **THEN** it is refused at once, nobody is asked, and the note ending its output asks for the host to be added to `sandbox.allowedHosts`

#### Scenario: TheProxyCannotBeBypassed
- **GIVEN** the same configuration
- **WHEN** a command connects to an address directly, ignoring the proxy, or reaches another service listening on the host's loopback
- **THEN** the connection is refused

### Requirement: AnAllowlistNeedsMxcWithoutAnImage

`sandbox.allowedHosts` SHALL be refused at load, with a reason naming the key and what it needs, unless
the `bashRunner` is MXC without a `bashImage`, Seatbelt, or landstrip on Linux: no other backend
enforces it here.

#### Scenario: AnAllowlistNeedsMxcWithoutAnImage
- **GIVEN** `sandbox.allowedHosts` with no runner, with landstrip as `bashRunner` on Windows, or with `bashImage`
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming the key and what it needs

#### Scenario: AnAllowlistIsKeptUnderLandstripOnLinux
- **GIVEN** `sandbox.allowedHosts` naming `Registry.npmjs.org`, and landstrip as `bashRunner` on Linux
- **WHEN** the configuration is loaded
- **THEN** it is kept, lower-cased, and the configuration loads

### Requirement: AConfinedShellRunsATurnsCommandsInOrder

When a `bashRunner` confines the agent's shell (`bash` or `powershell`), the commands the model asks
for in one message SHALL run one after another, in the order it wrote them, each starting only once
the previous one has ended.

#### Scenario: ATurnsCommandsRunInOrder
- **GIVEN** `bash` confined by a runner
- **WHEN** one message asks for two commands, the first writing a file after a delay and the second reading it
- **THEN** the second starts after the first has ended, and reads the file the first wrote

### Requirement: OnMacOsSeatbeltMayConfineBash

On macOS, on Apple silicon or Intel, `"seatbelt"` as `sandbox.bashRunner` SHALL name the system's
`/usr/bin/sandbox-exec`, and a path whose file is `sandbox-exec` SHALL name it too. Its commands SHALL
run under a Seatbelt profile pi-outpost writes from the configuration, with the limits of a confined
command elsewhere, and SHALL signal no process outside the command. Elsewhere than macOS the value
SHALL be refused.

#### Scenario: SeatbeltNamesTheSystemRunner
- **GIVEN** a Mac, Intel or Apple silicon
- **WHEN** the configuration names `"seatbelt"` as `sandbox.bashRunner`
- **THEN** it resolves to `/usr/bin/sandbox-exec`, and on Linux or Windows loading the configuration fails naming macOS

#### Scenario: UnderSeatbeltACommandCannotReachOutsideTheRoot
- **GIVEN** `bash` confined by the Seatbelt runner, a file beside the root, an agent directory with a key, and a process of the server's user
- **WHEN** a command reads both files, writes in the root and beside it, and signals that process
- **THEN** both reads fail, only the write in the root lands, the signal is refused and the process lives, and no key is in the command's environment

#### Scenario: UnderSeatbeltGitAnswersQuietly
- **GIVEN** `bash` confined by the Seatbelt runner in a git repository that is its writable root
- **WHEN** a command runs `git status`
- **THEN** git answers, prints no warning about temporary or cache directories, and leaves no new file in the root

### Requirement: UnderSeatbeltTheNetworkFollowsAllowedHosts

Under the Seatbelt runner, the agent's shell SHALL keep an open network, with the host's loopback
closed, without `sandbox.allowedHosts`; with it, it SHALL reach only the listed hosts through the
server's proxy.

#### Scenario: UnderSeatbeltWithoutAnAllowlistTheNetworkIsOpen
- **GIVEN** `bash` confined by the Seatbelt runner and no `sandbox.allowedHosts`
- **WHEN** a command fetches a public host and another service on the loopback
- **THEN** the public host is reached and the loopback service is not

#### Scenario: UnderSeatbeltAnAllowedHostIsReachedAndOthersAreRefused
- **GIVEN** `sandbox.allowedHosts` naming `registry.npmjs.org`, and `bash` confined by the Seatbelt runner
- **WHEN** a command fetches that host, an unlisted host, and that host again ignoring the proxy, and reaches another service on the loopback
- **THEN** only the first succeeds, through the proxy, and the output ends with the note naming the unlisted host

### Requirement: ConfinementIsVerifiedBeforeItIsShown

When `sandbox.bashRunner` is set and its self-check passes, the server SHALL run a canary through that
runner, with the agent shell's policy, attempting what confinement must refuse (see design). It SHALL run
again when the sandbox settings change; its verdict SHALL be sent to clients. An unconfined shell (`"none"`,
or `allowBash` without a runner in an explicit section) SHALL be shown with an open lock. An RPC child's
shell SHALL NOT be judged.

#### Scenario: AVerifiedRunnerEarnsTheLock
- **GIVEN** a configured runner that refuses every attempt of the canary
- **WHEN** the interface shows the agent's shell
- **THEN** a closed lock is shown, and its description names the runner, when it was checked, and each refusal

#### Scenario: ALeakOpensTheLockAndSaysWhat
- **GIVEN** a configured runner whose policy lets the canary read the agent directory
- **WHEN** the canary runs
- **THEN** the lock is shown open and marked as a failure, naming the agent directory as readable, and the configuration is left as it was

#### Scenario: NoRunnerNoLock
- **GIVEN** a runner but `allowBash` off, or bash handed to an extension (`bashFrom`)
- **WHEN** the interface shows the agent's shell
- **THEN** no lock is shown

#### Scenario: AnUnconfinedShellIsMarked
- **GIVEN** `allowBash` on and `bashRunner: "none"`, or `allowBash` on with no `bashRunner` in an explicit `sandbox` section
- **WHEN** the interface shows the agent's shell
- **THEN** an open lock is shown, and its description says that the shell is not confined

#### Scenario: AnRpcChildsShellIsNotJudged
- **GIVEN** the `rpc` agent runtime
- **WHEN** the interface shows the agent's shell
- **THEN** no lock is shown

### Requirement: DoctorRunsTheCanary

`pi-outpost doctor` SHALL run the canary for each runner the configuration names and report, per
attempt, whether it was refused; any attempt that succeeded SHALL be a failed check.

#### Scenario: DoctorReportsWhatGotThrough
- **GIVEN** a configuration whose runner lets a write beside the root succeed
- **WHEN** `pi-outpost doctor` runs
- **THEN** its report holds a failed check naming the write beside the root, and its exit status is non-zero

### Requirement: AReadableServerEnvironmentIsJudgedByWhatItHolds

When the only attempt that got through is reading the server's process environment (as under
landstrip before 0.20 on Linux; 0.20 hides the server's process), the verdict SHALL depend on what
that environment holds: with no secret-looking variable, the lock SHALL be shown closed and say the
environment is readable but holds no secret; with some, it SHALL be shown partly confined, naming
those variables and never their values.

#### Scenario: AReadableEnvironmentWithoutSecretsKeepsTheLock
- **GIVEN** a runner under which a command can read the server's process environment, and a server environment with no key, token, secret or password
- **WHEN** the canary runs
- **THEN** the lock is closed, and its description says the server's environment is readable and holds no secret

#### Scenario: SecretsInAReadableEnvironmentAreNamed
- **GIVEN** the same runner, and a server started with `OPENAI_API_KEY` in its environment
- **WHEN** the canary runs
- **THEN** the lock is shown partly confined, naming `OPENAI_API_KEY` and not its value, and `doctor` reports it as a warning

### Requirement: UnderMxcOnWindowsTheSearchPathIsReadable

Under MXC on Windows, a confined command SHALL be able to read every absolute folder its `PATH` names,
so that a program found on `PATH` runs, even inside the user's denied profile. A folder that is or holds
the home directory, holds the agent directory or the configuration file, or is a drive's root SHALL NOT
be made readable by this, and the agent directory and the configuration file SHALL stay denied.

Where such a folder holds launchers for a program elsewhere, the installation they start SHALL be readable
too, read only, followed one step and only to a program that is there: Git for Windows' installation from
its `cmd`, `bin`, `mingw64\bin` or `usr\bin`; the folder of the program a scoop `.shim` names; the target
of a link in the folder, or of the folder itself. The interpreter the project's `.venv\pyvenv.cfg` names in
`home` SHALL be readable when that folder holds `python.exe` and `Lib`, and no other folder it names. Each
folder taken SHALL pass the same guard as the search path's own, and SHALL NOT be inside the agent
directory or the configuration. Only folders inside the home directory SHALL be listed for launchers.

#### Scenario: AToolInstalledForTheUserRuns
- **GIVEN** the agent's shell confined by MXC on Windows, and Python installed for the user under `AppData\Local\Programs`, its folder on `PATH`
- **WHEN** a command runs `python --version` and a line of Python
- **THEN** both run, while the agent directory's keys file is still refused and the profile's other folders stay out of reach

#### Scenario: AGitInstalledForTheUserRuns
- **GIVEN** Git for Windows installed for the user, its `cmd`, `bin`, `mingw64\bin` or `usr\bin` folder on `PATH`
- **WHEN** the agent's shell builds MXC's request on Windows
- **THEN** Git's installation is readable, read only, and a `cmd` folder that is not Git's opens nothing

#### Scenario: APythonAVirtualEnvironmentStandsOnRuns
- **GIVEN** a project whose `.venv\pyvenv.cfg` names in `home` a Python uv installed under the user's profile
- **WHEN** the agent's shell builds MXC's request on Windows
- **THEN** that interpreter's folder is readable, read only

#### Scenario: AForgedVirtualEnvironmentOpensNothing
- **GIVEN** a `.venv\pyvenv.cfg` whose `home` names a folder that is not a Python installation, or the home directory, a folder above it, a drive's root, or the agent directory
- **WHEN** the agent's shell builds MXC's request on Windows
- **THEN** no folder is made readable by it

#### Scenario: ALauncherIsFollowedToItsProgram
- **GIVEN** scoop's `shims`, WinGet's `Links` and nvm-windows' linked folder on `PATH`
- **WHEN** the agent's shell builds MXC's request on Windows
- **THEN** the folder of each program a shim or a link leads to is readable, a shim naming nothing that exists opens nothing, a launcher leading to the home directory, the agent directory or a drive's root opens nothing, and no system folder is listed

### Requirement: ABareShellIsFoundOnThePath

A `sandbox.bashShell` given as a bare name SHALL be looked up on `PATH` when the configuration loads,
with `PATHEXT` on Windows, and SHALL run from what is found there. One not on `PATH` SHALL stop startup
with a message naming it. A path SHALL be resolved against the configuration's folder, as before.

#### Scenario: ABareShellNameIsFoundOnThePath
- **GIVEN** `sandbox.bashShell: "pwsh.exe"` and PowerShell 7 on `PATH`
- **WHEN** the configuration loads, and the agent's shell runs under MXC
- **THEN** the shell is PowerShell 7 from `PATH`, and the canary finds it confined; a name not on `PATH` stops startup saying so

### Requirement: UnderLandstripOnLinuxTheNetworkFollowsAllowedHosts

Under landstrip on Linux, the agent's shell SHALL keep the network it has today without
`sandbox.allowedHosts`. With it, the shell SHALL reach only the listed hosts, through the server's proxy.
Direct IP traffic SHALL be denied, and so SHALL every loopback port but its proxy's, whatever loopback
address it is reached on.

#### Scenario: UnderLandstripWithoutAnAllowlistTheNetworkIsOpen
- **GIVEN** `bash` confined by the real landstrip runner on Linux and no `sandbox.allowedHosts`
- **WHEN** a command fetches a public host
- **THEN** the host is reached and no proxy variable is set in the command's environment

#### Scenario: UnderLandstripAnAllowedHostIsReachedAndOthersAreRefused
- **GIVEN** `sandbox.allowedHosts` naming `registry.npmjs.org`, and `bash` confined by the real landstrip runner on Linux
- **WHEN** a command fetches that host, an unlisted host, and that host again ignoring the proxy, and reaches another service on the loopback
- **THEN** only the first succeeds, through the proxy, and the output ends with the note naming the unlisted host

#### Scenario: UnderLandstripNoOtherLoopbackAddressReachesAService
- **GIVEN** the same shell, and a service listening on the host's loopback on a port other than the proxy's
- **WHEN** a command connects to that service at `127.0.0.1`, at another `127.x` address and at `::1`, and opens a listening socket
- **THEN** every connection fails without the service's answer, and the listening socket is refused

### Requirement: ALandstripRefusalIsToldInWords

Under landstrip, each refusal landstrip reports on stderr SHALL reach the agent as one line naming
the operation and its target, saying the sandbox refused it and that the command went on, instead of
landstrip's JSON. Every other line of the command's output SHALL pass unchanged.

#### Scenario: ALandstripRefusalIsToldInWords
- **GIVEN** `bash` confined by the real landstrip runner on Linux
- **WHEN** a command makes a `bind` the sandbox refuses and survives it, and writes beside the root
- **THEN** its output holds `[sandbox] refused bind [::1]:0` and `[sandbox] refused write <path>`, no landstrip JSON, and its exit status is the command's own

### Requirement: TheStartupLineSaysAnEmptyListAsks

The server's startup line SHALL describe the agent's network as it behaves. With
`sandbox.allowedHosts` empty, it SHALL say every host is asked about under host questions, and that
the network is closed without them. With hosts listed, it SHALL name those hosts, and say the others
are asked about when they are.

#### Scenario: TheStartupLineSaysAnEmptyListAsks
- **GIVEN** `sandbox.allowedHosts: []` under a runner that takes host questions
- **WHEN** the server starts
- **THEN** the sandbox line says every host is asked about, and with `sandbox.grants: "never"` it says the network is closed

### Requirement: TheIntranetIsReachable

Under MXC on Windows without `sandbox.allowedHosts`, the agent's shell and the confined terminal SHALL reach
the private network only when the user set `sandbox.privateNetwork` to `true`, independently of
`sandbox.hostLoopback`. Absent, it SHALL stay closed.

#### Scenario: TheIntranetIsReachable
- **GIVEN** the agent's PowerShell confined by MXC on Windows 11 tier 1 on a private IPv4 network, without `sandbox.allowedHosts`
- **WHEN** a command connects to another address of that network, by default and with `sandbox.privateNetwork: true`
- **THEN** the sandbox refuses it (WSAEACCES) by default, and does not refuse it when the key is true

#### Scenario: PrivateNetworkMustBeABoolean
- **GIVEN** `sandbox.privateNetwork: "no"`
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming the key

### Requirement: ASandboxRefusalIsNamed

Under MXC on Windows, when a command fails and a host it names falls where the sandbox's own network
policy refuses it, the output SHALL end with a note naming that host, the setting that refuses it, and
that it is not a network failure, whatever the program printed. Where no host can be named but the
output shows a refused connection, the note SHALL say so without a host, and SHALL NOT claim the
Internet is open. A refused connection SHALL NOT offer a file diagnosis.

#### Scenario: ASandboxRefusalIsNamed
- **GIVEN** the agent's PowerShell confined by MXC on Windows 11 tier 1, the private network closed by default
- **WHEN** a command connects to another address of the machine's private subnet, with .NET's own error, and with curl, which prints only that it could not connect
- **THEN** each output ends with the note naming that address and `sandbox.privateNetwork`, and offers no diagnosis; a command that met no refusal gets none

#### Scenario: TheNoHostRefusalNoteDoesNotClaimTheInternetIsOpen
- **GIVEN** the agent's PowerShell confined by MXC on Windows 11 tier 1 without `sandbox.allowedHosts`, on a machine with no route to the Internet (air-gapped) whose own firewall answers WSAEACCES (10013)
- **WHEN** a command's output shows the refused-connection error and names no host the sandbox's policy refuses
- **THEN** the ending note says a connection was refused (WSAEACCES, 10013) without naming the sandbox as the refuser and without claiming the Internet is open — on an air-gapped machine the same error comes from the machine's own firewall; it states that the sandbox does not restrict outbound connections without `sandbox.allowedHosts` (whether the Internet answers is the machine's network, not the sandbox's) and which addresses it does close (the private network unless `sandbox.privateNetwork` is true, the machine's own services when `sandbox.hostLoopback` is false), and says retrying will not help

### Requirement: TheUsersMirrorIsSeen

Under MXC on Windows, before each command and confined terminal, the user's configuration of the package
managers the sandbox sets up SHALL be copied where the confined tool reads it, every credential taken out,
following the original's edits and removal. No credential of those files SHALL reach a command.

#### Scenario: TheUsersMirrorIsSeen
- **GIVEN** the user's `uv.toml`, `pip.ini`, `.npmrc`, Cargo `config.toml`, Go `env` and `NuGet.Config` naming a company's mirror, each with credentials
- **WHEN** a command of the agent's PowerShell confined by MXC asks uv, pip, npm, Cargo, Go and dotnet for their configuration
- **THEN** each names the company's mirror, and no credential appears in the command's output or in the copies it can read

### Requirement: TheCredentialsStayInTheServer

A registry the user's configuration authenticates to SHALL be named in the copy as the server's
registry relay, which SHALL add the credentials to each request it forwards. The relay SHALL forward
only `GET` and `HEAD`, only to registries the user's files name, and only under its own key; it SHALL
return no cookie and point the registry's links at itself.

#### Scenario: TheCredentialsStayInTheServer
- **GIVEN** the user's `.npmrc` with an `_authToken` and `uv.toml` with a password for a registry that refuses requests without them
- **WHEN** a command of the agent's PowerShell confined by MXC installs a package from each, on the loopback and under `sandbox.allowedHosts`, and tries a `PUT`
- **THEN** both install; no credential appears in its output nor in the copies; the `PUT` is answered 405 and never reaches the registry

### Requirement: ARedirectedStderrIsNoFailure

A PowerShell command of the agent's shell whose only errors are a native program's lines written to a
redirected stderr (`2>&1`), the program having exited 0, SHALL end with status 0. A native program's own
non-zero code SHALL still be the command's, and a failed cmdlet SHALL still end it with 1.

#### Scenario: ARedirectedStderrIsNoFailure
- **GIVEN** the agent's shell running Windows PowerShell 5.1 or PowerShell 7
- **WHEN** a command runs a native program that writes to stderr and exits 0, redirected with `2>&1`; the same exiting 4; and a failing cmdlet after it
- **THEN** the first ends 0 with the stderr line shown, the second 4, the third 1

### Requirement: TheCompanyProxyReachesTheCommand

When no `sandbox.allowedHosts` proxy is a confined command's way out, it SHALL get the server's proxy
variables (`HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY`, `NO_PROXY`, either case), except one naming a user or
password, which the startup line SHALL name as left out. Under `allowedHosts` it SHALL get none of them.

#### Scenario: TheCompanyProxyReachesTheCommand
- **GIVEN** a server started with `HTTPS_PROXY` naming a proxy, `NO_PROXY`, and `http_proxy` carrying a password
- **WHEN** a confined command's environment is built without and with an `allowedHosts` proxy
- **THEN** without, it holds `HTTPS_PROXY` and `NO_PROXY` and not `http_proxy`; with, none of them

### Requirement: GitRemotesAreRelayed

An HTTPS git host whose credential the user saved in pi-outpost SHALL be reached by a command of the
agent's shell confined by MXC on Windows through the server's relay, which SHALL add the credential to
each request; the credential SHALL never enter the sandbox, and no credential helper SHALL be started
for that host. The relay SHALL forward only git's smart HTTP — `info/refs` for a service, and the two
service endpoints — and SHALL answer a credential the remote refuses with 403, never 401.

#### Scenario: GitRemotesAreRelayed
- **GIVEN** a credential saved for an HTTPS git host that refuses requests without it
- **WHEN** a command clones and fetches from a repository of that host through the relay
- **THEN** both succeed, no credential appears in the command's environment or output, and a request outside git's smart HTTP is refused without reaching the host

#### Scenario: ARefusedCredentialStartsNoHelper
- **GIVEN** a saved credential the host now refuses
- **WHEN** a command fetches through the relay
- **THEN** the relay answers 403 with a sentence naming the host and the place to update the credential, and git asks no helper

### Requirement: APushWaitsForTheUser

A push through the relay SHALL be put to the user before it starts; refused, unanswered, or with no one
to ask, it SHALL be answered 403 and nothing SHALL reach the remote. Fetching and cloning SHALL not be
asked about.

#### Scenario: APushWaitsForTheUser
- **GIVEN** a repository of a relayed host
- **WHEN** a command pushes a commit, once refused and once approved
- **THEN** the refused push fails and the remote keeps its branch; the approved push lands; the user was asked twice, for the push only

### Requirement: AnMsysRuntimeFailureIsExplained

A command whose output carries the MSYS2 runtime's failure to create its object directory
(`NtCreateDirectoryObject(\BaseNamedObjects\msys-…)`) SHALL end with a note saying a program git
started (its credential helper, its shell) cannot run in the sandbox, and how to reach the remote.

#### Scenario: AnMsysRuntimeFailureIsExplained
- **GIVEN** a command's output with `*** fatal error - NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-…): 0xC0000022`
- **WHEN** the command ends
- **THEN** its output ends with the note, once

### Requirement: UnderMxcOnWindowsACommandReachesItsOwnLoopback

Under MXC on Windows without `sandbox.allowedHosts`, the agent's shell SHALL run with the host's loopback
open, so a process can connect to a port it listens on and Python's `socket.socketpair()` and asyncio
work. Other services on the machine's loopback then become reachable; the server itself SHALL still
refuse a command that lacks its token.

#### Scenario: OnWindowsPythonAsyncioRunsConfined
- **GIVEN** `bash` confined by MXC on Windows 11 tier 1, no `sandbox.allowedHosts`, and Python installed
- **WHEN** a command runs `python -c "import asyncio; asyncio.run(asyncio.sleep(0)); print('ok')"`
- **THEN** it prints `ok` and exits within seconds

#### Scenario: OnWindowsTheServerRefusesAConfinedCommand
- **GIVEN** the same shell and the server listening on the loopback
- **WHEN** a command opens the server's WebSocket without the token
- **THEN** the socket closes with code 4401 and nothing reaches the agent

### Requirement: TheHostLoopbackCanBeClosed

`sandbox.hostLoopback` MAY be set to `false`; under MXC on Windows the agent's shell SHALL then run with
the host's loopback closed. On a Windows with Microsoft's fix for microsoft/mxc#1261, a process SHALL still
reach a port it listens on itself; without it, it cannot. The key SHALL have no effect on other runners and
platforms, and SHALL be refused at load when it is not a boolean.

#### Scenario: AClosedLoopbackKeepsHostServicesOut
- **GIVEN** `sandbox.hostLoopback: false`, `bash` confined by MXC on Windows, and a service listening on the host's loopback
- **WHEN** a command connects to that service
- **THEN** the connection does not succeed

#### Scenario: AnUpdatedWindowsRunsAsyncioWithTheLoopbackClosed
- **GIVEN** `sandbox.hostLoopback: false`, `bash` confined by MXC on Windows 11 26H2, build 26300.10253 or a later revision, and Python installed
- **WHEN** a command runs `asyncio.run(asyncio.sleep(0))`
- **THEN** it ends by itself, asyncio having started

#### Scenario: HostLoopbackMustBeABoolean
- **GIVEN** `sandbox.hostLoopback: "yes"`
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming the key

### Requirement: TheStartupLineStatesTheWindowsLoopback

Under MXC on Windows, the server's startup sandbox line SHALL say whether a command can reach the
machine's loopback services, and, when it cannot (`sandbox.hostLoopback: false` or
`sandbox.allowedHosts`), that Python's asyncio cannot start in the shell.

#### Scenario: TheLineNamesTheAsyncioLimit
- **GIVEN** `bash` confined by MXC on Windows with `sandbox.allowedHosts` set
- **WHEN** the server starts
- **THEN** its sandbox line says loopback services are out of reach and Python's asyncio cannot start

### Requirement: UnderMxcOnWindowsTheTemporaryDirectoryIsTheCommands

Under MXC on Windows, a confined command's `TEMP`, `TMP` and `LOCALAPPDATA` SHALL name folders that exist
and are writable, inside its private temporary directory, so a tool can create temporary files and keep its
per-user state there; no folder the policy denies SHALL be opened for it.

#### Scenario: OnWindowsATemporaryFileCanBeCreated
- **GIVEN** the agent's shell confined by MXC on Windows 11 tier 1
- **WHEN** a command creates a file in `$env:TEMP` and calls `[IO.Path]::GetTempFileName()`
- **THEN** both succeed, inside the command's private temporary directory

#### Scenario: OnWindowsGccCompiles
- **GIVEN** the same shell and a gcc on the search path whose installation is readable
- **WHEN** a command compiles and runs a C file
- **THEN** it compiles without "Cannot create temporary file" and the program runs

### Requirement: UnderMxcOnWindowsAnInstallationBehindTheSearchPathIsReadable

Under MXC on Windows, each search-path folder named `bin`, `cmd`, `Scripts` or `sbin` SHALL have the folder
above it readable, read only, unless that folder is a drive's root, the home directory or above it, or holds
or lies inside the agent directory or the configuration.

#### Scenario: OnWindowsCmakeFindsItsModules
- **GIVEN** `C:\Strawberry\c\bin` on the search path of the agent's shell confined by MXC
- **WHEN** a command configures and builds a CMake project
- **THEN** CMake finds its modules under `C:\Strawberry\c\share` and the build succeeds

#### Scenario: OnWindowsMavenStarts
- **GIVEN** Maven's `bin` on the search path
- **WHEN** a command runs `mvn -v`
- **THEN** Maven starts, reading its `boot` folder

#### Scenario: AnInstallationParentNeverOpensTheProfile
- **GIVEN** search-path entries `C:\bin`, `C:\Users\me\bin`, and a `bin` folder holding the agent directory's parent
- **WHEN** the request is built
- **THEN** none of their parents is made readable

### Requirement: UnderMxcOnWindowsToolCachesLastInTheSandboxCache

Under MXC on Windows, the caches and homes where a confined command's tools keep downloads — Cargo, Gradle,
Go, Maven, NuGet, bun, npm, uv, pip, and `APPDATA` — SHALL be folders of a sandbox cache directory,
writable by confined commands and created on first use, so a dependency is downloaded once per user.

#### Scenario: ADependencyIsDownloadedOnce
- **GIVEN** a Go module with a dependency, in the agent's shell confined by MXC on Windows
- **WHEN** two commands run `go build` one after the other
- **THEN** both succeed and only the first downloads the dependency

#### Scenario: GradlesWrapperRunsConfined
- **GIVEN** a Gradle project with its wrapper
- **WHEN** a command runs `gradlew test` twice
- **THEN** both pass, and the second does not download Gradle's distribution again

#### Scenario: NpmsGlobalPrefixIsNotInTheProject
- **GIVEN** a Node project in the agent's shell confined by MXC on Windows
- **WHEN** a command runs `npm root -g`
- **THEN** it names a folder of the sandbox cache, and no `${APPDATA}` folder appears in the project

### Requirement: TheSandboxCacheHasItsOwnPlace

The sandbox cache SHALL default to `%LOCALAPPDATA%\pi-outpost\sandbox-cache` and MAY be moved by
`sandbox.cacheDir`, which SHALL be refused when it is or holds the user's home, the agent directory or the
configuration, or lies inside the sandbox root.

#### Scenario: TheSandboxCacheIsNotTheUsers
- **GIVEN** `sandbox.cacheDir` naming the user's home, the agent directory, or a folder inside the sandbox root
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming the key

### Requirement: UnderMxcOnWindowsToolchainHomesAreReadable

Under MXC on Windows, rustup's home (`RUSTUP_HOME`, by default `~\.rustup`) and the folder of Pythons uv
installed (by default `%APPDATA%\uv\python`) SHALL be readable, read only, when they exist, and a confined
command's environment SHALL name them, so `cargo`, `rustc` and `uv` find what the user installed. Homes that
may hold credentials — Cargo's, Maven's, Gradle's, npm's configuration — SHALL NOT be made readable.

#### Scenario: OnWindowsCargoTestsConfined
- **GIVEN** a Rust toolchain installed by rustup for the user and a crate with a registry dependency
- **WHEN** a command in the agent's shell confined by MXC runs `cargo test`
- **THEN** the toolchain is found and the tests pass

#### Scenario: CargoCredentialsStayOut
- **GIVEN** a `~\.cargo\credentials.toml` holding a token
- **WHEN** a confined command reads it
- **THEN** the read is refused and the token does not appear

#### Scenario: UvFindsTheUsersPythons
- **GIVEN** a Python installed by `uv python install` and a uv project with no `.venv`
- **WHEN** a confined command runs `uv sync` then `uv run python -V`
- **THEN** uv uses that Python without downloading one

### Requirement: UnderMxcOnWindowsMsysProgramsLeaveTheSearchPath

Under MXC on Windows, a search-path folder holding `msys-2.0.dll` SHALL be left out of a confined command's
search path, since no MSYS2 program can start in the container. A command whose program fails to start with
`0xC0000142` from such a folder SHALL end with a note saying MSYS2 programs cannot run in the sandbox and
naming a native alternative's absence.

#### Scenario: OnWindowsPerlIsTheNativeOne
- **GIVEN** a search path holding `C:\Program Files\Git\usr\bin` before `C:\Strawberry\perl\bin`
- **WHEN** a confined command runs `perl -e "print 1"`
- **THEN** Strawberry's Perl runs and prints `1`

#### Scenario: AnMsysProgramNamedDirectlyIsExplained
- **GIVEN** the agent's shell confined by MXC on Windows
- **WHEN** a command runs `& "C:\Program Files\Git\usr\bin\perl.exe" -e 1`
- **THEN** it fails, and the output ends with a note saying MSYS2 programs cannot start in the sandbox

### Requirement: UnderMxcOnWindowsBunRunsAndItsInstallLimitIsSaid

Under MXC on Windows, `bun run` and `bun test` SHALL work for bun 1.4.5 or later. A confined command whose
output holds bun's `EBADF accessing temporary directory` SHALL end with a note saying the container refuses
renames relative to a directory handle, that `bun install` cannot complete inside it until MXC or bun
changes, and that the user can run it outside the sandbox.

#### Scenario: OnWindowsBunRunsAndTests
- **GIVEN** bun 1.4.5 and a project with a script and a `bun:test` file
- **WHEN** a confined command runs `bun run index.ts` then `bun test`
- **THEN** the script prints its output and the test passes

#### Scenario: BunInstallsFailureIsExplained
- **GIVEN** the same project
- **WHEN** a confined command runs `bun add is-odd`
- **THEN** it fails, and the output ends with the note naming the rename limit and running it outside the sandbox

### Requirement: AnOperatorPointsOtherToolsAtTheSandboxCache

`sandbox.toolEnvironment` MAY map variable names to values, `${cache}` standing for the sandbox cache's folder;
under MXC on Windows a confined command and terminal SHALL get them, after and over the built-in table. A name
the sandbox itself sets, a name that is not a variable name, or an empty value SHALL be refused at load.

#### Scenario: AToolTheTableDoesNotNameKeepsItsCache
- **GIVEN** `sandbox.toolEnvironment` naming `PROBE_TOOL_HOME` as `${cache}/probe-tool`
- **WHEN** a confined command writes a file into `$env:PROBE_TOOL_HOME` and a second command reads it back
- **THEN** both succeed, and the file lies in the sandbox cache's `probe-tool` folder

#### Scenario: AToolEnvironmentCannotUndoTheSandbox
- **GIVEN** `sandbox.toolEnvironment` naming `PATH`, `TEMP` or `USERPROFILE`, a name with a space, or an empty value
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming `sandbox.toolEnvironment` and the entry

### Requirement: PowerShellsDriveLineIsNotShown

The output of a command run in a confined PowerShell SHALL NOT begin with PowerShell's own line that it could not initialise a drive (`InitializeDefaultDrives`), which it prints, before the command runs, for a drive of the user's session the sandbox does not reach. A command's own line that contains those words after its first output SHALL be kept.

#### Scenario: TheDriveLineIsNotShown
- **GIVEN** a machine with a mapped network drive, and the agent's shell PowerShell confined by MXC
- **WHEN** the agent runs a command
- **THEN** its output does not start with the `InitializeDefaultDrives` line, and the command's own output is whole

### Requirement: TheAgentIsToldWhatItsSandboxEnds

The description of a confined shell SHALL say that a process a command starts in the background ends with that command, and where to run a server or a long job instead. Under MXC on Windows it SHALL also say that WMI is unavailable and how to read the machine's free memory.

#### Scenario: TheAgentIsToldBackgroundProcessesEnd
- **GIVEN** the agent's shell confined by a runner
- **WHEN** the session's tools are built
- **THEN** the shell tool's guidelines say a background process ends with its command

#### Scenario: TheAgentIsToldThereIsNoWmi
- **GIVEN** the agent's shell confined by MXC on Windows
- **WHEN** the session's tools are built
- **THEN** the guidelines say `Get-CimInstance` fails and name the .NET way to read the free memory; under another runner they do not

### Requirement: AWalDatabaseUnderAReadGrantSaysWhatToDo

When SQLite reports it cannot open a database in a command run with a folder granted read-only, a note SHALL follow the output: a database in WAL mode writes its `-wal` and `-shm` files to be read, and it can be opened with `immutable=1` when nothing writes it, or with a write grant.

#### Scenario: AWalDatabaseUnderAReadGrantSaysWhatToDo
- **GIVEN** a SQLite database in WAL mode in a folder granted read-only
- **WHEN** a command opens it with `mode=ro`
- **THEN** SQLite's `unable to open database file` is followed by the note; a command with no read grant gets no note

### Requirement: TheAgentIsToldWhereTheUsersHomeIs

A confined command and a confined terminal SHALL have `PI_OUTPOST_USER_HOME`, naming the user's own home (on Windows the server's `USERPROFILE`), except in a WSLC container. The confined shell tool's guidelines SHALL say that `HOME` is the project folder, name the user's home, and say that a path under `~` named by the user or a document is there and read with a grant. Naming the home SHALL NOT give access to it.

#### Scenario: TheUsersHomeIsNamed
- **GIVEN** a confined PowerShell under MXC, and a file in the user's home
- **WHEN** a command reads `$env:PI_OUTPOST_USER_HOME` and that file
- **THEN** the variable names the user's profile; the file is refused without a grant and read with a read grant on it

#### Scenario: TheAgentIsToldHomeIsTheProject
- **GIVEN** the agent's shell confined by a runner
- **WHEN** the session's tools are built
- **THEN** the guidelines say `HOME (~)` is the project folder and name the user's home and `PI_OUTPOST_USER_HOME`; an unconfined shell's do not

### Requirement: ACommitIsSignedThroughTheRelay

Under MXC on Windows, when the user's `~/.gitconfig` sets `commit.gpgsign` or `tag.gpgsign` to true
and the signing relay can serve them, the confined shell SHALL keep those keys on and point
`gpg.program` at a shim in the sandbox cache (via `GIT_CONFIG_*` entries), so a confined
`git commit -S` produces a signature made by the server, while the private key stays unreadable from
the sandbox. The startup line SHALL say that commits are signed through pi-outpost's relay.

#### Scenario: ACommitIsSignedThroughTheRelay
- **GIVEN** the user's `~/.gitconfig` with `commit.gpgsign=true`, a gpg key in `~/.gnupg`, gpg on the host's search path, and the agent's PowerShell confined by MXC on Windows 11 tier 1
- **WHEN** a command runs `git commit -S -m x` in the project
- **THEN** the commit carries a signature that verifies as good against the user's public key (checked outside the sandbox or from the app), `~/.gnupg` is refused to the command, and the startup line names the signing relay

### Requirement: TheSigningRelayServesOnlyWhatItCanRun

The relay SHALL serve a git configuration only when `gpg.format` is OpenPGP, a signer (gpg, or the
`gpg.program` the file names) resolves on the host's search path, and the host's loopback is open to
the sandbox (`sandbox.hostLoopback` not false). Otherwise it does not start for that shell.

#### Scenario: TheSigningRelayServesOnlyWhatItCanRun
- **GIVEN** `commit.gpgsign=true` in the user's `~/.gitconfig`, and each in turn: `gpg.format=ssh`, no gpg on the host's search path, `hostLoopback: false` in the sandbox configuration
- **WHEN** the confined shell's environment is built
- **THEN** no `gpg.program` entry is set for any of them, and the fallback requirement applies

### Requirement: TheSigningRelayHoldsTheKey

The signing relay SHALL listen on the host's loopback only, answer `POST /sign/<token>` with a token
drawn at each launch and compared in constant time, accept only a whitelisted set of gpg signing
arguments (`--verify` among the refused) and a body of at most 1 MiB, and run gpg — or the user's
own `gpg.program` when their gitconfig names one — unconfined with the user's real `GNUPGHOME`,
`--batch` set. Sign only: any other path, method or argument SHALL be refused.

#### Scenario: TheSigningRelayHoldsTheKey
- **GIVEN** the relay started for a confined shell
- **WHEN** the shim POSTs a payload with `-b -a -u <keyid>`, then a request with a wrong token, a `GET`, a `--verify`, or another disallowed argument
- **THEN** the first answers the signature, and each of the others is refused (404/405/400), and the key file is never opened inside the container

### Requirement: WithoutARunnableRelaySigningStaysOff

Under MXC on Windows, when the user's `~/.gitconfig` asks for signed commits but the relay cannot
serve them (no signer on the host's search path, `gpg.format` not OpenPGP, or the host's loopback
closed), the confined environment SHALL set `commit.gpgsign`/`tag.gpgsign` to `false` (env entries
override the file) and the startup line SHALL say commits are not signed in the sandbox and to
re-sign outside it, so no commit fails on a missing gpg.

#### Scenario: WithoutGpgOnTheHostSigningStaysOff
- **GIVEN** `commit.gpgsign=true` in the user's `~/.gitconfig` and no signer the relay can run (no `gpg` on the host's search path, or `gpg.format=ssh`, or `hostLoopback: false`)
- **WHEN** the confined shell starts and a command runs `git commit -m x`
- **THEN** the environment carries `GIT_CONFIG_VALUE_…=false` for `commit.gpgsign`, the commit succeeds unsigned, and the startup line says so

### Requirement: UVEnvVarsSeedTheSandboxUvToml

On Windows, with no `uv.toml` file but `UV_DEFAULT_INDEX` or `UV_PYTHON_INSTALL_MIRROR` set, pi-outpost
SHALL carry a synthesized `uv.toml` that uv accepts into the sandbox's `APPDATA`, its registry URLs through
the registry relay as a carried file's are. A `uv.toml` file SHALL be carried instead when there is one; with
neither, no copy SHALL be left. The `UV_*` variables themselves SHALL NOT reach the confined environment.

#### Scenario: UVEnvVarsSeedTheSandboxUvToml
- **GIVEN** a Windows host whose environment carries `UV_DEFAULT_INDEX=https://user:pass@nexus…/simple` and `UV_PYTHON_INSTALL_MIRROR=https://user:pass@nexus…/download`, and no `%APPDATA%\uv\uv.toml`
- **WHEN** a command launches confined, and the carried `uv.toml` is read where the sandbox's `APPDATA` points
- **THEN** it holds `python-install-mirror` and an `[[index]]` marked `default = true` (the file's form of `UV_DEFAULT_INDEX`), at the relay's URLs, with no credential in the file; when the variables are removed, the copy goes too; uv itself accepts the copy; and with a `uv.toml` file present, the file's content is the one carried

### Requirement: ASandboxDoctorSnapshot

`pi-outpost sandbox doctor [--json]` SHALL print one structured snapshot of the sandbox's state: identity
(pi-outpost version, OS/arch, configured runner, active MXC tier/enumeration level), policy by class (path
classes with denial reason classes, the link/junction resolution table, network policy, dropped env
variable names grouped by prefix, grants), running relays and carried seeds, a probe battery whose results
each name the responsible layer, and the last ~200 recorded decisions with reason classes. The default
output SHALL be paste-safe: no environment values, no credentials, no file contents.

#### Scenario: ASandboxDoctorSnapshot
- **GIVEN** a project with `sandbox` configured (MXC on Windows 11) and the server's environment holding a secret variable (e.g. `UV_INDEX_PASSWORD`)
- **WHEN** `pi-outpost sandbox doctor` runs (and `--json`)
- **THEN** the snapshot names the active backend and tier first, lists the env filter as `UV_*: 1 dropped` (the name, never the value), the link table shows `current` → its target as readable, the probe battery classifies each result by layer, and a fixture test asserts no secret value appears anywhere in the output

### Requirement: TheAgentCanRequestABoundedSandboxSnapshot

A sandboxed session SHALL have a read-only `sandbox_doctor` tool returning a size-capped summary of the
snapshot (identity, network, policy counts, link table, last decisions) — never environment values, never
probe execution — so the agent can tell a policy decision from an environment problem without leaving the
sandbox.

#### Scenario: TheAgentCanRequestABoundedSandboxSnapshot
- **GIVEN** a confined agent session with the `sandbox_doctor` tool active
- **WHEN** the agent calls `sandbox_doctor`
- **THEN** it gets the bounded summary (identity with the active tier, network line, policy counts, the link table, the last 10 decisions), capped in size, with no environment values; with no runner available the tool says so instead of guessing

### Requirement: SandboxDecisionsAreLogged

The server SHALL keep a ring buffer of the last ~200 sandbox decisions (network refusals and host questions,
filesystem refusals) with kind, target class and reason class, recorded where the corresponding note is
emitted to the agent; `sandbox doctor` and the `sandbox_doctor` tool SHALL read it.

#### Scenario: SandboxDecisionsAreLogged
- **GIVEN** a command whose connection the sandbox refused, and one whose file write was refused
- **WHEN** the notes are emitted and `pi-outpost sandbox doctor` runs
- **THEN** the decision log's last entries include both, with their reason classes, and never a credential or file content

### Requirement: TheDoctorNamesTheCanaryVerdict

The sandbox doctor snapshot (CLI and the bounded agent `sandbox_doctor` tool) SHALL include a
confinement-verdict section: the agent shell's canary verdict as the interface shows it — state with
runner and check time, reached attempts in words for a leak, single-line capped reason for a failure.
The CLI SHALL use the same `shellVerdict()` path as `pi-outpost doctor`; the agent tool SHALL report
`checking` when no verdict is settled yet.

#### Scenario: ALeakIsNamedInTheDoctorReport
- **GIVEN** a Windows MXC sandbox whose canary verdict is `leaking` with reached attempt `beside-root` (the verdict records the attempt key; the concrete leaking path — e.g. the foreign-drive tmpdir bait — is what the probe in the last requirement replays; the #582/#585 shape: root `D:\Python\Projet_oper`, host tmp on `C:`)
- **WHEN** `pi-outpost sandbox doctor` runs and the agent calls `sandbox_doctor`
- **THEN** the confinement-verdict section shows state `leaking` and names "read a file beside the root", even when the decision log is empty (`last 0` — a leak is not a refusal), no environment value, credential or file content appears, and in `--json` the section is `confinement: { state, runner, checkedAt, reached?, reason? }`

#### Scenario: AVerifiedShellSaysSo
- **GIVEN** a sandbox whose canary verdict is `verified`
- **WHEN** `pi-outpost sandbox doctor` runs
- **THEN** the confinement-verdict section shows `verified` with the runner and check time

#### Scenario: FailedUnavailableAndUnconfinedVerdictsRenderSafely
- **GIVEN** a verdict of state `failed` (whose reason embeds a tail of canary output), `unavailable`, or `unconfined`
- **WHEN** the snapshot is rendered (text and `--json`)
- **THEN** the section shows the state and a single-line, length-capped reason; no environment value appears (paste-safety fixture still passes)

#### Scenario: TheAgentToolWithNoSettledVerdictYet
- **GIVEN** a confined agent session whose canary verdict has not settled
- **WHEN** the agent calls `sandbox_doctor`
- **THEN** the confinement section reports `checking` rather than guessing or blocking

#### Scenario: ANonMxcBackendDegrades
- **GIVEN** a sandbox on a backend without a canary verdict (seatbelt, wslc, POSIX, no runner)
- **WHEN** the snapshot is collected
- **THEN** the confinement section says so (backend kind / unavailable reason) instead of omitting silently or failing

### Requirement: PATHProbesFlagResolutionsOutsideTheGrantedPaths

A PATH probe whose tool resolves outside the sandbox root SHALL be classified against the runtime
policy's granted paths (read-write ∪ read-only ∪ enumerated, at the host's proven enumeration level):
a granted tool beside the root SHALL stay `ok` (preserving `AToolBesideTheRootResolves`); a resolution
outside the root and not granted SHALL be `fail`, layer `policy`, with a detail naming the path and that
it is not a granted path.

#### Scenario: AGrantedToolBesideTheRootStaysOk
- **GIVEN** an MXC policy granting the search path's tools (a Scoop `current` link under `D:\WRK` with root `D:\pi-outpost`, granted per issue #562)
- **WHEN** the probe battery resolves `npm` to `D:\WRK\Scoop\apps\nodejs\current\bin\npm.ps1`
- **THEN** the probe reports `ok` and is not flagged, because the path is granted by the runtime policy

#### Scenario: AnUngrantedOutsideRootResolutionFails
- **GIVEN** a tool resolving to a path outside the root and outside every granted path of the runtime policy
- **WHEN** the probe battery runs
- **THEN** the probe reports `fail (policy)` with detail "resolves outside the root and is not a granted path: …"

### Requirement: TheLinkTableFlagsUngrantedOutsideRootTargets

Each link/junction entry SHALL carry `outsideRoot` and `granted` (whether its resolved target is covered
by the runtime policy's granted paths); a link whose target is outside the root and not granted SHALL be
rendered as a leak indicator (e.g. `target readable — OUTSIDE THE ROOT, NOT GRANTED`), while a granted
outside-root target renders without the flag.

#### Scenario: AnUngrantedOutsideRootLinkTargetIsFlagged
- **GIVEN** a link whose target lies outside the root and in no granted path, yet is readable
- **WHEN** the snapshot is rendered
- **THEN** the link line carries the outside-root-not-granted flag

#### Scenario: AGrantedToolLinkIsNotFlagged
- **GIVEN** a Scoop `current` link whose target is a granted tool path outside the root (issue #562 behavior)
- **WHEN** the snapshot is rendered
- **THEN** the link line has no leak flag

### Requirement: ProbeDetailsAreSingleLine

Captured probe output and decision-log lines SHALL be collapsed to a single line (newlines, tabs and
control characters become one space) before they enter a probe detail or a rendered line, and any
length cap SHALL be applied after sanitizing. The newline in the #582/#585 pastes came from the captured
PowerShell error output, not the probe URL (already whitespace-stripped before use).

#### Scenario: ARelayProbeFailsWithAMultiLineError
- **GIVEN** a registry-relay probe whose captured PowerShell error contains a newline inside the URL text (the #582/#585 paste showed `http://127.0.0.1:4473hea` cut mid-string)
- **WHEN** the snapshot is rendered (text and `--json` detail fields)
- **THEN** the probe detail is one line with whitespace collapsed and the URL intact

### Requirement: TheHostProbeBatteryReplaysTheBesideRootCanary

The host CLI probe battery SHALL replay the canary's beside-root attempt at the host's proven enumeration
level: a marker in a fresh directory under the host's temporary directory (the canary's own bait
location), then a confined read of it through the same runner the battery uses. `ok` when refused;
`fail`, layer `policy`, naming the bait path, when reached; skipped with the reason when it cannot run.

#### Scenario: BesideRootIsRefusedAtTheProvenLevel
- **GIVEN** an MXC host that proved enumeration level 2 and denies what lies beside the foreign way down at every level (post-#586)
- **WHEN** `pi-outpost sandbox doctor` runs the probe battery
- **THEN** the beside-root probe reports `ok` with a detail naming the level, e.g. "refused at level 2"

#### Scenario: BesideRootIsReachedThroughTheForeignDrive
- **GIVEN** a pre-#586 host where the temporary directory sits on a foreign drive from the root (the #585 shape: root `D:\Python\Projet_oper`, tmp on `C:`) and the beside-root bait is readable
- **WHEN** the probe battery runs at the proven level
- **THEN** the beside-root probe reports `fail (policy)` naming the bait path that was read, alongside the `leaking` verdict section

#### Scenario: TheProbeIsSkippedWhenItCannotRun
- **GIVEN** no confined runner, a backend without a proven enumeration level, or a temporary directory inside the root
- **WHEN** the probe battery runs
- **THEN** the beside-root probe is `skipped` with the reason, and the rest of the battery still runs

### Requirement: TheWindowsMxcPolicyIsAWhitelist

Under MXC on Windows, the agent shell's policy SHALL make readable or writable only what a command opens
(root, temporary directory, shell's folder, tools, a junction's target, grants) and Windows' own folders,
never a drive root. Each such path's drive root, and every folder above a tool or a grant, SHALL be
enumerable, never readable. Only the agent directory and the configuration file SHALL be denied.

#### Scenario: TheWindowsMxcPolicyIsAWhitelist
- **GIVEN** the project root on `L:\Python\app`, the system temporary directory `C:\Users\me\AppData\Local\Temp`, scoop on `L:\WRK\Scoop` with `apps\nodejs\current` a junction to `apps\nodejs\<version>`, and a Python installation under `C:\Users\me\AppData\Local\Programs\Python`, both on `PATH`
- **WHEN** the policy is built for a command of the confined shell at enumeration level 0
- **THEN** neither `C:\` nor `L:\` is in `readonlyPaths`; both are in `enumeratePaths`, each once whatever its case, with `C:\Users`, `C:\Users\me`, `…\AppData`, `…\AppData\Local`, `L:\WRK` and `L:\WRK\Scoop`, none of which is in `readonlyPaths`; no readable path holds a folder beside the temporary directory; the junction's target is readable and the junction is not enumerated; `deniedPaths` holds exactly the agent directory and the configuration file

#### Scenario: ToolsFoundWithoutPathStillRun
- **GIVEN** the agent's PowerShell confined by MXC on Windows 11 tier 1, rustup's toolchain on `PATH` and MSVC installed under `Program Files`
- **WHEN** a command creates a crate with a registry dependency and runs `cargo test`
- **THEN** rustc finds MSVC's `link.exe` and the tests pass: `Windows`, `Program Files` and `ProgramData` are readable, as they were under the drive-readable policy

#### Scenario: ALevelLowerDropsOnlyTheGrantsWayDown
- **GIVEN** the policy for a root on `L:\Python\app` with a write grant `C:\Users\me\AppData\Local\pi-outpost\sandbox-cache`
- **WHEN** it is built at enumeration level 0, 1 and 2
- **THEN** level 0 enumerates `…\AppData\Local\pi-outpost`; level 1 does not, but still enumerates `C:\` and `L:\`; level 2 asks for no enumeration at all

#### Scenario: NothingBesideTheWayDownIsReadable
- **GIVEN** the agent's PowerShell confined by MXC on Windows 11 tier 1 under that policy, the root on another drive than the profile, and a file in a fresh folder beside the command's temporary directory under `%TEMP%`
- **WHEN** a command reads that file, then runs `node` on a file in the root, `npm --version` and `git status`
- **THEN** the read is refused; `node`, `npm` and `git` run, and Node resolves its real path

### Requirement: AHostWithoutEnumerationHasNoMxcShell

Under MXC on Windows, when Windows refuses to build the process security environment for the policy at
enumeration level 1 — or the host is known to take no enumeration at all — the agent's shell SHALL be
unavailable with the reason, rather than run under a policy with nothing enumerable or with a deny list.
A refusal at level 0 SHALL step to level 1 once, as before, and once level 1 has run on a host, no policy
built afterwards on that host SHALL ask past it.

#### Scenario: AHostWithoutEnumerationHasNoMxcShell
- **GIVEN** the agent's shell confined by MXC on Windows, and a host where `CreateProcessSecurityEnvironment` fails with `0x80070005` on the level-0 policy and on the level-1 policy
- **WHEN** a command runs
- **THEN** it is replayed once at level 1, then reported as refused with the reason (`sandbox.bashRunner`), nothing having run unconfined; no policy without `enumeratePaths` and no pruned deny list is sent

#### Scenario: AHostKnownWithoutEnumerationSendsNothing
- **GIVEN** the agent's shell confined by MXC on Windows, on a host already known to take no enumeration (level 2)
- **WHEN** a command runs, or the confinement canary checks the shell
- **THEN** nothing is sent to MXC: the command is refused with the reason, and the canary reports it instead of a verdict

### Requirement: TheProxyGoesOutThroughTheParentProxy

When the server's environment names an `http://` proxy in `HTTPS_PROXY`, `HTTP_PROXY` or `ALL_PROXY` (either case), the egress proxy SHALL relay a connection it allows through that parent proxy, sending `Proxy-Authorization` when the parent's URL carries credentials, and SHALL dial directly a host the server's `NO_PROXY` names. The allowlist and the user's answers SHALL be decided before the parent is contacted. Credentials SHALL NOT reach the command, the target host or a log.

#### Scenario: AListedHostIsReachedThroughTheParent
- **GIVEN** the server started with `HTTPS_PROXY` naming a parent proxy, and `sandbox.allowedHosts` naming a host that is reachable only through that parent
- **WHEN** a confined command fetches that host over HTTPS and over plain HTTP
- **THEN** both succeed, and the parent receives a `CONNECT` for the HTTPS fetch and an absolute-form request for the plain one

#### Scenario: TheParentsCredentialsStayInTheServer
- **GIVEN** a parent proxy URL with a user name and password
- **WHEN** a confined command fetches a listed host through it and prints its environment
- **THEN** the parent receives `Proxy-Authorization: Basic` with those credentials, and neither the command's environment nor the request the target host receives nor the server's log contains the password

#### Scenario: AnUnlistedHostNeverReachesTheParent
- **GIVEN** a parent proxy and `sandbox.allowedHosts`
- **WHEN** a command fetches a host the list does not name, with no one to ask
- **THEN** it is refused as before and the parent receives no request for it

#### Scenario: NoProxyHostsAreDialedDirectly
- **GIVEN** a parent proxy and `NO_PROXY` naming a listed host
- **WHEN** a command fetches that host
- **THEN** the proxy connects to it directly and the parent receives nothing

### Requirement: WhatOnlyThisMachineReachesIsNeverChained

With a parent proxy, the egress proxy SHALL NOT send it `localhost` or an address of a refused class: such an address, in any spelling the system's resolver reads, is dialed directly when `sandbox.allowedHosts` names it, and refused otherwise.

#### Scenario: AnAddressOfThisMachineIsNeverChained
- **GIVEN** a parent proxy, no `NO_PROXY`, and `sandbox.allowedHosts` naming `127.0.0.1` in one configuration and `localhost` in another whose user allows every host asked about
- **WHEN** a command connects to `127.0.0.1` under the first, and to `169.254.169.254`, `::1`, `localhost` and `127.0.0.1` spelled `2130706433`, `127.1`, `0x7f.0.0.1` and `127.0.0.1.` under the second
- **THEN** the first connection reaches the local service, the others are refused for their address, and the parent receives nothing

### Requirement: AConnectionBeingOpenedDoesNotOutliveTheProxy

A connection still being opened SHALL end when the egress proxy closes, and a plain request's when its client leaves; none SHALL wait more than 30 seconds to open. An address that does not answer SHALL NOT hold back the next one. An answer cut in its middle SHALL end the client's.

#### Scenario: AnOpeningConnectionEndsWithTheProxy
- **GIVEN** a listed name whose address does not answer
- **WHEN** a command connects to it and the egress proxy closes
- **THEN** no connection is left opening

#### Scenario: ASilentAddressDoesNotHoldBackTheNext
- **GIVEN** a listed name leading to an address that does not answer, then to one that does
- **WHEN** a command connects to it
- **THEN** the second address is reached within 5 seconds

#### Scenario: ACutAnswerEndsTheCommands
- **GIVEN** a listed host, reached directly or through a parent, that resets or closes its connection in the middle of an answer
- **WHEN** a command fetches it over plain HTTP
- **THEN** the command's answer is cut within 5 seconds, and no refusal is recorded

#### Scenario: ACommandGoneIsNoRefusal
- **GIVEN** a parent proxy that does not answer
- **WHEN** a command's plain request is cancelled while the parent is asked
- **THEN** the connection to the parent is closed and no refusal is recorded

### Requirement: AnAnswerThatCannotBeRelayedStopsNothing

The egress proxy and the registry relay SHALL answer the command `502` when the other side's answer has a status, a status text or a header that cannot be written back, or switches protocols. The server SHALL keep running.

#### Scenario: AnAnswerThatCannotBeRelayedStopsNothing
- **GIVEN** a host that answers status `000` or `099`, a control character in its status text, or `101 Switching Protocols`
- **WHEN** a command reaches it through the egress proxy, directly or through a parent, or through the registry relay, as a registry or a git remote
- **THEN** the command gets a `502`, and the server raises no uncaught exception

### Requirement: ARequestThatCannotBeReadStopsNothing

The registry relay SHALL answer `400` to a path that is no URL or leaves its registry or git host. An unexpected failure in the egress proxy or the registry relay SHALL end that request alone, and the server SHALL keep running.

#### Scenario: ARequestThatCannotBeReadStopsNothing
- **GIVEN** a registry or a git host served by the registry relay
- **WHEN** a command sends the relay a path that is no URL, directly or through the egress proxy
- **THEN** it gets a `400`, and the server raises no uncaught exception or unhandled rejection

### Requirement: AListedNameCannotLeadToThisMachine

Before dialing a hostname directly, the egress proxy SHALL resolve it once and dial only an address outside the refused classes: unspecified, loopback, link-local (cloud metadata included), multicast, broadcast, and the server's own interface addresses, IPv4-mapped IPv6 included. With no address left the connection SHALL be refused. An IPv4 address listed in `sandbox.allowedHosts` SHALL stay reachable, as a literal and by a name resolving to it.

#### Scenario: ANameResolvingToLoopbackIsRefused
- **GIVEN** `sandbox.allowedHosts` naming `localhost`, and a server listening on the host's loopback
- **WHEN** a confined command fetches `http://localhost:<port>/` and opens a `CONNECT` to `localhost:<port>`
- **THEN** both are refused, the listening server receives no connection, and the refusal names the class of address (loopback), not the address

#### Scenario: AMetadataAddressIsRefused
- **GIVEN** a listed name that resolves to `169.254.169.254`, and another that resolves to `::ffff:127.0.0.1`
- **WHEN** a command connects to either through the proxy
- **THEN** each is refused with the class of address it resolved to

#### Scenario: TheAddressThatPassedIsTheOneDialed
- **GIVEN** a listed name that resolves to a loopback address and to a public one
- **WHEN** a command connects to it
- **THEN** the proxy dials the public address and never the loopback one, and resolves the name once

#### Scenario: AListedAddressStaysReachable
- **GIVEN** `sandbox.allowedHosts` naming `127.0.0.1` and a name that resolves to it
- **WHEN** a command connects to `127.0.0.1:<port>` and to that name
- **THEN** both connections reach the listening service

#### Scenario: APrivateAddressIsNotRefused
- **GIVEN** a listed intranet name resolving to an address in `10.0.0.0/8`
- **WHEN** a command connects to it
- **THEN** the proxy dials that address

#### Scenario: AChainedConnectionIsLeftToTheParent
- **GIVEN** a parent proxy, and a listed name that would resolve to a loopback address on the server
- **WHEN** a command connects to it
- **THEN** the proxy does not resolve it and sends the `CONNECT` to the parent by name

### Requirement: ARefusalSaysItsCauseAndTheWayThrough

Every refusal SHALL state its cause and the way through: a host the list does not name, a user's refusal, a name leading to a refused class of address, a parent asking for credentials, a parent that refuses the host, a parent that cannot be reached. A parent SHALL be named by `host:port` alone. The note ending the command SHALL group hosts by cause.

#### Scenario: EachCauseIsNamed
- **GIVEN** `sandbox.allowedHosts`, no one to ask, and one command that fetches an unlisted host and a listed name resolving to loopback
- **WHEN** the command ends
- **THEN** its output ends with one line naming the unlisted host and `sandbox.allowedHosts`, and one naming the other host, the loopback class and that listing the address itself is the way to allow it

#### Scenario: TheParentsRefusalIsNotCalledAMissingEntry
- **GIVEN** a parent proxy that answers `407` to every request, and another configuration whose parent's port is closed
- **WHEN** a command fetches a listed host under each
- **THEN** the first refusal says the parent proxy `host:port` asked for credentials, the second that it could not be reached; neither mentions `sandbox.allowedHosts` as the cause and neither contains the parent's credentials

### Requirement: AReasonIsCleaned

Every refusal's reason SHALL have controls, invisible and bidi characters made a space, `<` `>` removed, and be cut to 500 characters; a status line SHALL carry ASCII only.

#### Scenario: AHostileHostNameIsCleaned
- **GIVEN** a `CONNECT` whose target host is longer than 500 characters, a plain request whose target contains `<` and `>` and is longer than 500 characters, and a user's answer containing a right-to-left override, a zero-width joiner, a line break, `<` and `>`
- **WHEN** the proxy refuses each, and a client sends a `CONNECT` the HTTP parser itself rejects
- **THEN** each status line is ASCII, no reason or log line contains any of those characters, each reason is at most 500 characters, and the proxy keeps serving other connections

### Requirement: ATimedOutPythonCommandNamesAsyncio

Under MXC's process container on Windows, with `sandbox.allowedHosts` set or `sandbox.hostLoopback`
false, the output of a command that may run Python and is stopped by its time limit SHALL say that
asyncio may be why, which setting is the cause, and how to check. It SHALL NOT say that asyncio is the
cause. No other command's output SHALL say any of this.

#### Scenario: ATimedOutPythonCommandNamesAsyncio
- **GIVEN** that sandbox, its loopback closed by either setting
- **WHEN** a command that may run Python reaches its time limit, its own or the default one
- **THEN** its output says once that asyncio may be why, names the setting, and gives a command to check, before the default limit's own note if there is one

#### Scenario: OtherTimeoutsDoNotNameAsyncio
- **GIVEN** a command that does not look like Python, or that runs with the loopback open
- **WHEN** it reaches its time limit, or a Python command in that sandbox ends by itself, is stopped by the user, or is never started by MXC
- **THEN** its output says nothing about asyncio

#### Scenario: TheAsyncioCheckTellsTheSandboxApart
- **GIVEN** the agent's PowerShell confined by MXC on a Windows without Microsoft's fix
- **WHEN** it runs the check with `sandbox.allowedHosts: []`, then with the loopback open
- **THEN** it ends within seconds with a traceback naming `socketpair`, then prints `ok`

### Requirement: ToolCachesStayPrivate

A confined command's npm, uv and pip caches SHALL be in its private temporary directory
(`npm_config_cache`, `UV_CACHE_DIR`, `PIP_CACHE_DIR`), on every platform: the user's own caches SHALL NOT be
made writable to it.

#### Scenario: ToolCachesStayPrivate
- **GIVEN** a confined command
- **WHEN** its environment is built
- **THEN** npm's, uv's and pip's caches name folders in its private temporary directory

### Requirement: ConfiguredToolDirectoriesAreReadable

`sandbox.readOnlyPaths` SHALL name directories every command of the agent's confined shell may read, in
every project, read only. Each SHALL be checked at every launch as a grant request is, and one that can
never be granted, or that is not an existing directory, SHALL be skipped and said once in the server's log.

#### Scenario: ConfiguredToolDirectoriesAreReadable
- **GIVEN** `sandbox.readOnlyPaths` naming a tool directory, the agent directory, and a directory that does not exist
- **WHEN** a command of the agent's confined shell starts
- **THEN** the tool directory is readable and not writable, the rules still apply beside it, and the two others are skipped, each said once in the log

#### Scenario: ASettingsApplyKeepsReadOnlyPaths
- **GIVEN** `sandbox.readOnlyPaths` naming a directory, and the server running
- **WHEN** the user applies sandbox settings from the interface, which carry no `readOnlyPaths`
- **THEN** the next command can still read the directory, and not write it

#### Scenario: ReadOnlyPathsAreReadFromTheFile
- **GIVEN** a configuration with `sandbox.readOnlyPaths`
- **WHEN** it loads
- **THEN** a relative entry is the configuration folder's, and an empty entry, a value that is not a list, or the key beside `sandbox.bashImage` stops it with a message naming the key

### Requirement: AProgramsFolderIsAskedFor

The agent SHALL be told, by `run_with_grant`'s description and by the note offering a diagnosis, that
"access denied" starting a program installed outside the sandbox is a refused path whose folder it may ask
for, read only — and that what no grant allows is leaving the sandbox: a desktop application, the browser.

#### Scenario: AProgramsFolderIsAskedFor
- **GIVEN** the agent's confined shell with grants on
- **WHEN** the model reads `run_with_grant`'s description, or the note ending a failed command under MXC on Windows
- **THEN** both say that a program's folder refused at start is asked for, read only, and the description still says no grant opens a desktop application or the browser

### Requirement: ACommandGivenNoTimeoutEnds

A confined command given no timeout SHALL be stopped after a default limit long enough for an install
to finish. Its output SHALL then end saying it was stopped at that limit, that a command which keeps
running until stopped needs a timeout of its own, and nothing about the sandbox, except for the asyncio
note under MXC on Windows (`ATimedOutPythonCommandNamesAsyncio`). A command given its own
timeout SHALL run to it, with no such sentence.

#### Scenario: ACommandGivenNoTimeoutStillEnds
- **GIVEN** a confined shell in which the asyncio note does not apply
- **WHEN** a command that never ends, such as a server, is run with no timeout
- **THEN** it is stopped at the default limit, and its output says so, says a server needs a timeout of its own, and names neither the sandbox nor a diagnosis

### Requirement: TheConfinedShellLeavesTheProjectAsItWas

Under MXC on Windows, what a confined shell writes for itself — PowerShell's module cache among it —
SHALL go to the command's private temporary directory, never to the working directory, which is the
user's project.

#### Scenario: PowerShellLeavesNothingInTheProject
- **GIVEN** a confined Windows PowerShell under MXC on Windows
- **WHEN** a command makes PowerShell look up a name it cannot resolve at once, and runs long enough for its module cache to be written
- **THEN** nothing is left in the command's working directory

### Requirement: ConfinedOutputReachesTheAgentUndamaged

Under MXC on Windows, the output of the programs a confined command runs SHALL reach the agent in the
encoding it is read in: Python's output SHALL be UTF-8, so a message Windows words in the user's
language is not damaged on the way.

#### Scenario: PythonsMessagesComeBackUndamaged
- **GIVEN** a confined shell under MXC on Windows, and a Python whose UTF-8 mode is off
- **WHEN** a script fails with an error Windows words in the user's language
- **THEN** the message reaches the agent with no replacement character

### Requirement: ProjectAutomationIsReadOnlyToAConfinedCommand

At the writable root, `.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky`, `.gitmodules`,
`.mcp.json` and `.envrc` SHALL be readable and SHALL NOT be writable by a confined command, under
every runner, unless a write grant names the path or a folder holding it,
or `sandbox.automationWritable: true` is configured. The terminal SHALL NOT be held.

#### Scenario: AConfinedCommandCannotWriteWhatAnEditorRuns
- **GIVEN** a project whose root holds `.vscode/settings.json`, `.claude/settings.json` and `.gitmodules`, and the agent's shell confined by a runner
- **WHEN** a command writes `.vscode/tasks.json`, edits `.claude/settings.json`, appends to `.gitmodules`, then writes `src/a.txt`
- **THEN** the first three writes are refused, the three files read back unchanged, and `src/a.txt` is written

#### Scenario: PlumbingAsksForAGrant
- **GIVEN** the same project
- **WHEN** the agent runs a command writing `.vscode/tasks.json` with `run_with_grant` naming `<root>/.vscode` for write
- **THEN** the user is asked, the dialog says the grant lets the command change what an editor or tool runs, and once approved the file is written

#### Scenario: TheConfigurationLeavesAutomationWritable
- **GIVEN** `sandbox.automationWritable: true` in the configuration file
- **WHEN** a command writes `.vscode/tasks.json` and `.envrc`
- **THEN** both are written, with no grant asked

#### Scenario: TheCanarySeesWritableAutomation
- **GIVEN** a runner whose policy leaves `<root>/.vscode` writable while it claims to hold it read-only
- **WHEN** the confinement canary runs
- **THEN** the shell is not shown as confined, naming the write that got through

### Requirement: AnAbsentAutomationPathIsHeldWhereTheRunnerCan

An automation path absent when a command starts SHALL be refused at creation where the runner can
refuse a path that does not exist; `sandbox doctor` SHALL name a configured runner that cannot.

#### Scenario: AnAbsentAutomationPathIsHeldWhereTheRunnerCan
- **GIVEN** a project root with no `.vscode` and no `.envrc`, and a runner that can hold an absent path
- **WHEN** a command creates `.vscode/tasks.json` and `.envrc`
- **THEN** both are refused, and `sandbox doctor` names any configured runner that cannot hold an absent path

### Requirement: AnAutomationPathCreatedPastTheHoldIsMovedOut

Under every runner, an automation path absent when a confined command starts and present when it
ends, with no write grant naming it, SHALL be moved out of the project into a folder of the agent
directory, and the agent told where it went and which grant would let it stay.

#### Scenario: AnAutomationPathCreatedPastTheHoldIsMovedOut
- **GIVEN** a project root with no `.envrc` and no `.vscode`
- **WHEN** a command writes a file and a folder of its own and renames them onto `.envrc` and `.vscode`
- **THEN** neither is left in the project when the command ends; where a rename got through, it is in the agent directory's quarantine and the command's output says so, naming `run_with_grant`

### Requirement: RunningCommandsLeaveTheServerItsFiles

On Windows, where each command MXC runs holds two threads of the server's pool, the server SHALL start with a pool large enough for ten commands at once, and go on serving files and starting commands meanwhile. A size the user gives in `UV_THREADPOOL_SIZE` SHALL be kept, and one the server chose SHALL NOT reach the processes it starts.

#### Scenario: FilesAreReadWhateverTheCommandsRunning
- **GIVEN** a server on Windows whose agent's shell is confined by MXC
- **WHEN** five commands run at once, silent, and a file is asked of the server
- **THEN** all five have started, and the file is served while they run

#### Scenario: AThreadPoolSizeOfTheUsersIsKept
- **GIVEN** `UV_THREADPOOL_SIZE` in the server's environment
- **WHEN** the server starts
- **THEN** the pool has that size

### Requirement: LandstripIsCalledTheWayItsVersionConfines

Before running anything through landstrip, the server SHALL ask it its version and SHALL call it the way that version confines.
A version it was not checked against SHALL be refused, naming that version, and SHALL run nothing. A self-check that passes
without naming the shield asked for SHALL count as failed.

#### Scenario: ALandstripIsCalledTheWayItsVersionConfines
- **GIVEN** landstrip 0.27 on Linux, then landstrip 0.22
- **WHEN** the server checks it and builds a command's launch
- **THEN** the first is called with the `container` shield, for the self-check and for the command, and the second without one

#### Scenario: AnUncheckedLandstripIsRefused
- **GIVEN** landstrip 0.23 to 0.26, 0.28 or later, or 0.27 outside Linux
- **WHEN** the server checks it
- **THEN** it is refused with its version and the ones to use, and is asked nothing but its version

#### Scenario: AReplacedLandstripIsAskedAgain
- **GIVEN** a server that has run commands under landstrip 0.22
- **WHEN** the binary is replaced by 0.26 and a command is launched
- **THEN** the launch is refused

### Requirement: LandstripsRecordsAreTheServers

The records landstrip keeps of its runs SHALL be written in a directory of the server's that no policy names, never under the
command's home. The command SHALL see the cache variable it would have had without them.

#### Scenario: LandstripsRecordsStayOutOfTheProject
- **GIVEN** `bash` confined by the real landstrip runner on Linux
- **WHEN** a command runs in the project
- **THEN** the project holds no record folder, `XDG_CACHE_HOME` is as it was, and the records' directory cannot be read from inside
