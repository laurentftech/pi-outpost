# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/phone-layout/`. Tests carry the scenario's name in
their title unless another is quoted. `e2e/phone-layout.spec.ts` drives a phone-sized touch browser against a real
server, a real terminal and a scripted agent (`e2e/fixtures/phone-world.ts`).

## phone-layout

| Scenario | Status | Evidence |
| --- | --- | --- |
| ThePhoneShellFillsTheScreen | covered | `e2e/phone-layout.spec.ts`: header height, bar position, scroll width at 390 and 320 px |
| WiderLayoutsAreUnchanged | covered | `e2e/phone-layout.spec.ts`: 768 px: no bottom bar, the usual header |
| TheWidgetKeepsItsLayout | covered | `e2e/phone-layout.spec.ts`: the widget 390 px wide in its host page; unit: `ui/src/App.test.tsx` ("in a widget below md, opening a file from the Files drawer closes the drawer") |
| RotatingKeepsTheWork | covered | `e2e/phone-layout.spec.ts`: 390 to 900 px and back with a draft and unsaved edits; also `e2e/work-plan.spec.ts` for the plan |
| TheStateFollowsTheAgent | covered | `e2e/phone-layout.spec.ts`: a scripted agent works, asks, is answered, works and ends; the live region's changes are recorded in order. Order of precedence: `ui/src/App.test.tsx` |
| ALostConnectionIsSaid | covered | `e2e/phone-layout.spec.ts`: the socket is cut, then restored |
| LongNamesLeaveTheStateReadable | covered | `e2e/phone-layout.spec.ts`: 320 px; the first message as the name: `ui/src/App.test.tsx` ("names a conversation after its first message…") |
| SwitchProjectFromTheHeader | covered | `e2e/phone-layout.spec.ts`: two projects on one server: conversation, files and sessions of the second |
| APinnedProjectOffersNoSwitch | covered | `ui/src/App.test.tsx`, the whole interface on a phone-width screen |
| OpenAndReturn | covered | `e2e/phone-layout.spec.ts`: `scrollTop` equal before and after Files, Sessions, Chat |
| TerminalOnlyWhenEnabled | covered | `ui/src/App.test.tsx`, the whole interface on a phone-width screen |
| PlanShowsProgress | covered | `e2e/phone-layout.spec.ts`: no plan, then two of four from the agent's own tool call |
| SwitchSessionReturnsToTheConversation | covered | `e2e/phone-layout.spec.ts`: the session chosen is the one shown |
| AskedWhileReadingAFile | covered | `e2e/phone-layout.spec.ts`: the question arrives from the agent while a file is open |
| TheMarkGoesWithTheAnswer | covered | `e2e/phone-layout.spec.ts`: answered by the user, then withdrawn by the agent |
| BackPeelsOneLayer | covered | `e2e/phone-layout.spec.ts`: browser back, then Escape; focus returns to the row |
| GoingBackKeepsUnsavedEdits | covered | `e2e/phone-layout.spec.ts`: the edit is there when the file is opened again |
| QuickTapsLeaveNoStaleSurface | covered | `e2e/phone-layout.spec.ts`: seeded bursts of taps and back, dispatched at once |
| OpenAFileFromAReply | covered | `e2e/phone-layout.spec.ts`: `scrollTop` equal after going back |
| EveryViewerControlIsReachable | covered | `e2e/phone-layout.spec.ts`: the wide toolbar's controls are the expected list; each is reached at 320 px |
| ADeletedFileSaysSo | covered | `e2e/phone-layout.spec.ts`: deleted on disk between the row and the tap |
| EveryHeaderActionHasAPlace | covered | `e2e/phone-layout.spec.ts`: the expected list is read off the wide header, and an unnamed control fails |
| AbsentActionsStayAbsent | covered | `ui/src/App.test.tsx`, the whole interface on a phone-width screen |
| ExtensionStatusesAreReadable | covered | `e2e/phone-layout.spec.ts`: updated from another client while the sheet is open |
| TheShellLockOpensASheet | covered | `e2e/phone-layout.spec.ts`: 320 px, a confined shell; content: `ui/src/App.test.tsx` ("opens the shell's lock in a sheet…") |
| KeysReachTheShell | covered | `e2e/phone-layout.spec.ts`: a program prints the bytes it reads from a real terminal; unit: `ui/src/util/terminalKeys.test.ts` |
| LeavingKeepsTheProcess | covered | `e2e/phone-layout.spec.ts`: the same program answers after a visit to Chat |
| ResourcesOpenOneAtATime | covered | `e2e/phone-layout.spec.ts`: a repository of 24 skills, at 390 and 320 px, with the back gesture and Escape; unit: `ui/src/components/AgentResourceManager.test.tsx` (an entry that leaves the inventory hands back the list) |
| ControlsFitAThumb | covered | `e2e/phone-layout.spec.ts`: every visible control measured on each surface, sheet and question |
| FocusingAFieldDoesNotZoom | covered | `e2e/phone-layout.spec.ts`: computed sizes, sign-in included; the viewport allows zooming |
| EveryPhoneSurfaceReads | covered | `e2e/accessibility.spec.ts`: axe over 16 screens in each theme |
| ReducedMotionStopsAnimations | covered | `e2e/accessibility.spec.ts`: computed style of the three animations under `prefers-reduced-motion` |
| EnterStartsALineOnTouch | covered | `e2e/phone-layout.spec.ts`: the agent echoes the message it received |
| EditingASentMessageFits | covered | `e2e/phone-layout.spec.ts`: measured at 390 and 320 px, then with the page shortened as by a keyboard; unit: `ui/src/components/UserMessage.test.tsx`, `ui/src/usePageStill.test.ts` |
| ANarrowWindowWithAMouseStillSends | covered | `e2e/phone-layout.spec.ts`: 390 px with a fine pointer |
| CompletionsStillTakeEnter | covered | `e2e/phone-layout.spec.ts`: a command list on a touch screen |
| TypingKeepsTheComposerVisible | covered | `e2e/phone-layout.spec.ts`: a page resized by the keyboard, and a visual viewport shrunk over it; unit: `ui/src/useKeyboardFrame.test.ts` |
| TheHeaderHoldsStill | covered | `e2e/phone-layout.spec.ts`: touches dispatched by the browser; unit: `ui/src/usePageStill.test.ts`. Neither engine pans the page as iOS does with its keyboard open: checked by hand on an iPhone (task 6.3) |
| SafeAreasAreRespected | covered | `e2e/phone-layout.spec.ts`: insets emulated by Chromium |

