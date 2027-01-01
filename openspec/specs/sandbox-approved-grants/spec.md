# sandbox-approved-grants Specification

## Purpose
Lets the user widen the agent's confined shell, for one command or for one session, by approving in the
interface a narrow grant (a host a running command connects to, or a directory the agent asks for)
without editing the configuration and without ever opening what confinement exists to protect.

## Requirements

### Requirement: AConnectionToAnUnlistedHostWaitsForTheUser

Under `sandbox.allowedHosts`, on a runner that takes host questions, and with `sandbox.grants` not
`"never"`, a connection from the agent's shell to a host the list does not name SHALL wait while the
user is asked, showing the host and the running command. Allowed, it SHALL go through, and so SHALL
every later connection of that command to that host. The agent SHALL play no part in the question.

#### Scenario: AConnectionToAnUnlistedHostWaitsForTheUser
- **GIVEN** a confined shell whose `sandbox.allowedHosts` does not list `example.com`
- **WHEN** a command fetches `https://example.com/`, and the user allows it for this command while the connection waits
- **THEN** the fetch succeeds, the host was asked about once however many connections the command opened, and the command's output ends with a note that the user allowed `example.com` for this command

#### Scenario: ARefusedConnectionFailsAndSaysWhy
- **GIVEN** the same shell
- **WHEN** a command fetches `https://example.com/` and the user refuses
- **THEN** the connection is refused with a response naming the user's refusal, and the command's output ends with a note saying so and not to retry it for this request

#### Scenario: ACommandThatNeverConnectsAsksNothing
- **GIVEN** the same shell
- **WHEN** a command hands a URL to the desktop instead of connecting (`Start-Process 'https://example.com'`)
- **THEN** nobody is asked, and the command stays refused by the sandbox

### Requirement: AConfinedShellMayRequestADirectory

When the agent's shell is confined by a runner and `sandbox.grants` is not `"never"`, the agent SHALL be
offered a tool that runs one command with one or more directories beyond the sandbox, each read or
read-write, and a reason. The tool SHALL NOT take hosts. Without a runner, with bash handed to an
extension, or with `sandbox.grants: "never"`, the tool SHALL NOT be offered.

#### Scenario: TheToolComesWithAConfinedShell
- **GIVEN** `sandbox.bashRunner` set, `allowBash` on, and `sandbox.grants` absent
- **WHEN** a session starts
- **THEN** the agent is offered the grant tool beside its confined shell tool, and its description says that the user must approve each grant

#### Scenario: NoRunnerNoGrantTool
- **GIVEN** no `sandbox.bashRunner`, or `sandbox.bashFrom` set, or `sandbox.grants: "never"`
- **WHEN** a session starts
- **THEN** the grant tool is not offered

### Requirement: OnlyTheUserGrants

A grant SHALL take effect only once a user approves it in the interface. The interface SHALL show the
command, every host and directory with its access, and, for a directory, the agent's reason. It SHALL
offer allow for this command, allow for this session, and refuse. A refusal, a dismissal, an aborted
turn, five minutes without an answer, or no client in time SHALL each refuse, and the result SHALL
say which.

#### Scenario: AnApprovedCommandRuns
- **GIVEN** a confined shell and a directory beside the root
- **WHEN** the agent requests to run a command writing in that directory with a write grant, and the user clicks allow once
- **THEN** the command runs with the directory writable, and its result records the grant

#### Scenario: ARefusedRequestRunsNothing
- **GIVEN** the same request
- **WHEN** the user clicks refuse
- **THEN** the command does not run, and the tool result says the user refused

#### Scenario: NoAnswerIsARefusal
- **GIVEN** a pending grant request
- **WHEN** five minutes pass without an answer, or the user aborts the turn
- **THEN** the request is refused, nothing it asked for is granted, and the dialog closes in every client

#### Scenario: NobodyToAskIsARefusal
- **GIVEN** no client connected to the workspace
- **WHEN** grants are asked for and no client connects within the grace
- **THEN** each is refused, saying that no one was there to approve it, and later ones are refused at once until a client connects

#### Scenario: TheFirstAnswerWins
- **GIVEN** two clients showing the same pending request
- **WHEN** one approves and the other then refuses
- **THEN** the first answer decides, and the dialog closes in both

### Requirement: AOnceGrantIsBoundToItsCommand

A grant allowed for one command SHALL apply to that command's launch only, and to no other command,
including an identical command the agent runs afterwards.

