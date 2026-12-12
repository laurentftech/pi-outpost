## ADDED Requirements

### Requirement: HeaderGroupsItsControls

`Header` SHALL group its controls by what they act on: where the agent works, the conversation, the
panels beside it, then the settings and the connection. A control shown as an icon alone SHALL carry
its name for assistive technologies and on hover.

#### Scenario: EveryIconHasAName
- **WHEN** the header shows every optional control
- **THEN** each control has an accessible name, and one shown as an icon alone has a title

### Requirement: SecondaryActionsShareOneMenu

The conversation's less frequent actions SHALL be in one header menu: its earlier points, what is
shown, its export and the theme. They SHALL have the names the phone layout gives them, and one the
deployment does not offer SHALL be absent.

#### Scenario: SecondaryActionsWaitInOneMenu
- **WHEN** the user opens the header's menu
- **THEN** it lists going back to an earlier point, choosing what is shown, exporting and changing the theme
- **AND** selecting one that needs a choice shows that choice in its place, with a way back to the list

#### Scenario: TheClosedMenuSaysWhatIsHidden
- **GIVEN** the user hid one or more kinds of messages
- **WHEN** the menu is closed
- **THEN** its control says how many kinds are hidden

#### Scenario: MoreActionsFromTheKeyboard
- **WHEN** the menu is opened from the keyboard
- **THEN** the arrow, Home and End keys move between its actions
- **AND** Escape closes it and returns the focus to its control
