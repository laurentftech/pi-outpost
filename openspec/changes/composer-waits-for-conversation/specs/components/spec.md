# Spec Delta

## MODIFIED Requirements

### Requirement: PromptComposition

`Composer` SHALL present prompt composition from the connection, streaming, command, file-search,
and prefill state supplied by its consumer. It SHALL use the attachment composition utilities to
compose the submitted prompt and identify mentioned workspace paths, and SHALL report user actions
through callbacks rather than communicating with the server directly. The application SHALL offer it
for typing only once the server has sent the conversation of the current connection.

#### Scenario: ComposeConnectedPrompt
- **GIVEN** a connected, non-streaming application with composer input and attachments
- **WHEN** the user submits through `Composer`
- **THEN** the component composes the prompt and reports the submission through its callback

#### Scenario: PresentCommandAndFileChoices
- **GIVEN** command metadata or file-search state supplied to `Composer`
- **WHEN** the corresponding completion interaction is active
- **THEN** the available choices are presented from that supplied state

#### Scenario: ApplyPrefill
- **GIVEN** prefill state supplied to `Composer`
- **WHEN** the component receives that state
- **THEN** the prefill is made available for editing before submission

#### Scenario: NothingIsTypedBeforeTheConversationArrives
- **GIVEN** a connection that is open, whose conversation the server has not sent yet
- **WHEN** the user goes to type a message
- **THEN** the composer is disabled and says it is connecting
- **AND** once the conversation arrives, what is typed stays and is sent
