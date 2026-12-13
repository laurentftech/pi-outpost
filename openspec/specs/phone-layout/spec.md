# phone-layout Specification

## Purpose
How the standalone interface arranges itself on a phone-width screen, so that following the agent,
answering it and reading a file each work with a thumb, without changing what the larger layouts do.

## Requirements

### Requirement: PhoneShell

Below 768 px of viewport width, the standalone interface SHALL show one surface at a time, under a
one-row header and above a bottom navigation bar. The embedded widget and wider viewports SHALL keep
their layout. Crossing that width SHALL keep the session, the composer draft, the open files and
their unsaved edits.

#### Scenario: ThePhoneShellFillsTheScreen
- **GIVEN** the standalone interface in a 390 by 664 px viewport
- **WHEN** a conversation is shown
- **THEN** the header is one row, the navigation bar is at the bottom, and only the conversation scrolls
- **AND** the page has no horizontal overflow, at 320 px wide included

#### Scenario: WiderLayoutsAreUnchanged
- **WHEN** the interface is shown at 768 px wide or more
- **THEN** there is no bottom navigation and the header shows its usual controls

#### Scenario: TheWidgetKeepsItsLayout
- **GIVEN** the embedded widget in a host page
- **WHEN** the viewport is narrower than 768 px
- **THEN** the widget shows its usual header and no bottom navigation

#### Scenario: RotatingKeepsTheWork
- **GIVEN** an unsent draft and a file with unsaved edits on a phone-width screen
- **WHEN** the viewport widens past 768 px and narrows again
- **THEN** the draft, the open file and its edits are as they were

### Requirement: PhoneHeaderSaysWhereAndWhat

The phone header SHALL show the session's name (its first message when it has none), the project and the agent's state in words. The state
SHALL tell apart working, waiting for an answer, ready, and not connected. Selecting the header SHALL
offer the projects where the deployment allows it. Long names SHALL be cut, the state never.

#### Scenario: TheStateFollowsTheAgent
- **WHEN** the agent starts a turn, asks a question, receives its answer and finishes
- **THEN** the header reads working, then waiting, then working, then ready
- **AND** each change is announced to assistive technology

#### Scenario: ALostConnectionIsSaid
- **WHEN** the connection to the server is lost
- **THEN** the header says so instead of the agent's last known state

#### Scenario: LongNamesLeaveTheStateReadable
- **GIVEN** a long session name and a long project name
- **WHEN** the header is shown at 320 px wide
- **THEN** both names are cut and the state is read in full

#### Scenario: SwitchProjectFromTheHeader
- **GIVEN** a deployment offering several projects
- **WHEN** the user selects the header and then a project
- **THEN** that project's conversation is shown, and the project's files and sessions are the ones listed

#### Scenario: APinnedProjectOffersNoSwitch
- **GIVEN** a deployment that offers no project or folder choice
- **WHEN** the phone header is shown
- **THEN** it names the project and is not a control

### Requirement: PhoneBottomNavigation

The bottom bar SHALL offer Chat, Files, Sessions and Plan, and Terminal only when the server enables
it. It SHALL mark the current surface, show the plan's progress, and open each surface over the
conversation, which SHALL keep its place.

#### Scenario: OpenAndReturn
- **GIVEN** a conversation scrolled to an earlier message
- **WHEN** the user opens Files, then Sessions, then Chat
- **THEN** each surface replaces the previous one and is marked as current
- **AND** the conversation is back at the same message

#### Scenario: TerminalOnlyWhenEnabled
- **GIVEN** a server whose terminal is disabled
- **THEN** the bottom bar has no Terminal entry

#### Scenario: PlanShowsProgress
- **GIVEN** a session whose plan has two of four tasks done
- **THEN** the Plan entry shows that progress, and opening it shows the tasks
- **AND** with no plan, the entry stays available and the surface says that this session has none

#### Scenario: SwitchSessionReturnsToTheConversation
- **WHEN** the user selects a session in Sessions
- **THEN** its conversation is shown, without another step

### Requirement: AWaitingAgentIsNeverHidden

