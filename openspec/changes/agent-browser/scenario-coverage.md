# Scenario coverage

The browser, the pages and the services they try to reach are real in all of these; only the model is scripted. Run on Windows 11 with
Edge 159 and Chrome 159; CI runs them on Linux and macOS too, where a missing browser fails instead of skipping.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AFileOfTheProjectIsOpened | covered | `server/test/agentBrowser.test.ts`: AFileOfTheProjectIsOpened: a real browser; the stylesheet's computed colour, the script's buttons, the title |
| ADevelopmentServerIsOpened | covered | `server/test/agentBrowser.test.ts`: ADevelopmentServerIsOpened: a real server, and a message of its WebSocket read on the page |
| AFileOutsideTheProjectIsRefused | covered | `server/test/agentBrowser.test.ts`: AFileOutsideTheProjectIsRefused: by path, by `..`, through a link; no question. On Windows, a network path is refused without contact |
| AKilledServerLeavesNoProfileForLong | covered | `server/test/agentBrowser.test.ts`: AKilledServerLeavesNoProfileForLong: another process with a browser, killed; its profile goes, the running one's stays |
| NoBrowserNoTools | covered | `server/test/agentBrowserWire.test.mjs`: NoBrowserNoTools: no tool declared, none named in the prompt, a call answered as not found. No browser installed: the last test of `server/test/agentBrowser.test.ts` |
| WithoutConfigurationTheCurrentBrowserIsUsed | covered | `e2e/agent-browser.spec.ts`: the browser is the one in which the user accepts: the page's own report of its browser, for Edge and for Chrome; and `server/test/agentBrowser.test.ts` |
| TheInterfaceInUseDecides | covered | `e2e/agent-browser.spec.ts`: the browser is the one in which the user accepts: a second interface connected later, in the other browser |
| AnotherOneStandsInForFirefoxAndSafari | covered | `server/test/agentBrowser.test.ts`: AnotherOneStandsInForFirefoxAndSafari |
| TheNamedBrowserIsUsed | covered | `server/test/agentBrowser.test.ts`: TheNamedBrowserIsUsed, and ABrowserThatRefusesIsReported, where the named program is the one started; the key in `server/test/config.test.ts` |
| ABrowserThatRefusesIsReported | covered | `server/test/agentBrowser.test.ts`: ABrowserThatRefusesIsReported: a program that never answers; its path and the setting are told, no other is started |
| NothingLoadsBeforeTheAnswer | covered | `server/test/agentBrowser.test.ts`: NothingLoadsBeforeTheAnswer: no request at a real server, no profile, then both. The dialog: `ui/src/components/SandboxGrantDialog.test.tsx` |
| ARefusalIsToldToTheAgent | covered | `server/test/agentBrowser.test.ts`: ARefusalIsToldToTheAgent: refused and unattended, asked once until the user speaks; `pi-outpost -p` in `server/test/printModeTurn.test.ts` |
| AnAcceptedSessionIsNotAskedAgain | covered | `server/test/agentBrowser.test.ts`: AnAcceptedSessionIsNotAskedAgain: after the browser closed by itself, and in a new session; a real new session in `e2e/agent-browser.spec.ts` |
| AnotherAddressIsAnotherQuestion | covered | `server/test/agentBrowser.test.ts`: AnotherAddressIsAnotherQuestion: another port asks, another file does not |
| PiOutpostItselfIsNeverOpened | covered | `server/test/agentBrowserWire.test.mjs`: PiOutpostItselfIsNeverOpened: the running server's own port; every name of the loopback in `server/test/agentBrowser.test.ts` |
| ThePageCannotLeave | covered | `server/test/agentBrowser.test.ts`: ThePageCannotLeave: a real service that records every connection, tried each way, a worker included; and from a page of an accepted server |
| ALibraryFromACdnIsExplained | covered | `server/test/agentBrowser.test.ts`: ALibraryFromACdnIsExplained |
| AnInstalledLibraryIsLoaded | covered | `server/test/agentBrowser.test.ts`: AnInstalledLibraryIsLoaded: the script of `node_modules` changes the title |
| TheUsersBrowserIsUntouched | covered | `server/test/agentBrowser.test.ts`: TheUsersBrowserIsUntouched: its own profile, no window, no cookie, no port, nothing left. In CI, the machine's clipboard too |
| TheAgentPlaysThePage | covered | `server/test/agentBrowser.test.ts`: TheAgentPlaysThePage: the order is written by the page itself |
| AnErrorOfThePageIsReported | covered | `server/test/agentBrowser.test.ts`: AnErrorOfThePageIsReported: message, file and line, said once |
| AStepThatFailsStopsTheList | covered | `server/test/agentBrowser.test.ts`: AStepThatFailsStopsTheList |
| AScreenshotIsSeenByTheModelAndTheUser | covered | `e2e/agent-browser.spec.ts`: what is typed reaches the page: the picture in what the model was sent, and in the conversation; a JPEG in `server/test/agentBrowser.test.ts` |
| AModelWithoutPicturesIsTold | covered | `server/test/agentBrowser.test.ts`: AModelWithoutPicturesIsTold; and through a server in `e2e/agent-browser.spec.ts` |
| ThePageIsSeenLive | covered | `e2e/agent-browser.spec.ts`: the user is asked, sees the agent play: pointer, new picture, no reload; `ui/src/components/BrowserPanel.test.tsx` |
| StopClosesTheBrowser | covered | `e2e/agent-browser.spec.ts`: Stop ends it during a step; `server/test/agentBrowser.test.ts` for the time it takes and the profile |
| AnotherProjectDoesNotShowIt | covered | `e2e/agent-browser.spec.ts`: another project does not show the page, which is there on return |
| NoBrowserIsLeftBehind | covered | `server/test/agentBrowser.test.ts`: NoBrowserIsLeftBehind: after the idle time and with the session; with the server in `e2e/agent-browser.spec.ts` where a server can be asked to stop, not on Windows, where AKilledServerLeavesNoProfileForLong holds |
| AClickInThePanelReachesThePage | covered | `e2e/agent-browser.spec.ts`: the user is asked, sees the agent play, plays: on a real page, smaller than it is; typing in the next test; a finger in the last |
| TheAgentWaitsForThePage | covered | `server/test/agentBrowser.test.ts`: TheAgentWaitsForThePage |
| ThePageIsGivenBack | covered | `server/test/agentBrowser.test.ts`: ThePageIsGivenBack: by a message, with keys still on their way too; by the button in `e2e/agent-browser.spec.ts` |
| AForgottenPageDoesNotHoldTheAgent | covered | `server/test/agentBrowser.test.ts`: AForgottenPageDoesNotHoldTheAgent, with a shorter time |
| TheAgentLearnsWhatWasClicked | covered | `server/test/agentBrowser.test.ts`: TheAgentLearnsWhatWasClicked: the clicks in order, and the error |
| AMessageCarriesWhatTheUserDid | covered | `e2e/agent-browser.spec.ts`: the user is asked … and is told of by their next message: what the model was sent, and a conversation that does not show it, reloaded too |
| APasswordIsNotToldToTheAgent | covered | `e2e/agent-browser.spec.ts`: a password reaches nothing else: what the model was sent, every file of the session, the server's log, every message to the interface |
