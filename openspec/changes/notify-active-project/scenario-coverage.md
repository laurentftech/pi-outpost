# Scenario coverage

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| TheOnlyProjectAsksWhileUnattended | covered | `ui/src/useWorkspaceNotifications.test.ts`: one notification, exact title and body, not repeated by a second report; `e2e/system-notifications.spec.ts`: a real extension question in the only project, whose text is absent from the notification |
| AlreadySeenIsNotNotified | covered | `ui/src/useWorkspaceNotifications.test.ts`: seen in the foreground then hidden, nothing; the next wait notifies. `e2e/system-notifications.spec.ts` leaves the page on a pending question |
| AnotherWindowInUse | covered | `ui/src/useWorkspaceNotifications.test.ts`: visible without the focus, notified; `e2e/system-notifications.spec.ts`: a real question while the page is visible without the focus |
| NotificationBringsTheWindowForward | covered | `ui/src/useWorkspaceNotifications.test.ts`: the notification's click handler focuses the window and shows its workspace, and only then |
| AllowNotifications | covered | `ui/src/components/NotificationSettings.test.tsx`: asked once, on the click, then a notification; `e2e/system-notifications.spec.ts` through the real Settings menu |
| OpeningSettingsDoesNotAsk | covered | `ui/src/components/NotificationSettings.test.tsx`: no request, nothing raised; `e2e/system-notifications.spec.ts` counts requests after opening |
| BlockedNotificationsAreExplained | covered | `ui/src/components/NotificationSettings.test.tsx`: the wording and the absence of a button |
| UnavailableNotificationsAreExplained | covered | `ui/src/components/NotificationSettings.test.tsx`: no API, insecure address, and a browser whose constructor throws |
| OfferedOnOpening | covered | `ui/src/components/NotificationOffer.test.tsx`: at once, nothing asked before the click, still there if not answered; `e2e/system-notifications.spec.ts` in the application |
| OfferedOnce | covered | `ui/src/components/NotificationOffer.test.tsx`: declined, or the browser's question closed, then opened again; `e2e/system-notifications.spec.ts`: declined, then a page reload |
| NothingToOffer | covered | `ui/src/components/NotificationOffer.test.tsx`: allowed, blocked, insecure address |
| NotificationOnlyWhenUnattended | covered | `ui/src/useWorkspaceNotifications.test.ts`: in the foreground, the one in view never notifies, even once left; the other does, once, and its click opens it; `e2e/system-notifications.spec.ts`: a real question in a second project, the click showing it |
| APendingQuestionIsNotDiscarded | covered | `server/test/multiProjectWorkspaces.test.mjs`: a question raised in a background project waits there |
| AnsweringAfterSwitchingBack | covered | `server/test/multiProjectWorkspaces.test.mjs`: same test, answered on return, the turn resumes |
| ReviewReadySelectorStatePersistsAcrossSelection | covered | `server/test/multiProjectWorkspaces.test.mjs`: selection never acknowledges review readiness; `e2e/review-ready.spec.ts` |
| ReviewNotificationContainsNoWorkspaceContent | covered | `ui/src/useWorkspaceNotifications.test.ts`: exact titles and bodies |
| NothingInterruptsTheCurrentWorkspace | covered | `ui/src/components/ProjectMenu.test.tsx`: counted without moving the focus; `e2e/system-notifications.spec.ts`: the other project's question is absent from the page until the click |
| TwoWorkspacesNeedAttentionAtOnce | covered | `ui/src/useWorkspaceNotifications.test.ts`: one ready for review, one waiting, each named |
| TwoWorkspacesWaitingAtOnce | covered | `ui/src/useWorkspaceNotifications.test.ts`: names each waiting project when two ask at once |
| NotificationCarriesNoContent | covered | `ui/src/useWorkspaceNotifications.test.ts`: exact title and body; `e2e/system-notifications.spec.ts`: a question whose secret detail is absent from the notification |
| SelectingDoesNotAcknowledge | covered | `ui/src/useWorkspaceNotifications.test.ts`: selected then left, not notified again; `server/test/multiProjectWorkspaces.test.mjs`: still ready for review |

`visibilityState`, the focus and the permission answer are simulated in the e2e test: a headless browser has neither a background
nor a prompt. That the operating system displays the notification is not covered by an automated test.