While a question, a permission or an approval waits for the user and another surface is open, the
Chat entry SHALL carry a mark, with a name for assistive technology. Selecting it SHALL show the request.

#### Scenario: AskedWhileReadingAFile
- **GIVEN** a file open full screen
- **WHEN** the agent asks a question
- **THEN** Chat carries the mark, the file stays open, and selecting Chat shows the question

#### Scenario: TheMarkGoesWithTheAnswer
- **WHEN** the request is answered, or withdrawn by the agent
- **THEN** the mark is gone

### Requirement: PhoneSurfacesCloseOneAtATime

A surface or a sheet SHALL offer a visible way to close. The system's back action and Escape SHALL
close only the topmost one. With none open, the back action SHALL leave the page as it would
otherwise. Closing SHALL return focus to the control that opened it.

#### Scenario: BackPeelsOneLayer
- **GIVEN** a file opened from Files
- **WHEN** the user goes back twice
- **THEN** the file list is shown, then the conversation, and the interface was never left or reloaded

#### Scenario: GoingBackKeepsUnsavedEdits
- **GIVEN** a file with unsaved edits
- **WHEN** the user goes back
- **THEN** the edits are still there when the file is opened again

#### Scenario: QuickTapsLeaveNoStaleSurface
- **WHEN** the user taps navigation entries, back and close in quick succession
- **THEN** one surface is shown, it is the one marked current, and nothing stays loading

### Requirement: PhoneSettingsReadLikeTheOtherSheets

Settings, and the agent resources opened from it, SHALL be full-screen pages of one column, with the
rows, group titles and controls of the other phone sheets. Agent resources SHALL show either the list
of repositories or one entry of it, never both; going back SHALL lead from the entry to the list, then
to Settings.

#### Scenario: ResourcesOpenOneAtATime
- **GIVEN** Settings open on a phone, with a repository of many skills
- **WHEN** the user opens the agent resources, then that repository, and goes back three times
- **THEN** the repository, the list, Settings and the conversation are shown in that order
- **AND** nothing on these pages is cut off at the side or smaller than a thumb

### Requirement: PhoneFilesReadFullScreen

Opening a file from Files or from a reply SHALL show it full screen, named, with its controls
reachable by touch. Commits, a file's history and the session analysis SHALL open the same way.

#### Scenario: OpenAFileFromAReply
- **WHEN** the user selects a file named in a reply
- **THEN** it opens full screen, and back returns to the same place in the conversation

#### Scenario: EveryViewerControlIsReachable
- **GIVEN** a Markdown file open on a 320 px wide screen
- **THEN** every control the viewer offers for it can be reached and used, with no page overflow

#### Scenario: ADeletedFileSaysSo
- **GIVEN** Files showing a file that was just deleted on disk
- **WHEN** the user opens it
- **THEN** the screen says it cannot be read, and back returns to Files

### Requirement: PhoneActionsSheet

The `⋯` control SHALL open a sheet listing the remaining header actions, grouped and named with
verbs. An action SHALL appear only where the larger layouts offer it, and SHALL do the same thing.

#### Scenario: EveryHeaderActionHasAPlace
- **WHEN** the phone shell is shown for a deployment with every optional control
- **THEN** each action of the desktop header can be reached from the header, the bottom bar or the sheet

#### Scenario: AbsentActionsStayAbsent
- **GIVEN** a project without git and a deployment that hides the theme control
- **WHEN** the sheet is opened
- **THEN** it offers neither

#### Scenario: ExtensionStatusesAreReadable
- **GIVEN** extensions that publish statuses
- **WHEN** the sheet is opened
- **THEN** it lists them in full, and updates them while open

### Requirement: PhoneShellLock

On a phone-width screen, selecting the shell's lock SHALL open a sheet that says what the confinement
check found and lists the project's sandbox rules and refusals, within the screen's width.

#### Scenario: TheShellLockOpensASheet
- **GIVEN** a confined shell, at 320 px wide
- **WHEN** the user selects its lock
- **THEN** the sheet shows the check's result, the rules and the refusals, with nothing outside the screen
- **AND** back returns to the conversation

### Requirement: PhoneTerminalFullScreen

