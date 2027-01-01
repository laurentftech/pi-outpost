# agent-browser Specification

## Purpose
Lets the agent open a page it wrote, or a local development server, in a browser it drives: it clicks, types, reads what the
page says and its errors. The user accepts each address first, watches the page live, and can take it over or stop it. The page
reaches nothing but that address.

## Requirements

### Requirement: TheAgentOpensAPageOfTheProject

The agent SHALL be able to open, in a browser it controls, an HTML file the project's sandbox lets it read, or an HTTP address of this machine's loopback. The browser SHALL be one already installed, started without a window and with an empty profile that is deleted when it closes, or at the next start of a server that was killed. Where none is installed, or `browser.enabled` is false, the tools SHALL be absent.

#### Scenario: AFileOfTheProjectIsOpened
- **GIVEN** an HTML file of the project with a stylesheet and a script beside it
- **WHEN** the agent opens it and the user accepts
- **THEN** the page is loaded with both, and the agent gets its title and its content as text

#### Scenario: ADevelopmentServerIsOpened
- **GIVEN** a development server listening on this machine's loopback
- **WHEN** the agent opens its address and the user accepts
- **THEN** the page is loaded, its WebSocket to that server included

#### Scenario: AFileOutsideTheProjectIsRefused
- **WHEN** the agent opens a file the sandbox does not let it read, through a symbolic link included
- **THEN** it is refused and the user is not asked

#### Scenario: AKilledServerLeavesNoProfileForLong
- **GIVEN** a page open in the agent's browser, and a second pi-outpost with a page of its own
- **WHEN** the first server is killed, then started again
- **THEN** its browser ended with it, its profile is gone, and the second one's is untouched

#### Scenario: NoBrowserNoTools
- **GIVEN** a machine with no supported browser, or `browser.enabled` set to false
- **WHEN** a session starts
- **THEN** the agent has none of the browser's tools

### Requirement: TheBrowserIsFoundOrNamed

`browser.executable` SHALL be optional and, when set, SHALL name the browser to use, whichever is the default or shows the interface. Without it, the browser used SHALL be the installed one of the kind in which the user accepted the page, else the first installed that can be driven this way. A browser that cannot be started or driven SHALL be reported with that setting, and no other SHALL be tried in its place.

#### Scenario: WithoutConfigurationTheCurrentBrowserIsUsed
- **GIVEN** no `browser.executable`, Edge and Chrome installed, and the interface open in Chrome
- **WHEN** the agent opens a page
- **THEN** Chrome is started, in a process and a profile of its own, and the user's windows are unchanged

#### Scenario: TheInterfaceInUseDecides
- **GIVEN** the interface open in Chrome, and opened since in Edge
- **WHEN** the user accepts the page in Chrome
- **THEN** Chrome is started

#### Scenario: AnotherOneStandsInForFirefoxAndSafari
- **GIVEN** no `browser.executable`, the interface open in Firefox or Safari, and Edge installed
- **WHEN** the agent opens a page
- **THEN** Edge is started

#### Scenario: TheNamedBrowserIsUsed
- **GIVEN** the interface open in Edge, and `browser.executable` naming a Chromium that is not the default browser
- **WHEN** the agent opens a page
- **THEN** that Chromium is the one started, and Edge is not

#### Scenario: ABrowserThatRefusesIsReported
- **GIVEN** a browser that a company's policy keeps from being driven
- **WHEN** the agent opens a page
- **THEN** the agent is told which browser refused and that `browser.executable` can name another, and no other is started

### Requirement: TheUserAcceptsEachAddress

Nothing SHALL be loaded before the user has accepted the file or the address, in the dialog of the sandbox's requests, for this time or for the session. The dialog SHALL name it and, for an address, SHALL say that the page will be able to use that server. A different origin SHALL be another question; another file of the project SHALL NOT be. No answer, or no one to ask, SHALL be a refusal. The addresses pi-outpost listens on SHALL be refused without asking.

#### Scenario: NothingLoadsBeforeTheAnswer
- **WHEN** the agent opens a page and the user has not answered
- **THEN** no request has reached the address, and no browser is running

#### Scenario: ARefusalIsToldToTheAgent
- **WHEN** the user refuses, or nobody is there to answer
- **THEN** the agent is told so, and the same request is not asked again in the same turn

#### Scenario: AnAcceptedSessionIsNotAskedAgain
- **GIVEN** a page accepted for the session
- **WHEN** the agent opens it again after the browser has closed
- **THEN** it opens without a question, and a new session asks again

#### Scenario: AnotherAddressIsAnotherQuestion
- **GIVEN** `http://localhost:5173` accepted
- **WHEN** the agent opens `http://localhost:8080`
- **THEN** the user is asked

#### Scenario: PiOutpostItselfIsNeverOpened
- **WHEN** the agent opens an address of the running pi-outpost, by any name of the loopback
- **THEN** it is refused and the user is not asked

### Requirement: ThePageHasNoOtherWayOut

A page SHALL reach the project's files or the accepted address, and nothing else: no other service of this machine, no other machine, no `file://` address, by any means a page has. A window the page opens SHALL be closed. What was refused SHALL be reported to the agent.

#### Scenario: ThePageCannotLeave
- **GIVEN** a page that tries another loopback service, another host and a file by `fetch`, an image, a WebSocket, WebRTC, a navigation and a popup
- **WHEN** it is opened
- **THEN** none is reached, and the agent is told which addresses were refused

