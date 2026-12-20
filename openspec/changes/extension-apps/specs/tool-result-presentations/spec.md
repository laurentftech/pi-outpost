## MODIFIED Requirements

### Requirement: Presentation actions are drawn from a closed enumeration

A presentation SHALL offer contextual actions only by naming an entry in a fixed
enumeration of workspace-navigation actions the application already provides. The
system SHALL NOT allow a presentation to construct a server message, invoke a
tool, or submit a prompt. The page of an extension app is the one exception, and
only to call the extension that registered it (see extension-apps): the
application names the app and the tool call, never the page.

#### Scenario: A user opens a code-search hit

- **WHEN** the code-search presentation offers an open action for a hit and the
  user chooses it
- **THEN** the application opens that path through its existing file-preview action

#### Scenario: A presentation names an unknown action

- **WHEN** a presentation names an action outside the enumeration
- **THEN** the action is not offered
- **AND** no message is sent to the server

#### Scenario: An extension app's page calls out

- **WHEN** an extension app's page makes a call naming another app
- **THEN** the call reaches only the extension that registered this page's app
