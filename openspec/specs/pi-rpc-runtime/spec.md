# pi-rpc-runtime Specification

## Purpose

Lets pi-outpost run Pi as a supervised RPC child process while preserving the browser-facing agent
experience and making process failures explicit to the operator.

## Requirements

### Requirement: SupervisedPiRpcRuntime

When RPC runtime mode is selected, the system SHALL start the configured Pi executable in RPC mode
with the configured working, agent, and session directories. It SHALL exchange strict LF-delimited
JSON records over the child process's standard input and output, preserve request correlation, and
translate supported Pi responses and events into the existing web-agent state and messages.

The system SHALL obtain Pi state and history before announcing a usable session to web clients, so
a client connecting immediately after startup receives an accurate snapshot rather than a partly
initialized conversation.

#### Scenario: RpcRuntimeStarts
- **GIVEN** a configured executable that starts Pi RPC successfully
- **WHEN** pi-outpost starts in RPC mode
- **THEN** it exposes the active Pi session and model state through the existing web connection

#### Scenario: RpcRecordContainsUnicodeSeparators
- **GIVEN** a valid RPC JSON record containing a Unicode line-separator character in content
- **WHEN** the process output is consumed
- **THEN** it is handled as one record and not split before its LF delimiter

#### Scenario: RpcStartupFailure
- **WHEN** the configured executable cannot be started or Pi rejects RPC initialization
- **THEN** pi-outpost reports an actionable startup failure and does not silently run the embedded runtime

### Requirement: RpcRuntimePreservesCoreAgentInteraction

The RPC runtime SHALL support prompts with image attachments, abort, steering, model selection,
thinking-level selection, manual compaction, session creation and switching, session naming,
conversation-tree navigation and forking whenever Pi RPC exposes the corresponding command. It
SHALL relay assistant, tool, queue, compaction, usage, and extension-UI events to the browser using
the existing observable semantics.

An RPC command rejected before acceptance SHALL be reported to the initiating web client. A failure
after a prompt has been accepted SHALL remain visible through the streamed event or conversation
state; it SHALL not cause a second synthetic prompt acceptance result.

#### Scenario: PromptStreamsThroughRpc
- **WHEN** a client sends a prompt while the RPC runtime is idle
- **THEN** Pi receives the prompt and the client observes its streamed assistant and tool activity

#### Scenario: PromptSteersThroughRpc
- **GIVEN** Pi is streaming a turn
- **WHEN** a client sends a new prompt
- **THEN** the runtime sends a steering request and the queued instruction is visible to clients

#### Scenario: ExtensionDialogRoundTrip
- **WHEN** an extension running in Pi RPC asks a dialog question
- **THEN** the browser receives the existing extension-UI request and its answer is correlated back to Pi

#### Scenario: SessionSwitchSynchronizesState
- **WHEN** a client switches to an allowed session through the web UI
- **THEN** Pi switches that session and clients receive the resulting session snapshot and tree

### Requirement: RpcProcessFailureIsContained

The system SHALL treat an unexpected RPC process exit, malformed record, or broken standard stream
as an agent-runtime failure. It SHALL stop accepting commands that require the unavailable runtime,
notify connected clients of the failure, and expose unhealthy readiness. It MUST NOT restart Pi or
replay a command automatically, because a tool invocation or prompt may have had side effects.

On orderly pi-outpost shutdown, the system SHALL request child-process termination and wait for it
for a bounded period before forcefully terminating only that configured child process.

#### Scenario: UnexpectedChildExit
- **GIVEN** a running RPC runtime
- **WHEN** its Pi child exits unexpectedly
- **THEN** connected clients see an agent-runtime error and later prompts are refused rather than lost

#### Scenario: MalformedRpcRecord
- **WHEN** Pi emits a record that is not valid JSON or violates the expected RPC shape
- **THEN** the runtime fails closed, reports the protocol failure, and sends no guessed conversation event

#### Scenario: ShutdownTerminatesChild
- **GIVEN** pi-outpost owns a running Pi RPC child
- **WHEN** pi-outpost shuts down
- **THEN** it terminates that child without terminating unrelated processes

### Requirement: TheReportedThinkingLevelFollowsTheChild

The RPC runtime SHALL report the thinking level the child actually holds, including
after a model change the child clamped on its own.

The dialect pushes no thinking-level record, so a level the runtime did not set is
invisible until it is asked for: the runtime SHALL re-read the child's state after a
`set_model`, alongside the accepted levels it already refreshes there.

