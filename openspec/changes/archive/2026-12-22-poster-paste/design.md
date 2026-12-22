# Design

## Context

`scripts/probes/poster-paste.mts` measured the editor in the frame Claude Desktop uses, with the browser's real clipboard. The `paste` event reaches the canvas document whether or not a text is being corrected; only GrapesJS's text editor listened to it. GrapesJS's own ⌘C and ⌘V copy elements inside the editor without the system clipboard. A font installed on the computer is drawn by its name, on screen and in the picture the Word and PowerPoint exports hold.

## Decisions

### 1. The paste event, not the clipboard API

A sandboxed host frame has no `navigator.clipboard`. The event needs no permission, so there is no "Paste" button: a button could not work in Claude Desktop.

### 2. Pasted text is read and written again, never cleaned

`paste.ts` walks the copied document in an inert one and keeps text runs with six properties: font, size, colour, bold, italic, underline. The markup is then built from those alone. Word's classes, `mso-` declarations, links, scripts and remote pictures cannot get through because nothing copies them. Word may name the font only in its stylesheet, so its rules are matched through a constructed `CSSStyleSheet`, which is applied to nothing.

*Alternative:* sanitising Word's markup. Rejected: every construct not foreseen would stay in the poster.

### 3. Lines are `<br>`, list markers are text

The same markup must stand inside a heading or a paragraph, where a nested `<p>` or `<ul>` would break the page when it is read again. Alignment and hanging indents are lost.

### 4. What all runs share is set on the box

The Format panel reads and changes the selected element. With the font on each run, changing the box's font would change nothing visible. Runs are a component type of their own (class `poster-run`), neither selectable nor draggable, so a press on a word selects its box.

### 5. Into an existing text, its size and colour stay

A 12-point run in a 56-pixel title is never wanted; the font is what the person chose in Word.

### 6. One clipboard

GrapesJS's copy and paste keys are removed. Copying an element writes its text and a token to the system clipboard; a paste holding that token adds the copy. Otherwise an element copied earlier would be pasted beside the text just copied from Word.

### 7. A copy is a sibling, out of the layout

Added to the same parent, the copy still matches rules such as `.cell h2`; positioned absolutely, it moves nothing else. Its place and styles are recorded on copy, since GrapesJS drops an element's styles when it is deleted.

### 8. A press on a picture takes the keyboard

The editor refuses the browser's own press on a picture, which also left the keyboard in the host's message box: the paste went there. The canvas now takes the focus itself.

## Risks

- **Word's real clipboard** is reproduced from its known markup, not recorded on a Mac: to be checked in Claude Desktop with Word (task 3.1).
- **A missing font** is drawn in another one on a computer without it. Said on paste; the Word and PowerPoint exports are pictures, so they are not concerned.
