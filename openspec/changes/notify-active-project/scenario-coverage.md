# Scenario coverage

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| TheOnlyProjectAsksWhileUnattended | covered | `ui/src/useWorkspaceNotifications.test.ts`: one notification, exact title and body, not repeated by a second report; `e2e/system-notifications.spec.ts`: a real extension question in the only project, whose text is absent from the notification |
| AlreadySeenIsNotNotified | covered | `ui/src/useWorkspaceNotifications.test.ts`: seen in the foreground then hidden, nothing; the next wait notifies. `e2e/system-notifications.spec.ts` leaves the page on a pending question |
| NotificationBringsTheWindowForward | covered | `ui/src/useWorkspaceNotifications.test.ts`: the notification's click handler focuses the window, and only then |
| AllowNotifications | covered | `ui/src/components/NotificationSettings.test.tsx`: asked once, on the click, then a notification; `e2e/system-notifications.spec.ts` through the real Settings menu |
| OpeningSettingsDoesNotAsk | covered | `ui/src/components/NotificationSettings.test.tsx`: no request, nothing raised; `e2e/system-notifications.spec.ts` counts requests after opening |
| BlockedNotificationsAreExplained | covered | `ui/src/components/NotificationSettings.test.tsx`: the wording and the absence of a button |
| UnavailableNotificationsAreExplained | covered | `ui/src/components/NotificationSettings.test.tsx`: no API, insecure address, and a browser whose constructor throws |

`visibilityState` and the permission answer are simulated in the e2e test: a headless browser has neither a background
nor a prompt. That the operating system displays the notification is not covered by an automated test.
