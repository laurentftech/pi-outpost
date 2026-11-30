# Spec Delta

## ADDED Requirements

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
