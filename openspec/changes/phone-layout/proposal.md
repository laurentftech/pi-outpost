# Proposal

## Why

A phone can now be paired with a server in one step, but the interface it opens is the desktop one
squeezed. At 390 px wide, 15 of 16 visible controls are under 44 px, the `⋯` menu unfolds into three
rows, files open in a partial drawer over the conversation, and Enter sends with no way to start a
new line. iOS also zooms the page when the composer (15 px text) takes focus.

The fork `hhaswan/pi-outpost-redesign` solved most of this well. A clickable mock-up built from it
was tried and approved on 2026-12-12; this change builds it for the standalone interface.

## What Changes

- On a phone-width screen, the standalone interface gets its own shell:
  - a one-row header with the session's name, the project and the agent's state in words;
  - a bottom bar (Chat, Files, Sessions, Plan, and Terminal when enabled), each opening full screen;
  - a `⋯` sheet holding the other actions, grouped and named with verbs.
- Files, commits, history, the plan, the outcome and the terminal open full screen. The system's
  back gesture closes the top one instead of leaving the app.
- A mark on Chat says when the agent waits while another surface is open.
- On touch screens, Enter starts a new line and the button sends; text fields no longer make iOS zoom.
- **On every screen size**, a question from the agent stands out in colour, and choices repeated in
  its text are shown once.
- **On every screen size**, a question answered on one device disappears from the others.
- The fork and its author are credited in Settings and in the files that start from its code.

Not in this change: the desktop header, the tablet layout and the embedded widget. The desktop header
follows in a change of its own, reusing the pieces built here.

## Capabilities

### New Capabilities

- `phone-layout`: how the standalone interface arranges itself on a phone-width screen and answers touch.

### Modified Capabilities

- `extension-question-context`: questions stand out from the conversation, repeated choices are shown once, and a settled question leaves every page.
- `settings-credits`: acknowledge the fork the phone layout comes from.

## Impact

- `ui/src/App.tsx` (shell), `ui/src/components/Header.tsx` and its menus (their contents become usable
  outside a dropdown), `Composer`, `ModelBar`, `TerminalPanel`, `FileViewer`, `WorkPlanPanel`,
  `ExtensionDialog`, `ExtensionApprovalDialog`, `SandboxGrantDialog`, `Credits`.
- `web/index.html` and `web/src/index.css`: viewport, safe areas, dynamic height.
- One server message, `extension_ui_settled`: a question answered on one device, or withdrawn, leaves the
  others. No configuration change, and no new dependency.
- Docs: `docs/features.md`, `docs/how-to.md`.
