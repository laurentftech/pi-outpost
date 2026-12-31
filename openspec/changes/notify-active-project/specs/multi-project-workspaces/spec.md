## ADDED Requirements

### Requirement: NotifyForTheWorkspaceInView

When the workspace in view starts waiting for the user or becomes ready for review while the document is not in the foreground, and permission is granted, the client SHALL raise one system notification for it, under the rules of a background workspace. Attention it already showed in the foreground SHALL NOT be notified afterwards. Activating a notification SHALL bring the application's window forward.

#### Scenario: TheOnlyProjectAsksWhileUnattended
- **GIVEN** a single open workspace, in view, and a document that is not in the foreground
- **WHEN** its agent starts waiting for the user
- **THEN** one notification names that workspace and says the agent needs an answer

#### Scenario: AlreadySeenIsNotNotified
- **GIVEN** the workspace in view started waiting while the document was in the foreground
- **WHEN** the document leaves the foreground and workspace activity is reported again
- **THEN** no notification is raised for that same wait
- **AND** a later, new wait raises one

#### Scenario: NotificationBringsTheWindowForward
- **GIVEN** a raised notification
- **WHEN** the user activates it
- **THEN** the application's window is asked to take the focus

### Requirement: AllowNotificationsFromSettings

Settings SHALL say whether system notifications are allowed and let the user allow them. Permission SHALL be requested only by the user's own action there. Once allowed, the user SHALL be able to raise a test notification. When notifications are blocked, or cannot be shown in this browser or at this address, Settings SHALL say so instead of offering an action that cannot work.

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
