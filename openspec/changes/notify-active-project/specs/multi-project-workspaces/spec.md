## ADDED Requirements

### Requirement: NotifyForTheWorkspaceInView

When the workspace in view starts waiting for the user or becomes ready for review while the document is not in the foreground, and permission is granted, the client SHALL raise one system notification for it. A page left on screen while another window has the focus is not in the foreground. Attention it already showed in the foreground SHALL NOT be notified afterwards.

#### Scenario: TheOnlyProjectAsksWhileUnattended
- **GIVEN** a single open workspace, in view, and a document that is not in the foreground
- **WHEN** its agent starts waiting for the user
- **THEN** one notification names that workspace and says the agent needs an answer

#### Scenario: AlreadySeenIsNotNotified
- **GIVEN** the workspace in view started waiting while the document was in the foreground
- **WHEN** the document leaves the foreground and workspace activity is reported again
- **THEN** no notification is raised for that same wait
- **AND** a later, new wait raises one

#### Scenario: AnotherWindowInUse
- **GIVEN** the page still on screen, and the user working in another window
- **WHEN** an agent starts waiting for them
- **THEN** a notification is raised, permission being granted

### Requirement: NotificationOpensItsWorkspace

Activating a notification SHALL bring the application's window forward and show the workspace it names.

#### Scenario: NotificationBringsTheWindowForward
- **GIVEN** a raised notification
- **WHEN** the user activates it
- **THEN** the application's window is asked to take the focus, and the workspace it names is shown

### Requirement: NotificationNamesOnlyTheProject

Each notification SHALL name only the project and the kind of attention required. It SHALL NOT include conversation, Work Plan, task, artifact, result, or other workspace content.

#### Scenario: NotificationCarriesNoContent
- **GIVEN** a workspace whose agent asks a question
- **WHEN** the notification is raised
- **THEN** it names the project and says an answer is needed, without the question

### Requirement: AttentionDoesNotInterrupt

Attention raised in one workspace SHALL NOT impose a modal, dialog or focus change on the workspace the client is viewing. Selecting or leaving a review-ready workspace SHALL NOT acknowledge it: the selector and the notifications follow the authoritative activity updates only.

#### Scenario: SelectingDoesNotAcknowledge
- **GIVEN** a review-ready workspace already notified
- **WHEN** the user selects it, then leaves it, without a new activity update
- **THEN** it is still marked ready for review, and is not notified again

### Requirement: AllowNotificationsFromSettings

Settings SHALL say whether system notifications are allowed and let the user allow them. Permission SHALL be requested only by the user's own action, there or on the offer below. Once allowed, the user SHALL be able to raise a test notification. When notifications are blocked, or cannot be shown in this browser or at this address, Settings SHALL say so instead of offering an action that cannot work.

#### Scenario: AllowNotifications
- **GIVEN** permission has not been decided
- **WHEN** the user turns notifications on in Settings and the browser grants permission
- **THEN** Settings says they are on and a test notification is raised

#### Scenario: OpeningSettingsDoesNotAsk
- **GIVEN** permission has not been decided
- **WHEN** the user opens Settings
- **THEN** permission is not requested

#### Scenario: BlockedNotificationsAreExplained
- **GIVEN** the browser blocks notifications for this address
- **WHEN** the user opens Settings
- **THEN** it says they are blocked and where to allow them, and offers no button

#### Scenario: UnavailableNotificationsAreExplained
- **GIVEN** a browser without notifications, an address that is not secure, or a browser that refuses to show one
- **WHEN** the user opens Settings, or tries a notification
- **THEN** it says they are not available

### Requirement: OfferNotificationsOnce

When permission has not been decided, the client SHALL offer to turn notifications on as soon as the conversation is shown, above it and without covering it, until the user answers. Once answered, whatever the answer, the offer SHALL NOT be made again in this browser. It SHALL request permission only when the user accepts. A client embedded in another page SHALL NOT make it.

#### Scenario: OfferedOnOpening
- **GIVEN** permission has not been decided and the offer was never answered
- **WHEN** the user opens the application
- **THEN** the offer is shown, and permission has not been requested
- **AND** accepting it requests permission and, once granted, shows a test notification

#### Scenario: OfferedOnce
- **GIVEN** an offer the user declined, or accepted without answering the browser
- **WHEN** they open the application again
- **THEN** nothing is offered

#### Scenario: NothingToOffer
- **GIVEN** notifications already allowed, blocked, or unavailable
- **WHEN** the user opens the application
- **THEN** nothing is offered

## MODIFIED Requirements

### Requirement: RaiseAttentionFromABackgroundWorkspace

When a workspace no client is viewing waits for the user or is ready for review, the project selector SHALL say which of the two, in words and by a mark. A blocking request SHALL stay pending. With permission granted, the client SHALL also raise one notification per workspace that starts needing the user out of their sight: one not in view, or any while the document is not in the foreground. What already waited when the application is opened in the foreground SHALL NOT be notified.

#### Scenario: APendingQuestionIsNotDiscarded
- **GIVEN** a turn in workspace B blocked on a permission prompt and no client viewing B
- **WHEN** the user is subscribed to workspace A
- **THEN** the prompt stays pending
- **AND** B is reported as waiting for the user

#### Scenario: AnsweringAfterSwitchingBack
- **GIVEN** workspace B waiting for the user
- **WHEN** the client switches to B
- **THEN** the pending request is shown and can be answered
- **AND** the turn resumes

#### Scenario: ReviewReadySelectorStatePersistsAcrossSelection
- **GIVEN** workspace B is ready for review
- **WHEN** the user selects B and later switches away without an authoritative Work Plan change
- **THEN** B remains marked ready for review in the selector

#### Scenario: NotificationOnlyWhenUnattended
- **GIVEN** the document in the foreground, workspace A in view and workspace B in the background
- **WHEN** A, then B, starts waiting for the user
- **THEN** no notification is raised for A, then or once the user leaves it
- **AND** one is raised for B, and activating it shows B

#### Scenario: ReviewNotificationContainsNoWorkspaceContent
- **GIVEN** workspace B becomes ready for review while the user is viewing workspace A and the document is unattended
- **WHEN** the browser notification is raised
- **THEN** it names B and says that review is ready
- **AND** it contains no Work Plan, task, artifact, result, or conversation content from B

#### Scenario: NothingInterruptsTheCurrentWorkspace
- **GIVEN** a client viewing workspace A
- **WHEN** workspace B starts waiting for the user or becomes ready for review
- **THEN** no dialog opens over A and the focus is unchanged
- **AND** the only change to A's page is the selector's attention indication

#### Scenario: TwoWorkspacesNeedAttentionAtOnce
- **GIVEN** two workspaces independently start waiting for the user or become ready for review while the document is unattended
- **WHEN** the notifications are raised
- **THEN** each notification names its own project and its kind of attention

#### Scenario: TwoWorkspacesWaitingAtOnce
- **GIVEN** two workspaces that start waiting for the user while the document is unattended
- **WHEN** the notifications are raised
- **THEN** each names its own project