#### Scenario: TheNextCommandIsConfinedAsBefore
- **GIVEN** a command that ran with a directory or a host allowed for it alone
- **WHEN** the agent then runs the same command again with its ordinary shell tool
- **THEN** the directory is out of reach and the host is asked about again, as before the grant

### Requirement: ASessionGrantLastsForTheSessionOnly

A session grant SHALL apply to the command it was asked for and to every later command of the agent's
shell in the same session. It SHALL end when that session ends or is replaced, when the project's
sandbox settings change, or when the server restarts. It SHALL never be written to the configuration or
to the project's settings.

#### Scenario: LaterCommandsKeepTheSessionGrant
- **GIVEN** a session grant of read-write access to a directory beside the root, or of a host
- **WHEN** the agent later writes in that directory, or connects to that host, with its ordinary shell tool
- **THEN** it succeeds without asking

#### Scenario: ANewSessionStartsWithoutGrants
- **GIVEN** a session grant in one session
- **WHEN** the user starts a new session, switches to another one, applies a sandbox settings change, or restarts the server
- **THEN** the grant no longer applies, and the configuration file and project settings are unchanged

### Requirement: SomeTargetsCanNeverBeGranted

The server SHALL refuse, before asking anyone, a directory that is, holds or lies inside the agent
directory or the configuration file, that is or lies inside a `.pi` directory, or that is a drive's root
or the home directory itself. A directory the sandbox already gives SHALL NOT be refused for holding a
protected target: a grant adds nothing to it, and the request runs as without one. It SHALL refuse a
connection to a host given as an IP literal or a loopback name without asking. The check SHALL resolve
symlinks first, and the refusal SHALL name the target and why.

#### Scenario: TheAgentDirectoryIsNeverGranted
- **GIVEN** a confined shell
- **WHEN** the agent requests read access to the agent directory, to a directory holding it, or to a symlink pointing into it
- **THEN** the request is refused without a dialog, naming the target and why

#### Scenario: BroadOrLocalTargetsAreRefused
- **GIVEN** a confined shell
- **WHEN** the agent requests the home directory itself, a drive's root or a `.pi` directory, or a command connects to `127.0.0.1` or `localhost`
- **THEN** each is refused without a dialog, naming the target and why

#### Scenario: AskingForWhatTheSandboxGivesRunsWithoutAGrant
- **GIVEN** a project whose root holds its configuration file, as `pi-outpost init` writes it
- **WHEN** the agent requests read or write access to the project's root
- **THEN** nothing is granted and nothing is refused: the sandbox gives it already
- **AND** a request for the configuration file itself, or for a folder above the root holding it, is still refused

### Requirement: EachRunnerAppliesAGrantOrSaysItCannot

A directory grant SHALL be applied by every runner that confines the agent's shell, except bash in a WSLC
container, where the request SHALL be refused naming that reason. Hosts SHALL be asked about only on a
runner where a command is shown to reach no other command's proxy: MXC on Windows, Linux and macOS,
Seatbelt, and landstrip on Linux. Elsewhere, and without `sandbox.allowedHosts`, nobody SHALL be asked
about a host.

#### Scenario: ADirectoryBesideTheRootIsWritableUnderEachRunner
- **GIVEN** a runner among landstrip, MXC (Windows, Linux, macOS) and Seatbelt, and a directory beside the root
- **WHEN** a command writes in it with an approved read-write grant
- **THEN** the write succeeds, and the same command without the grant is refused

#### Scenario: AReadGrantDoesNotWrite
- **GIVEN** an approved read grant of a directory beside the root
- **WHEN** the command reads a file there and then tries to write one
- **THEN** the read succeeds and the write is refused

#### Scenario: WslcRefusesADirectoryGrant
- **GIVEN** bash in a WSLC container (`sandbox.bashImage`)
- **WHEN** the agent requests a directory grant
- **THEN** it is refused without a dialog, saying that the container's mounts are fixed when it starts

#### Scenario: AnUnprovenRunnerAsksNothingAboutHosts
- **GIVEN** `sandbox.allowedHosts` under a runner not shown to keep a command off other commands' proxies
- **WHEN** a command connects to a host the list does not name
- **THEN** it is refused at once, nobody is asked, and the note says to add the host to the list

#### Scenario: APosixRunnerAsksAboutAnUnlistedHost
- **GIVEN** `sandbox.allowedHosts` under MXC on Linux, MXC on macOS, Seatbelt or landstrip on Linux, with someone to ask
- **WHEN** a command connects twice to a host the list does not name and the user allows it for this command
- **THEN** both connections succeed, the user was asked once, and the output ends with a note that the user allowed the host for this command