#### Scenario: AClampedLevelIsReReadAfterAModelChange
- **GIVEN** a child on `high` and a model change to one that accepts only `off`
- **WHEN** the runtime changes the model
- **THEN** its snapshot reports `off`, the level the child clamped to

### Requirement: AModelKeepsItsReportedCapabilitiesAcrossASelection

The RPC runtime SHALL report a model's `reasoning` capability after a selection even where
the child's `set_model` answer does not repeat it, taking it from the catalog it already
holds.

Whether a model reasons decides whether a thinking control exists at all. It is a property
of the model, not of the answer to one command, and a dialect that answers `set_model`
with nothing SHALL NOT cost a reasoning model its control.

#### Scenario: ASilentSetModelAnswerKeepsTheCatalogsCapability
- **GIVEN** a catalog listing a model as reasoning, and a child answering `set_model` with no model
- **WHEN** the runtime changes to that model
- **THEN** it still reports the model as reasoning

### Requirement: PrimeAgentRunsOverRpc

The RPC runtime SHALL start against a Pi-derived agent that exposes neither `get_tree` nor
`get_branch_messages` but answers `get_fork_messages`, projecting those entries as one linear active
branch and forking with `fork`. When none of the three exists, startup SHALL fail closed.

In a dialect whose `agent_end` is terminal, a turn SHALL remain running while the child retries
after that `agent_end`, and SHALL end when the child reports the retry cancelled. The child's queue
SHALL be shown whether it is reported as `queue_update` or `session_action_update`.

A prompt that Prime Agent refuses because an abort suspended its queued input SHALL be resent once
with `streamingBehavior`, which Prime Agent 0.9.7 requires to resume; any other refusal SHALL be
reported unchanged.

The agent directory SHALL reach an agent started through a `.sh` launcher under the variable its
own name derives.

#### Scenario: PrimeAgentStartsWithoutATree
- **GIVEN** a child without `get_tree` or `get_branch_messages` that answers `get_fork_messages`
- **WHEN** pi-outpost starts in RPC mode
- **THEN** the runtime is ready with those entries as its active branch, and a fork is sent as `fork`

#### Scenario: NoActiveBranchSourceFailsClosed
- **GIVEN** a child answering none of `get_tree`, `get_branch_messages` and `get_fork_messages`
- **WHEN** pi-outpost starts in RPC mode
- **THEN** startup fails, naming the missing command

#### Scenario: ARetryKeepsTheTurnRunning
- **GIVEN** a Prime Agent turn whose attempt ended with `agent_end` while a prompt was queued
- **WHEN** the child reports `auto_retry_start`
- **THEN** clients see the turn running again with the child's queue, and a new prompt is sent as a steer

#### Scenario: ACancelledRetryEndsTheTurn
- **GIVEN** a Prime Agent turn reopened by a retry
- **WHEN** the user aborts and the child reports `auto_retry_end` with `success: false` and no `agent_end`
- **THEN** the turn ends

#### Scenario: APromptAfterAnAbortResumesThePrimeQueue
- **GIVEN** a Prime Agent session whose queued input an abort has suspended
- **WHEN** the user sends a message and the plain `prompt` is refused as suspended
- **THEN** the same message is resent once with `streamingBehavior`, accepted, and later prompts go out plain

#### Scenario: OnlyTheSuspendedRefusalIsResent
- **GIVEN** a child that refuses a `prompt` for any other reason
- **WHEN** the user sends a message
- **THEN** the refusal is reported and the prompt is not resent

#### Scenario: ASourceLauncherReceivesTheAgentDirectory
- **GIVEN** the executable `prime-agent.sh`
- **WHEN** the child's environment is built
- **THEN** it carries `PRIME_AGENT_CODING_AGENT_DIR` as well as `PI_CODING_AGENT_DIR`

### Requirement: AnOmpTurnEndsWhenItsSessionSettles

A child that answers `get_tree`, and so is driven as Pi, SHALL have a running turn ended by
`session_settled` as it is by `agent_settled`, exactly once. A current oh-my-pi names that moment
`session_settled` and never sends `agent_settled`; without this, its turns never end in the
interface.

#### Scenario: ATreeServingOmpEndsItsTurnWhenTheSessionSettles
- **GIVEN** a child that answers `get_tree` and ends a prompt with `agent_end`, `prompt_result` and `session_settled`, and no `agent_settled`
- **WHEN** a prompt runs
- **THEN** the turn ends, the runtime reports it is no longer streaming, and the turn ends only once
