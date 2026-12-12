# Tasks

## 1. Shared pieces, no visible change

- [x] 1.1 Add `useViewport` and replace the private width checks in `App`; verify with unit tests for both queries and the existing narrow-window tests unchanged
- [x] 1.2 Split the sessions, tree, filter, theme, project, git and settings menus into a trigger and its content; verify that their existing tests and the header e2e tests pass without edits
- [x] 1.3 Add the one-colour stroke icon set the shell and the sheet use; verify every icon is hidden from assistive technology and its control is named

## 2. The agent's requests, every screen size

- [x] 2.1 Show repeated choices once; verify with the three `ChoicesAreShownOnce` scenarios and an answer read back by the fake extension
- [x] 2.2 Give questions, permissions and approvals the amber surface; verify measured contrast in both themes, in a browser
- [x] 2.3 Make request controls and fields touch-sized on a phone; verify measured boxes, and that the 40% height and visible sandbox decisions still hold

## 3. The phone shell

- [x] 3.1 Add the surface state and the history that follows it; verify with unit tests including random sequences of open, back, close and switch
- [x] 3.2 Add `Sheet`, the phone header and the bottom navigation, with the waiting mark; verify each state with component tests and the header's order of precedence
- [x] 3.3 Wire the shell in `App`: Files, Sessions and Plan as surfaces, the conversation kept mounted and inert; verify scroll position, draft and rotation in a browser
- [x] 3.4 Add the `⋯` sheet; verify against the desktop header's own list of actions that none is missing, rather than a list kept by the test
- [x] 3.5 Set the viewport, dynamic height, safe areas and keyboard inset; verify with emulated insets and a shrunken visual viewport

## 4. Composer, files and terminal

- [x] 4.1 Make Enter follow the pointer, with a matching placeholder, 16 px text and a compact model row; verify the three `TouchComposer` scenarios
- [x] 4.2 Open files, commits, history, outcome and analysis full screen with a scrollable toolbar; verify from Files and from a reply, with unsaved edits and with a file deleted on disk
- [x] 4.3 Open the terminal full screen with the extra keys; verify the bytes a real shell receives and a process that survives leaving

## 5. Credit and documentation

- [x] 5.1 Credit the fork in Credits and in the header of files started from its code; verify with the Credits test
- [x] 5.2 Describe the phone layout in `docs/features.md` and `docs/how-to.md`; verify links and that each sentence matches the running app

## 6. Integration

- [x] 6.1 Drive the built standalone app at 320, 390 and 430 px in Chromium and WebKit, light and dark: every surface, then a destructive pass (quick taps, project switch mid-request, file deleted, server stopped); fix what breaks
- [x] 6.2 Check that the widget and the 768 px and 1280 px layouts match screenshots taken before the change, the requests' colour and repeated choices excepted
- [ ] 6.3 Have it tried on a real iPhone by Tailscale with a real agent: keyboard, edge swipe, notch, long conversation, terminal typing
- [x] 6.4 Write `scenario-coverage.md`; verify with `npm run check:scenarios` and `openspec validate phone-layout --strict`

## Workflow follow-up

- Open the pull request once #683 is merged.
- Archive from `main` after the merge.
- Next change: the desktop header, reusing the header state, the split menus and the icons.
