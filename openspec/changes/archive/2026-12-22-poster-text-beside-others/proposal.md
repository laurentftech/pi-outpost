# Proposal

## Why

A teacher could not correct the lines of a worksheet: each was a box to tick, drawn with an empty `<span>`, followed by words. GrapesJS takes an element for a text only when it holds nothing but texts and a few tags, so those lines could be moved but never edited. Words beside a picture or an icon, and every table cell, had the same fault.

## What Changes

- Words beside an empty element, an icon or a picture, and in a table's cell, are corrected by a double-click like any text.

## Capabilities

### Modified Capabilities
- `poster-editor`: which texts are corrected in place.

## Impact

`posters/src/editor.ts`, used by Claude Desktop, pi-outpost and Open WebUI.
