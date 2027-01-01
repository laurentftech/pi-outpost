# extension-apps Specification

## Purpose
Lets an extension draw its own interactive page in the conversation and talk with it, while that page reaches neither the application, its token nor the network.

## Requirements

### Requirement: AnExtensionRegistersAnApp

The system SHALL let an extension register, on pi's event bus, an app made of an identifier, a page and a
handler, in the embedded runtime and in a supervised `pi --mode rpc` alike.

#### Scenario: AMalformedRegistrationIsRefused

- **WHEN** an extension registers an app whose identifier or page is malformed
- **THEN** the registration is answered with the reason
- **AND** no app is registered

#### Scenario: AnRpcExtensionAnswersUnchanged

- **WHEN** the same extension is loaded by a `pi --mode rpc` child
- **THEN** its page, calls, failures and pushes work as in the embedded runtime

#### Scenario: ASessionReplacedInTheChildConnectsAgain

- **WHEN** the child replaces its session and loads its extensions again
- **THEN** new requests reach the new extensions
- **AND** a call the old ones had not answered is refused

#### Scenario: OnlyTheChildMayConnect

- **WHEN** another local process connects to the relay without its token
- **THEN** the connection is closed and answers no request

#### Scenario: TheRelayTokenLeavesTheEnvironment

- **WHEN** the child has loaded the relay
- **THEN** the token is no longer in the environment its commands inherit

### Requirement: AToolResultOpensAnApp

A successful tool result that names an app SHALL be drawn as that app's page in its card, live and replayed, the raw output
remaining reachable.

#### Scenario: AnAppIsDrawnInTheConversation

- **WHEN** a tool result names a registered app
- **THEN** its page is drawn in the call's card with the app's data

#### Scenario: AResultOnlyNamesAnApp

- **WHEN** a tool result carries markup beside the app's name
- **THEN** the markup is dropped, and only the registered page can run

#### Scenario: AnAppNobodyProvidesSaysSo

- **WHEN** the app's extension is not loaded
- **THEN** the card says the view is not available and shows the tool's text

#### Scenario: AReopenedConversationDrawsTheAppAgain

- **WHEN** the reader reloads a conversation holding an app
- **THEN** the page is drawn again and answers

#### Scenario: FoldingKeepsThePage

- **WHEN** the reader folds and opens the card
- **THEN** the page is as they left it

### Requirement: ThePageAndItsExtensionTalk

The page SHALL be able to call its extension's handler, with names and data pi-outpost does not interpret, without a turn
of the agent, and the extension SHALL be able to push data to its open pages.

#### Scenario: APageCallsItsExtension

- **WHEN** the page calls a name with arguments
- **THEN** the handler receives them with the tool call's identifier
- **AND** its answer reaches that page

#### Scenario: AFailingCallSaysWhy

- **WHEN** the handler throws
- **THEN** the page receives the failure and its message

#### Scenario: ACallThatNeverEndsIsGivenUp

- **WHEN** the handler does not answer within the limit
- **THEN** the page receives a failure
- **AND** the handler's signal is aborted

#### Scenario: TheExtensionPushesData

- **WHEN** the extension pushes data
- **THEN** every open page of the app receives it, or only the one it names

#### Scenario: TheAgentSeesWhatThePageDecided

- **WHEN** the reader applies a choice in the page
- **THEN** the extension's next tool call uses it

#### Scenario: AnAppMayKeepItsStateInTheSession

- **WHEN** an extension records its app's state in the session
- **THEN** the session reopens with it

#### Scenario: AnMcpAppsPageConnects

- **WHEN** a page uses the MCP Apps SDK's client
- **THEN** it connects, and receives the theme and the result's data

### Requirement: ThePageIsContained

The page SHALL run where it reaches neither the application, its storage and token, nor the network, and SHALL NOT send a
message for the user.

#### Scenario: ThePageReachesNothingElse

- **WHEN** a page reads the application's storage or fetches an address
- **THEN** both are refused

#### Scenario: APageThatLeavesItsFrameIsClosed

- **WHEN** a page navigates its frame elsewhere
- **THEN** the frame is removed and its line to the extension closed
- **AND** the tool's text is shown

#### Scenario: AMethodNotOfferedIsRefused

- **WHEN** a page asks the host for anything else, such as a resource
- **THEN** it is answered that the method is not available

#### Scenario: ThePageProposesTextForTheDraft

- **WHEN** a page sends a message for the conversation
- **THEN** its text is added after the composer's draft
- **AND** nothing is sent