#### Scenario: APosixRunnerAppliesARefusal
- **GIVEN** the same shell
- **WHEN** a command connects to a host the list does not name and the user refuses
- **THEN** the connection fails, and the output ends with a note saying the user refused the host and not to retry it

#### Scenario: AnotherCommandsProxyIsNoWayOut
- **GIVEN** a command confined under MXC on Linux, MXC on macOS, Seatbelt or landstrip on Linux with a proxy of its own
- **WHEN** it connects to another command's proxy by its port
- **THEN** the connection does not reach that proxy

### Requirement: AGrantDoesNotWidenOtherCommands

Each command of the agent's shell SHALL have a proxy of its own when hosts may be asked about, so that a
host allowed for one command, or for one session, is never reachable from another command, session,
project, or the terminal panel, including those sharing its host list.

#### Scenario: AnotherProjectKeepsItsList
- **GIVEN** two projects with the same `sandbox.allowedHosts`, and a session grant of `example.com` in the first
- **WHEN** a command in the second project connects to `example.com`
- **THEN** it is asked about, or refused, there, as if no grant existed, and a command cannot reach another command's proxy

### Requirement: GrantsAreAudited

The server SHALL log every grant request with its outcome, command, targets, scope and reason. A command
run with a grant, or whose connections were asked about, SHALL say so in its result.

#### Scenario: AGrantLeavesATrace
- **GIVEN** a grant request, by the agent or by a connection
- **WHEN** it is approved, refused, or expires
- **THEN** the server log has one line naming the outcome, the command, each target, the scope and the reason, and the command's result names the grant or the answer about each host

### Requirement: TheBadgeShowsActiveSessionGrants

While session grants are active, the shell's confinement badge SHALL say how many there are and its
description SHALL list each one. The canary's verdict SHALL stay as it was observed, and the badge SHALL
return to its plain form when the grants end.

#### Scenario: TheLockNamesItsGrants
- **GIVEN** a verified shell and one session grant of `example.com`
- **WHEN** the interface shows the shell's badge
- **THEN** it reads as confined with one grant, and its description lists `example.com` for this session alongside the canary's refusals

#### Scenario: TheLockReturnsWhenGrantsEnd
- **GIVEN** the same badge
- **WHEN** the user starts a new session
- **THEN** the badge reads as confined, without grants

### Requirement: ACommandMayRunOutsideTheSandbox

Where the agent's shell is confined and grants are on, the agent SHALL be able to ask for one command
to run outside the sandbox, with a reason. Approved, the command SHALL run once, by the user's shell
with no sandbox; the interface SHALL say it runs with the user's full rights.

#### Scenario: ACommandRunsOutsideOnceApproved
- **GIVEN** a confined shell that cannot write outside its root
- **WHEN** the agent asks to run a command writing a file outside the root, and the user approves it once
- **THEN** the file is written, and the same command asked again is asked about again

### Requirement: NothingRunsOutsideWithoutTheUser

A command outside the sandbox SHALL NOT run when the user refuses it, nobody answers in time, or nobody
is connected to answer; the agent SHALL be told not to ask again within the same request.

#### Scenario: NothingRunsWithoutTheUser
- **GIVEN** a request to run a command outside the sandbox
- **WHEN** the user refuses it, or nobody is connected to answer
- **THEN** the command does not run, and the agent is told not to ask again in this request

### Requirement: TheToolCanBeTurnedOff

`sandbox.outsideCommands: "never"` or `sandbox.grants: "never"` SHALL remove the tool.

#### Scenario: TheSettingRemovesTheTool
- **WHEN** `sandbox.outsideCommands` or `sandbox.grants` is `"never"`
- **THEN** the agent is not offered the tool

### Requirement: ARuleCoversASimpleCommandOnly

An "always" answer SHALL make a durable rule of the project on the prefix the agent proposed; a later
command starting with that prefix SHALL then run outside the sandbox without asking, until the rule is
revoked. A rule SHALL match only a command with no shell syntax (`;`, `|`, `&`, `<`, `>`, `$`,
backtick, quotes, parentheses, braces, line break).

#### Scenario: ARuleRunsTheNextPushWithoutAsking
- **GIVEN** the user answered "always" for the prefix `git push`
- **WHEN** the agent asks to run `git push origin main` outside the sandbox
- **THEN** it runs without a question, and once the rule is revoked it is asked about again

