# Scenario coverage — poster-paste

Every `#### Scenario:` of the delta spec (17), the test that would fail if its contract broke, and what it asserts. The e2e tests run on Chromium in the MCP host frame Claude Desktop uses, with real key presses and the browser's real clipboard filled from another page. A last test, "Monkey", pastes in a burst, after an undo and while a picture is being scaled. Not covered by a test: Word's own clipboard on a Mac (task 3.1).

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| TextIsPastedOnThePage | covered | `e2e/mcp-poster-paste.spec.ts` — "TextIsPastedOnThePage…": ⌘V with the title selected adds one box centred on the page (±5 px), the grid's box is unchanged, one undo removes it and redo restores it. |
| WordTextKeepsItsLook | covered | `e2e/mcp-poster-paste.spec.ts` — "…WordTextKeepsItsLook": computed font, 16 px size, bold and red read in the canvas; the saved poster holds the text and no `Mso`/`mso-`/`<o:p`. `posters/test/paste.test.ts` — same name: each run's look, with the font from Word's stylesheet only. |
| WordParagraphsAndListsKeepTheirLines | covered | `posters/test/paste.test.ts` — same name: exact lines for paragraphs, a blank one, Word's bullet and number, nested web lists with `start`; the marker takes the paragraph's font, not Symbol. |
| PastedMarkupBringsNothingElse | covered | `posters/test/paste.test.ts` — same name: the exact markup written from a passage with an event attribute, a `javascript:` link, a script, a remote image and a hidden span. |
| WordTextWinsOverItsPicture | covered | `posters/test/paste.test.ts` — same name: HTML text with a picture file reads as text; an `<img>` alone with a file reads as that file. |
| APastedTextIsOneBlock | covered | `e2e/mcp-poster-paste.spec.ts` — same name: a press on the bold run selects the box, Format shows OpenDyslexic, and choosing Verdana changes the bold run's computed font. |
| TextIsPastedIntoATextBeingCorrected | covered | `e2e/mcp-poster-paste.spec.ts` — same name: exact text, OpenDyslexic, 28 px, the paragraph's green, bold kept; the saved text is inside one `<p class="note">`. |
| APictureIsPastedIntoTheSelectedSlot | covered | `e2e/mcp-poster-paste.spec.ts` — "APictureIsPastedOnThePage and APictureIsPastedIntoTheSelectedSlot": the frame holds the PNG scaled to 1200 × 600, without its border. |
| APictureIsPastedOnThePage | covered | `e2e/mcp-poster-paste.spec.ts` — same test: two more pastes give two loose pictures at different places, and the frame's picture is unchanged. |
| APicturePastedWhileCorrectingGoesOnThePage | covered | `e2e/mcp-poster-paste.spec.ts` — same name: one picture on the page, none in the paragraph, whose text is unchanged. |
| ThePressOnAPictureTakesTheKeyboard | covered | `e2e/mcp-poster-paste.spec.ts` — same name: focus in a host textarea, a press on the frame, ⌘V fills the frame. |
| WhatCouldNotComeAlongIsSaid | covered | `e2e/mcp-poster-paste.spec.ts` — same name: the status names NoSuchFont and says to paste pictures on their own; an unusable clipboard gives "Nothing to paste here" and no new box. |
| ACopiedElementIsAddedBesideIt | covered | `e2e/mcp-poster-paste.spec.ts` — "ACopiedElementIsAddedBesideIt and WhatWasCopiedLastIsPasted": two pastes give copies of the same size at +24 and +48 px, and the other card's box is unchanged. |
| WhatWasCopiedLastIsPasted | covered | `e2e/mcp-poster-paste.spec.ts` — same test: a sentence copied on another page since is pasted, and there is no fourth card. |
| ACopiedThenDeletedElementIsPasted | covered | `e2e/mcp-poster-paste.spec.ts` — same name: after Delete and ⌘V, one star of the same size with a computed green fill. |
| AFieldTakesItsOwnPaste | covered | `e2e/mcp-poster-paste.spec.ts` — "AFieldTakesItsOwnPaste and OpenDyslexicIsOffered": a pasted colour code turns the title green, and no text box is added. |
| OpenDyslexicIsOffered | covered | `e2e/mcp-poster-paste.spec.ts` — same test: choosing OpenDyslexic in the list changes the title's computed font. |
