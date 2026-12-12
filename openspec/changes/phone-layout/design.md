# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `App.tsx` already switches a few behaviours at 768 px through three separate media checks
  (`isNarrowViewport`, `closeSidebarIfDrawer`, the viewer's own). They can disagree.
- `Header` owns its menus, and each menu owns both its button and its dropdown (`SessionMenu`,
  `TreeMenu`, `ConversationFilterMenu`, `SettingsMenu`, `ProjectMenu`, `GitMenu`, `ThemeToggle`).
- The same component renders the standalone interface and the widget in a shadow root, told apart by
  `embedded`.
- The composer is kept mounted while a question is shown, so a draft survives. The terminal panel is
  kept mounted while minimised, so its processes survive. Both must stay true.
- The sign-in page reads `#token=` and `#pair=` from the address. History entries must not disturb it.

## Goals / Non-Goals

**Goals:** one source for "is this the phone shell"; menu contents usable in a dropdown and in a
sheet, so the desktop header change that follows reuses them; no second copy of any feature.

**Non-Goals:** taking over the fork's visual restyle, its home page, or its session features; a
native app; notifications on the phone.

## Decisions

**One hook decides.** `useViewport()` returns the phone class and whether the main pointer is touch,
from `(max-width: 767px)` and `(pointer: coarse)`. `App` computes `phone = !embedded && viewport.phone`
and passes it down; the private checks go. Width selects the shell and the pointer selects what Enter
does, because a narrow window on a computer still has a keyboard. *Rejected:* CSS alone, since the
phone shell changes structure, focus order and history, not only sizes.

**One surface value, not one flag per panel.** On the phone, `surface` is
`chat | files | sessions | plan | terminal`. What is opened over it (a file, a commit, the outcome, a
sheet) keeps the state it has on the wider layouts, and registers as a layer while shown
(`phoneLayers`). The stack orders the layers and mirrors them in the history; it never decides what is
rendered, so the two cannot contradict each other. Deriving the current entry from several booleans is
how the fork does it, and it is the source of "two panels open" states.

**The conversation stays mounted under a surface**, made `inert`, not unmounted: its scroll position,
the composer draft and streaming are then preserved for free.

**The viewer, the terminal and the tree move, they are not duplicated.** Each keeps one instance, in
the same place in the React tree, and is positioned over the page on the phone. Rendering it in two
branches would remount it on rotation and lose unsaved edits and terminal buffers.

**`Sheet` starts from the fork's component** (focus trap, stacking, focus return, shadow-root aware),
which is MIT licensed. Files that start from its code say so in their header comment. The scroll lock
on `body` is dropped: the shell never scrolls the page.

**Back uses history entries on the same address.** Opening a layer pushes one entry, closing it from
the interface goes back, and `popstate` closes the top layer. The address never changes, so the
pairing and token fragments are untouched, and a reload opens the conversation. A change of session or
project empties the stack. *Rejected:* routes in the address, which would end up in shared links.

**Menus are split into a trigger and its content.** The content takes no position and no width. The
dropdowns render it as today; the phone renders it in a surface or a sheet. Their tests stay as they are.

**The header state is one function** of connection, pending requests and streaming, in that order,
used by the header and the mark on Chat, so the two cannot disagree.

**Keyboard.** `interactive-widget=resizes-content` covers Android. On iOS the shell pads itself with
the part of the layout viewport hidden below the visual viewport, ignored while pinch-zoomed. The
shell is `100dvh`.

**The page holds still.** With its keyboard open, iOS pans the visible area over the page, header
included, in two ways no style prevents. A drag where nothing scrolls is refused (`touchmove`), and a
field taking the focus is moved out of the page for the frame in which iOS decides where to pan; the
shell then shrinks above the keyboard, which is what brings the field into view. Found on a real
iPhone: no engine Playwright drives does this.

**The shell's lock opens a sheet**, not the dropdown, which is wider than the space beside the lock.
The sheet also says what the check found: elsewhere that is a tooltip, which touch does not have.

**The session's usage is in the actions sheet**, the model row having no width for it.

**Terminal keys** send the same bytes as a keyboard through the existing input path. Control is
sticky for one character.

**Choices shown once.** The text's option lines are dropped only if each one matches the offered
control of the same number. The list may be shorter than the controls, because some extensions add one
of their own ("Type something."). Any other difference keeps the text whole: showing twice is a
nuisance, hiding something the agent said is a fault. Where checkboxes replace typed numbers, the
instruction to type them goes with the list.

**Amber for requests**, as the project menu already uses it for "waiting for you".

**Left out of the mock-up:** "Write another answer". Not every extension accepts a free answer to a
list of choices, so a general button would send answers the extension refuses. Those that do accept
one already offer it among their choices, which stays.

## Risks / Trade-offs

- [Desktop regressions from splitting the menus] → the split lands first, alone, with the existing
  tests untouched.
- [iOS Safari differs from Playwright's WebKit on the keyboard, the back gesture and safe areas] →
  automated tests cover the arithmetic and the history; the rest is checked on a real iPhone, by
  Tailscale, before the change is called done.
- [xterm on a phone keyboard: autocorrect and composition] → checked on the device; if typing is not
  reliable, it is reported rather than hidden.
- [The history stack and the surface drifting apart after quick taps] → the interface's state is the
  only truth and history is brought back in step after it; a test drives both with random sequences.

## Migration Plan

Stacked on `connect-a-phone` (#683), merged after it. Nothing is stored and nothing is configured:
reverting the change restores today's layout.