#### Scenario: AChainedCommandIsAskedAbout
- **GIVEN** a rule allowing `git push`
- **WHEN** the agent asks to run `git push; rm -rf build` outside the sandbox
- **THEN** the user is asked, and no "always" is offered for it

### Requirement: OnlyANarrowPrefixIsOffered

An "always" answer SHALL be offered only for a prefix of at least two words, not starting with an
interpreter, that begins a command a rule may cover.

#### Scenario: ABroadPrefixIsNotOffered
- **WHEN** the agent proposes the prefix `python` or `git`
- **THEN** the dialog offers no "always" answer

### Requirement: TheRepositoryMetadataIsReadOnlyToAConfinedCommand

Where the writable root holds a `.git`, a command of the agent's confined shell SHALL be able to read it and SHALL NOT be able to write it, under every runner, unless a write grant names it or a folder holding it. A `.git` that does not exist when a command starts SHALL NOT be held for that command. `sandbox.gitWritable: true` in the configuration file SHALL leave it writable. The terminal SHALL NOT be held.

#### Scenario: AConfinedCommandCannotWriteTheRepositoryConfiguration
- **GIVEN** a project that is a git repository, and the agent's shell confined by a runner
- **WHEN** a command writes `.git/config` or a file under `.git/hooks`
- **THEN** the write is refused, and `git status`, `git diff` and `git log` still work

#### Scenario: ACommitAsksForAGrant
- **GIVEN** the same project
- **WHEN** the agent runs `git commit` with `run_with_grant` naming `<root>/.git` for write
- **THEN** the user is asked, the dialog says the grant lets the command change what git runs, and once approved the commit is made

#### Scenario: AMissingGitDirectoryIsNotHeld
- **GIVEN** a writable root that is no git repository
- **WHEN** a command runs `git init`, and another then writes `.git/config`
- **THEN** the first runs and creates the repository, and the second's write is refused

#### Scenario: TheCanarySeesAWritableGitDirectory
- **GIVEN** a runner whose policy leaves `<root>/.git` writable while it claims to hold it read-only
- **WHEN** the confinement canary runs
- **THEN** the shell is not shown as confined, naming the write that got through

### Requirement: ARequestWaitsForAnAbsentClient

With no client connected to its workspace, a request SHALL wait up to 15 seconds for one, once until a
client connects again. A client connecting in time SHALL have the usual time to answer. A refusal for
want of a client SHALL NOT be kept for the rest of the command.

#### Scenario: AClientBackInTimeIsAsked
- **GIVEN** a request asked while no client is connected to the workspace
- **WHEN** a client connects to it within the grace
- **THEN** it is shown the request, has the usual time to answer, and its answer decides

#### Scenario: ARefusalNobodyGaveIsAskedAgain
- **GIVEN** a command whose connection to a host was refused because no client was connected
- **WHEN** the same command connects to that host again
- **THEN** the question is asked again, while an answer the user gave is kept for the command

### Requirement: AQuestionEndsWithWhatAskedIt

A question about a connection SHALL end with its command, and one about a push with its git. The
command's output SHALL name each host it was still waiting on, recorded as refused.

#### Scenario: AQuestionEndsWithItsCommand
- **GIVEN** a running command whose connection waits for the user's answer
- **WHEN** the command ends or is stopped by its time limit
- **THEN** the dialog closes, the output says the command ended while waiting for an answer about that host, and the host is recorded as refused

#### Scenario: APushQuestionEndsWithItsGit
- **GIVEN** two pushes to the same git host, the first waiting for the user's answer
- **WHEN** the second ends, and then the first's git goes away
- **THEN** the first question ends only with its own git, and a later approval lets nothing through

### Requirement: AQuestionNobodyAnsweredIsTold

A question never shown, and one about a connection that nobody answered, SHALL each leave one notice in
its workspace, naming its target, until the user dismisses it. Once its turn is over, a workspace with
a question never shown SHALL show as waiting for the user; that alone SHALL NOT keep it from being
retired.

#### Scenario: AQuestionNobodySawIsTold
- **GIVEN** a question refused because no client was connected to its workspace
- **WHEN** a client later connects to it, after a client on another project saw it as waiting
- **THEN** one notice says what the question was about and that it was not shown, in no other workspace, and it stays across reconnections until dismissed

### Requirement: AnUnansweredHostIsNotAskedAboutAtOnce

A host whose question about a connection expires, or was shown and had waited at least a minute when its command ended,
SHALL be refused without asking for five minutes in that session, the output saying so. Dismissing its
notice or replacing the session SHALL end this. The user's rules SHALL apply first. A refusal, an
aborted turn, and a question never shown SHALL NOT cause it.

