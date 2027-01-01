# conversation-turns Specification

## Purpose
Makes a turn readable while it runs and once it is over: the reasoning folded into one line, how long the turn has lasted, the files it wrote, and code in colour. A page that joins late, or that an update has overtaken, still shows what is there.

## Requirements

### Requirement: ReasoningFoldsIntoOneLine

The conversation SHALL show a reasoning being written as formatted text, in a frame of limited height that follows its end, and fold it into one line once written: its last sentence and, when the page saw it from its beginning, how long it lasted. Activating the line SHALL unfold or fold it, and that choice SHALL hold. The page SHALL NOT draw a diagram or fetch a picture a reasoning mentions, and SHALL NOT call a model to summarise it.

#### Scenario: TheReasoningIsFollowed
- **GIVEN** a model writing its reasoning
- **WHEN** the user has not folded it
- **THEN** its latest words are in sight, with how long it has lasted
- **AND** once folded, its line shows each sentence as it is finished

#### Scenario: ItFoldsOnceWritten
- **GIVEN** a reasoning in sight while it is written
- **WHEN** the model goes on to its answer or to a call
- **THEN** it folds into its line, unless the user chose to have it open
- **AND** one that lasted less than a second was never unfolded

#### Scenario: AReasoningReceivedAtOnceIsInSight
- **GIVEN** a model whose reasoning arrives in one piece, and nothing after it for more than a second
- **WHEN** the user has not folded it
- **THEN** it is in sight until the model goes on to its answer or to a call, then folds
- **AND** the silence is not stated as time spent thinking

#### Scenario: TheReasoningIsTimed
- **GIVEN** a reasoning the page received from its beginning
- **WHEN** the model goes on to its answer or to a call
- **THEN** the line says how long the model thought
- **AND** a reasoning read back from the session states no duration

#### Scenario: TheReasoningIsReadable
- **GIVEN** a reasoning with a list and code
- **WHEN** the user unfolds it
- **THEN** they are drawn as a list and as a code block

#### Scenario: ReasoningsStartUnfolded
- **GIVEN** the preference that shows steps unfolded
- **WHEN** the user turns it on
- **THEN** every reasoning shows its whole text, one still being written included, and each can be folded

#### Scenario: ADraftIsNotDrawn
- **GIVEN** a reasoning that holds a diagram's source, a picture's address and HTML
- **WHEN** the user unfolds it
- **THEN** the diagram stays source, the picture is not fetched and the HTML is not interpreted

### Requirement: TheTurnSaysHowLong

While the agent works, the page SHALL say how long the turn has lasted, from the server's own measure when it joins a turn already running.

#### Scenario: TheTimeRuns
- **GIVEN** a turn that has lasted more than a second
- **WHEN** the agent is still working
- **THEN** the working indicator states the time, which advances, and does not announce each second to assistive technology

#### Scenario: AReloadKeepsTheTime
- **GIVEN** a running turn
- **WHEN** the page is reloaded
- **THEN** the time goes on from where it was

### Requirement: AMessageBeingWrittenIsWhole

A page that joins while the agent writes a message SHALL show what is already written of it, and what follows after it.

#### Scenario: AReloadKeepsTheBeginning
- **GIVEN** a message being written
- **WHEN** the page is reloaded
- **THEN** its beginning is shown, and the rest is added to it

### Requirement: ATurnListsItsFiles

Under each finished turn whose tools wrote files, the conversation SHALL show one row with their number, and the lines added and removed when every one was edited in place. Unfolded, it SHALL list each file once, and offer to open it and to see its earlier versions. It SHALL say so when a command or another tool may have changed files it does not list.

#### Scenario: TheFilesAreListed
- **GIVEN** a turn that edited a file twice and wrote a document
- **WHEN** the turn ends
- **THEN** the row counts two files, and unfolds into both, the edited one with its lines

#### Scenario: AFileIsOneClickAway
- **GIVEN** the unfolded list
- **WHEN** the user activates a file, or its versions
- **THEN** the viewer opens the file, or the list of its versions opens

#### Scenario: AFailureWritesNothing
- **GIVEN** a turn whose only write failed
- **WHEN** the turn ends
- **THEN** no row is shown

#### Scenario: ARunningTurnIsNotSummedUp
- **GIVEN** a turn that wrote a file and is still running
- **WHEN** the conversation is shown
- **THEN** it has no row yet, and the finished turns before it keep theirs

#### Scenario: CommandsAreMentioned
- **GIVEN** a turn that wrote a file and ran a command
- **WHEN** the user unfolds the row
- **THEN** it says that other files may have changed

#### Scenario: AFileOutsideTheProject
- **GIVEN** a turn that wrote a file outside the project
- **WHEN** the user unfolds the row
- **THEN** the file is named, and nothing offers to open it

### Requirement: AnUpdateKeepsTheOpenPage

When a part of the page that shows or edits a file cannot be loaded, as after an update made while the page was open, the page SHALL stay, show the file's text plainly, say why, and offer to reload.

#### Scenario: AMissingPartKeepsThePage
- **GIVEN** a page opened before an update removed the file editor's part
- **WHEN** the user opens a source file
- **THEN** its text is shown with an offer to reload, and the rest of the page is still there

### Requirement: CodeIsColoured

The conversation SHALL show, on a code block of a reply or of a reasoning, the language its fence names, and SHALL colour the code when the page knows that language, once its text has stopped changing.

#### Scenario: ANamedLanguageIsColoured
- **GIVEN** a reply with a JavaScript fence and a fence without a language
- **WHEN** the reply is complete
- **THEN** the first names its language and is coloured, the second stays plain, and both hold their text unchanged
