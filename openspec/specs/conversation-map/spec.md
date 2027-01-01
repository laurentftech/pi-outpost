# conversation-map Specification

## Purpose
Shows, in the conversation's margin, where the user's messages are, which of them are on screen, and a way to go to any of them, so that a long conversation can be read without scrolling for a question.

## Requirements

### Requirement: MapOfTheUsersMessages

The conversation SHALL show, in its left margin, one mark for each message of the user it holds, in order. It SHALL highlight the marks whose exchange, the message and what follows it up to the next one, is on screen. It SHALL be absent when the conversation holds fewer than two such messages, when it fits on screen, and when the margin cannot hold it beside the text. It SHALL NOT change the width or the position of the conversation.

#### Scenario: OneMarkPerMessage
- **GIVEN** a conversation of several exchanges, longer than the screen
- **WHEN** it is displayed in a wide window
- **THEN** the map has one mark for each message of the user, none for the agent's

#### Scenario: TheExchangesOnScreenAreHighlighted
- **GIVEN** the map
- **WHEN** the reader scrolls
- **THEN** the highlighted marks are those of the exchanges on screen

#### Scenario: NothingToNavigate
- **GIVEN** a conversation with one message of the user, or one that fits on screen
- **WHEN** it is displayed
- **THEN** there is no map

#### Scenario: NoRoomNoMap
- **GIVEN** a window whose margin is too narrow, or a phone
- **WHEN** the conversation is displayed
- **THEN** there is no map, and it comes back when the window is widened

### Requirement: GoToAMessage

Pointing at a mark, or focusing it, SHALL show the beginning of its message. Activating it SHALL bring the message to the top of the view, or as near as the conversation allows, and SHALL change nothing else. The map SHALL be one stop for the Tab key, its marks reached with the arrow keys, and each SHALL be named by its message. The movement SHALL respect a reduced-motion preference.

#### Scenario: APreviewOfTheMessage
- **GIVEN** the map
- **WHEN** the reader points at a mark
- **THEN** the beginning of its message is shown beside it, and leaves with the pointer

#### Scenario: AClickGoesToTheMessage
- **GIVEN** a reader at the end of a conversation
- **WHEN** they click the mark of an earlier message
- **THEN** that message is at the top of the view and its mark is highlighted
- **AND** text the agent writes meanwhile does not take the reader back to the end

#### Scenario: KeyboardOnTheMap
- **GIVEN** the focus on the map
- **WHEN** the reader presses the arrow keys, Home, End, then Enter
- **THEN** the focus moves between the marks, and Enter goes to the message

#### Scenario: ReducedMotionGoesAtOnce
- **GIVEN** a system that asks for reduced motion
- **WHEN** a mark is activated
- **THEN** the message is reached without an animated scroll

### Requirement: EarlierMessagesOnTheMap

When the map is shown and the conversation has earlier messages that are not loaded, the map SHALL say so above its first mark, and SHALL load more of them on request without moving what the reader sees.

#### Scenario: EarlierMessagesAreLoadedFromTheMap
- **GIVEN** a conversation whose earlier messages are not loaded
- **WHEN** the reader activates the mark that says so
- **THEN** earlier messages are loaded, and their marks appear above