#### Scenario: AnUnansweredHostIsQuietForAWhile
- **GIVEN** a question about a host that expired
- **WHEN** a command of the same session connects to that host within five minutes, then one does after
- **THEN** the first is refused without a question, its output saying why, and the second is asked about

#### Scenario: ALongWaitCountsAsUnanswered
- **GIVEN** a command waiting on the user's answer about a host
- **WHEN** it ends after a minute, or before
- **THEN** the host is refused without asking afterwards in the first case only

#### Scenario: DismissingAsksAgain
- **GIVEN** a host refused without asking
- **WHEN** the user dismisses its notice, or the session is replaced
- **THEN** the next connection to it is asked about

### Requirement: AnAnswerNeedsAConnection

The interface SHALL take no answer to a request while disconnected, saying so. A request still pending
once it is connected again SHALL be answerable, even if an answer was given before the connection was lost.

#### Scenario: AnAnswerIsNotLostWithTheConnection
- **GIVEN** a request shown when the connection is lost
- **WHEN** the user tries to answer, then the connection comes back with the request still pending
- **THEN** no answer can be given until then, and the user can answer afterwards

### Requirement: ARefusalHoldsForTheRequest

Once the user refuses a grant, the same grant SHALL NOT be put to the user again while the agent answers
the same message: it SHALL be refused at once, telling the agent not to ask again and to tell the user
what it blocked. A narrower request (reading inside a folder refused for writing) is a question of its
own. A new message from the user is a new request, which may ask again. Every refusal the agent is told
— by the user, by a rule, or for a target never granted — SHALL say not to ask again.

#### Scenario: ARefusalIsNotAskedAgainInTheSameRequest
- **GIVEN** the user refused a grant to write a folder beside the project
- **WHEN** the agent asks the same grant again while answering the same message, then asks to read a folder inside it
- **THEN** the repeat is refused without a dialog, telling the agent not to ask again, and only the narrower read is put to the user

### Requirement: AFileIsGrantedToReadAlone

Wherever the grant tool takes a directory, it SHALL take an existing file, to read. The command SHALL then read that
file and nothing else in its folder, and SHALL NOT write it. A write grant of an existing file the sandbox does not
already let the command write SHALL be refused before anyone is asked, naming the folder to ask for instead. A path
that does not exist SHALL be taken as a directory.

#### Scenario: AFileInTheHomeDirectoryIsGrantedToRead
- **GIVEN** a confined shell and a file directly in the user's home directory, such as an application's log
- **WHEN** the agent requests read access to that file
- **THEN** the request is put to the user, granting that file alone and not the home directory
- **AND** a request for the home directory itself is refused without a dialog, saying to name the file inside it

#### Scenario: AFileIsNeverGrantedForWriting
- **GIVEN** a confined shell and an existing file beside the root
- **WHEN** the agent requests write access to that file
- **THEN** the request is refused without a dialog, saying a file is granted read only and to ask for the folder holding it
- **AND** a file inside the writable zone is not refused, and a path that does not exist is asked for as a directory

#### Scenario: AFileGrantReadsThatFileAlone
- **GIVEN** a runner among landstrip, MXC (Windows, Linux, macOS) and Seatbelt, and a folder beside the root holding two files
- **WHEN** a command runs with an approved read grant of one of them, then the same command runs without it
- **THEN** the first reads the granted file, not its neighbour, writes neither it nor its folder; the second reads neither

### Requirement: AnAlwaysAllowedFileIsGivenWhileItExists

An "always" answer for a file SHALL give it, read only, to every later launch while it exists, and to none once it is gone.

#### Scenario: AnAlwaysAllowedFileReachesLaterLaunches
- **GIVEN** the user answered "always" to a read grant of a file beside the root
- **WHEN** later commands start, then the file is deleted and another starts
- **THEN** the first are given that file to read, and the last is not given it

### Requirement: AHiddenFileInTheHomeDirectoryIsNeverGranted

The server SHALL refuse, before asking anyone and even to read, a hidden file directly in the user's home
directory: those hold the user's credentials and what their shell runs. The check SHALL resolve symlinks first.

#### Scenario: AHiddenFileInTheHomeDirectoryIsNeverGranted
- **GIVEN** a confined shell and a hidden file directly in the user's home directory, such as `.netrc`
- **WHEN** the agent requests read access to it, by its name or through a link pointing at it
- **THEN** the request is refused without a dialog, naming the target and why