## extension-question-context

| Scenario | Status | Evidence |
| --- | --- | --- |
| ARequestIsDistinctInBothThemes | covered | Computed colours in both themes: `e2e/phone-layout.spec.ts` (question, phone and wide), `e2e/sandbox-question-context.spec.ts` (sandbox permission), `e2e/extension-approval.spec.ts` (extension approval) |
| ARepeatedListIsDropped | covered | `ui/src/components/ExtensionDialog.test.tsx` |
| OtherContextStays | covered | `ui/src/components/ExtensionDialog.test.tsx` |
| APartialMatchIsKept | covered | `ui/src/components/ExtensionDialog.test.tsx`, one case per kind of difference |
| AnsweredOnAnotherPage | covered | `server/test/extensionQuestionReconnect.test.mjs`: two sockets, both runtimes; `e2e/phone-layout.spec.ts` (TheMarkGoesWithTheAnswer): answered from another client |
| WithdrawnByItsExtension | covered | `server/test/extensionUiBridge.test.ts` (settled once, timeout and withdrawal); `ui/src/useAgent.test.ts` (the next question stays answerable); `e2e/phone-layout.spec.ts`: withdrawn under a real agent turn |

## settings-credits

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheForkIsAcknowledged | covered | `ui/src/components/SettingsMenu.test.tsx` (named in a comment of the Credits test: role and link) |

## responsive-question-choices

| Scenario | Status | Evidence |
| --- | --- | --- |
| LongSandboxRequestsKeepContextAndDecisionsVisible | covered | `e2e/sandbox-question-context.spec.ts`: both decisions, read and resized to 390 px |
| AnswersLineUpOnAPhone | covered | `e2e/sandbox-question-context.spec.ts`: measured boxes of the five answers and of the details |
