# Spec Delta

## ADDED Requirements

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
