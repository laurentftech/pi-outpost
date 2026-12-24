# Tasks

## 1. The folder
- [x] 1.1 Picture store: list, read and add in `Images`, with design 7's guard. Verify in `mcp/test/posters.test.ts`.
- [x] 1.2 Prepared copies in `.posters/.pictures`, dropped once the file changes. Verify in `mcp/test/posters.test.ts`.
- [x] 1.3 Remove, refusing a file changed since it was shown. Verify in `mcp/test/posters.test.ts`.

## 2. The model's side
- [x] 2.1 Folder marker: encoding, replacement in markup and stylesheet, refusals. Verify in `posters/test/` and `mcp/test/posters.test.ts`.
- [x] 2.2 `list_pictures`, with the pictures asked for as images. Small copies of 400 pixels, WebP.
- [x] 2.3 Tool descriptions and the shared guide's sentence; the pi-outpost skill and Open WebUI still say what is true for them.

## 3. The card
- [x] 3.1 `show_pictures` and its app-only tools; the card in the view: drop, choose, refusals, preparation.
- [x] 3.2 Context to the model where declared, and the sentence shown everywhere.
- [x] 3.3 The panel from the editor's Insert menu, through a `picturePanel` of the host interface.
- [x] 3.4 Selection and removal in the card, with its confirmation.

## 4. Proof in the running app
- [x] 4.1 `e2e/mcp-poster-pictures.spec.ts`: every scenario of the card, then a pass meant to break it (double drops, a file deleted while the card is open, a poster shown meanwhile).
- [x] 4.2 `scenario-coverage.md`, `npm run check:scenarios`, strict validation.

## 5. Real use
- [x] 5.1 In Claude Desktop, decorating a poster with pictures from the folder. Tried by the maintainer on 2026-12-24: it worked. Not reported separately: several files dropped at once, light and dark, eight pictures looked at in one answer.
- [x] 5.2 The original request, with a model that has no file access: pictures attached, "put them all around the poster", for a new poster and for a finished one. Run in Claude Code's command line (`live-run.md`); not yet confirmed in Claude Desktop with a free account.

## 6. Documentation
- [x] 6.1 `docs/claude-desktop.md` (the folder, the card, the sentence saying Claude cannot place a picture) and `CHANGELOG.md`.
