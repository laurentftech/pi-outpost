# Proposal

## Why

A teacher prepares her worksheets in Word, in the OpenDyslexic font, and her posters with Claude on a Mac. She wants to carry sentences and pictures from one to the other with copy and paste, and it does nothing: with an element of the poster selected, the editor receives the paste and ignores it. With a text being corrected, Word's text comes in with all of Word's markup, and a picture lands inside the text at full size. Copying an element of the poster does work, but the copy sits exactly over the original, so it cannot be seen.

## What Changes

- **Text is pasted on the page** as a text box, or into the text being corrected. It keeps its font, bold, italic and underline; on the page, its size and colours too. Nothing else of Word's markup comes along.
- **A picture is pasted** into the selected frame while it is empty, else on the page, as a dropped picture is.
- **Text wins over its own picture**: Word puts both on the clipboard.
- **What could not come along is said**: a font this computer does not have, pictures inside a copied text, a text taller than the page.
- **A copied element** is added a little below and to the right of the original, and what was copied last, in the poster or elsewhere, is what is pasted.
- **OpenDyslexic** is offered in the Format panel's font list.

Out of scope: embedding fonts in the poster, cutting, pasting an element into another poster (its text is pasted), tables as tables.

## Capabilities

### Modified Capabilities
- `poster-elements`: pasting text and pictures, copying elements, the OpenDyslexic font.

## Impact

- `posters/src/paste.ts` (new): reads the clipboard. `posters/src/editor.ts`: copy and paste events, the pasted run component, the font list.
- All three hosts share the editor, so the Claude extension, pi-outpost's file viewer and the Open WebUI embed gain it alike.
- Tests: `posters/test/paste.test.ts`, `e2e/mcp-poster-paste.spec.ts`. Probe: `scripts/probes/poster-paste.mts`.
- Docs: `docs/claude-desktop.md`, `docs/features.md`, `docs/openwebui.md`.
