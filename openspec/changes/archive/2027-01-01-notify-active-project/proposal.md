## Why

A system notification is raised only for a project other than the one in view. With a single project open and the
browser in the background, nothing says that the agent is waiting for an answer. Nor is there any way, from the
application, to allow notifications: it never asks, so they stay off unless the user finds the browser's own setting.

## What Changes

- The project in view raises the same notification as the others while the document is unattended.
- What the user could already see before leaving the document is not notified afterwards.
- Settings gets a **Notifications** section: allow them, try one, or read why they are not available.
- Clicking a notification brings the application's window forward and shows its project.
- A project other than the one shown notifies even while the page is in front: its question is out of sight.
- A page still on screen while another window has the focus counts as unattended.
- A band above the conversation offers notifications once, on opening: nobody looks in Settings for what they do not know exists.

Unchanged: nothing is raised for what the user has in front of them, permission is never requested without a click,
and no notification carries workspace content. A turn that merely ends still raises none. There is no notification history.

## Impact

- `ui/src/useWorkspaceNotifications.ts`, `ui/src/components/NotificationSettings.tsx`, `ui/src/components/NotificationOffer.tsx`, `ui/src/components/SettingsMenu.tsx`
- No protocol, server or configuration change