On a phone-width screen the terminal SHALL open full screen, above the on-screen keyboard, with keys
a phone keyboard lacks: Escape, Tab, Control and the arrows. Leaving it SHALL keep its processes.

#### Scenario: KeysReachTheShell
- **WHEN** the user taps Control and then types `c`
- **THEN** the shell receives Ctrl+C, and the next character typed is sent plain

#### Scenario: LeavingKeepsTheProcess
- **GIVEN** a command running in the terminal
- **WHEN** the user goes to Chat and comes back
- **THEN** the command is still running and its output is there

### Requirement: TouchTargets

On a phone-width screen, every control of the shell, its sheets and the agent's requests SHALL be at
least 44 by 44 px, and text fields SHALL use text of at least 16 px so that iOS does not zoom. A
control revealed on hover SHALL be visible where the device has no hover. Page zoom SHALL stay allowed.

#### Scenario: ControlsFitAThumb
- **WHEN** each surface, the sheet and a question are shown at 390 px wide
- **THEN** every visible control measures at least 44 by 44 px, links inside text excepted

#### Scenario: FocusingAFieldDoesNotZoom
- **WHEN** the composer, a search field, a question's field or the sign-in field is shown on a phone-width screen
- **THEN** its text is at least 16 px, and the page does not forbid zooming

### Requirement: ThePhoneInterfaceIsAccessible

Every surface, sheet and request of the phone layout SHALL meet WCAG 2.2 AA in the light and the dark
theme, secondary text included. Animations SHALL stop where the system asks for reduced motion.

#### Scenario: EveryPhoneSurfaceReads
- **WHEN** each surface, sheet and question, and a message being edited, is checked in each theme
- **THEN** no text is under a contrast of 4.5:1, and every control has a valid role and a name that contains its label

#### Scenario: ReducedMotionStopsAnimations
- **GIVEN** a system asking for reduced motion
- **WHEN** something pulses, spins or pings
- **THEN** it is drawn still

### Requirement: TouchComposer

Where the main pointer is touch, Enter SHALL start a new line and the send button SHALL send; Control
or Command with Enter SHALL send too. Elsewhere Enter SHALL keep sending. The composer SHALL state no
keyboard shortcut that does not apply.

Editing a sent or queued message SHALL follow the same rule, and SHALL keep the field and its buttons
whole on screen when it opens and when the keyboard opens.

#### Scenario: EnterStartsALineOnTouch
- **GIVEN** a touch screen
- **WHEN** the user types, presses Enter, types again and taps send
- **THEN** one message with two lines is sent

#### Scenario: EditingASentMessageFits
- **GIVEN** a phone-width touch screen and a conversation longer than it
- **WHEN** the user taps the pencil of their last message, then the keyboard opens
- **THEN** the field, "cancel" and "send" are whole on screen, each label inside its button, and Enter starts a line

#### Scenario: ANarrowWindowWithAMouseStillSends
- **GIVEN** a phone-width window on a computer with a mouse
- **WHEN** the user types and presses Enter
- **THEN** the message is sent

#### Scenario: CompletionsStillTakeEnter
- **GIVEN** a command or file completion list open on a touch screen
- **WHEN** the user presses Enter
- **THEN** the selected entry is completed and no line is added

### Requirement: NothingHidesUnderTheKeyboardOrTheNotch

On a phone-width screen the composer, a question's field and the terminal's keys SHALL stay above the
on-screen keyboard, and no control SHALL sit under the notch, the rounded corners or the home indicator.
The header SHALL stay at the top of the visible area, and no drag SHALL move the page itself.

#### Scenario: TypingKeepsTheComposerVisible
- **WHEN** the on-screen keyboard covers the bottom of the page, with or without resizing it
- **THEN** the composer is entirely visible above the keyboard, and returns to the bottom once it closes

#### Scenario: TheHeaderHoldsStill
- **WHEN** a finger drags the header or the composer up or down, the keyboard open or not
- **THEN** the header does not move, and a drag in the conversation still scrolls it

#### Scenario: SafeAreasAreRespected
- **GIVEN** a device reporting safe-area insets
- **THEN** the header, the bottom bar, the surfaces and the sheets keep their controls inside them
