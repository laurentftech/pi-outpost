# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