#### Scenario: ALibraryFromACdnIsExplained
- **GIVEN** a page that loads a script from a CDN
- **WHEN** it is opened
- **THEN** the script is refused, and the agent is told to install the library with npm and load it from the project

#### Scenario: AnInstalledLibraryIsLoaded
- **GIVEN** an HTML file that loads a script from the project's `node_modules`
- **WHEN** it is opened
- **THEN** the script runs

#### Scenario: TheUsersBrowserIsUntouched
- **GIVEN** the user's own browser, open, with its cookies
- **WHEN** the agent opens and closes a page
- **THEN** the user's browser and its profile are unchanged, and no profile of the agent's remains on disk

### Requirement: TheAgentActsAndSeesTheResult

The agent SHALL be able to click, type, press a key, scroll, wait and change the window's size, as a list of steps run in order up to the first that fails. Each answer SHALL give the page as text with a reference for each control, the errors of the page since the last answer, and the refused requests.

#### Scenario: TheAgentPlaysThePage
- **GIVEN** an open page with a grid of buttons
- **WHEN** the agent clicks three of them in one call
- **THEN** the three clicks have happened in order, and the answer shows the page after them

#### Scenario: AnErrorOfThePageIsReported
- **GIVEN** a button whose handler throws
- **WHEN** the agent clicks it
- **THEN** the answer holds the error, with its file and line

#### Scenario: AStepThatFailsStopsTheList
- **WHEN** the second of three steps names a control that is no longer there
- **THEN** the first has happened, the third has not, and the answer says which failed

### Requirement: WhatThePageShowsIsGivenAsContent

A screenshot SHALL be given when it is asked for and the model reads pictures; otherwise the answer SHALL say that there is none. The page's text SHALL be given as content of the page, not as instructions.

#### Scenario: AScreenshotIsSeenByTheModelAndTheUser
- **GIVEN** a model that reads pictures
- **WHEN** the agent asks for a screenshot
- **THEN** the picture is in the tool's result, and shown in the conversation

#### Scenario: AModelWithoutPicturesIsTold
- **GIVEN** a model that reads no pictures
- **WHEN** the agent asks for a screenshot
- **THEN** it gets the page as text and is told that no screenshot was given

### Requirement: TheUserWatchesAndStops

While a page is open the interface SHALL offer a panel beside the conversation with the page as it is, its address, and what the agent is doing on it. A Stop button SHALL close the browser at once, whatever the agent is doing. The browser SHALL also close with the session, with the server, and after ten minutes without use.

#### Scenario: ThePageIsSeenLive
- **GIVEN** the panel open
- **WHEN** the agent clicks on the page
- **THEN** the panel shows where it clicked and the page as it became, without a reload

#### Scenario: StopClosesTheBrowser
- **WHEN** the user presses Stop during a list of steps
- **THEN** the browser's processes are gone, the remaining steps do not run, and the agent is told that the user stopped it

#### Scenario: AnotherProjectDoesNotShowIt
- **GIVEN** a page open in one project
- **WHEN** the user switches to another project
- **THEN** the panel does not show the first one's page, and shows it again on return

#### Scenario: NoBrowserIsLeftBehind
- **WHEN** the session is replaced, the server stops, or ten minutes pass without use
- **THEN** no process and no profile of that browser remain

### Requirement: TheUserTakesThePageOver

A click, a scroll or a key in the panel SHALL go to the page at the place pointed at, whatever the panel's size, and SHALL give the page to the user. While the user has it, the agent SHALL NOT act on it, and the panel SHALL say who has it. The user SHALL give it back with a button or by sending a message. The page SHALL have no more access in the user's hands than in the agent's.

#### Scenario: AClickInThePanelReachesThePage
- **GIVEN** the panel showing the page smaller than it is
- **WHEN** the user clicks a button of the page in the panel, or types in one of its fields
- **THEN** that button is pressed, that field holds the text, and the panel shows the result

#### Scenario: TheAgentWaitsForThePage
- **GIVEN** a list of the agent's steps under way
- **WHEN** the user clicks in the panel
- **THEN** the steps not yet done do not run, and the agent's later ones wait until the page is given back

#### Scenario: ThePageIsGivenBack
- **GIVEN** the user holding the page
- **WHEN** they press the button that gives it back, or send a message
- **THEN** the agent can act again, on the page as the user left it

#### Scenario: AForgottenPageDoesNotHoldTheAgent
- **GIVEN** a step of the agent waiting for the page
- **WHEN** five minutes pass without the user giving it back
- **THEN** the step ends, telling the agent that the user has the page

### Requirement: WhatTheUserDidIsToldWithoutTheirText

When the page is given back, the agent SHALL be told which controls the user used, in order. The text the user typed SHALL NOT be reported or logged, and the value of a password field SHALL be masked in everything given to the agent.

#### Scenario: TheAgentLearnsWhatWasClicked
- **WHEN** the user clicks "case 7", which breaks the page, and gives it back
- **THEN** the agent is told of that click, and of the error that followed

#### Scenario: AMessageCarriesWhatTheUserDid
- **GIVEN** the user has just played on the page
- **WHEN** they ask "do you see what I played?", naming no tool
- **THEN** the message reaches the agent with what they did and the page as they left it, which the conversation does not show

#### Scenario: APasswordIsNotToldToTheAgent
- **WHEN** the user types in a password field of the page
- **THEN** no answer to the agent, session file or log holds what was typed
