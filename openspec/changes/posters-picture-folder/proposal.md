# Proposal

## Why

Someone wants a border of her own pictures around a poster, attaches them to her message in Claude Desktop, and gets empty frames. Claude sees an attached picture but can only send text to an extension, so the Posters extension never receives it. Filling a frame by hand works for one photo, not for a border. Where Claude has another tool with access to files it can find a way round; without one it cannot.

The pictures need a place both sides can reach: the person puts them there, Claude places them by name.

## What Changes

- **A picture folder**, `Images`, inside the posters folder and shared by every poster. Files can be put there from the Finder or the Explorer.
- **A picture card**, `show_pictures`: Claude shows it in the conversation, before any poster exists if need be. The person drops several files on it at once; each is shrunk and kept in `Images`. The editor's Insert menu opens the same panel.
- **Claude lists and looks at them** with `list_pictures`, and places them itself by writing their marker, in the markup or the stylesheet.
- **Decorating last works as well**: Claude adds the pictures to a poster already made and retouched, keeping the person's touch-ups and covering no text.
- **Pictures are removed from the card**, one or several, after a confirmation. Posters already holding them keep them.
- **A repeated picture is stored once** when it is written in the stylesheet, which the guidance teaches for borders.
- **Attached pictures are answered**: the tools' descriptions tell Claude to show the card and say why, instead of leaving empty frames unexplained.

Out of scope: receiving the attachment itself (no host passes it to an extension), pictures in Open WebUI, renaming pictures from the card, SVG files put in the folder by hand, generating pictures.

## Capabilities

### Modified Capabilities
- `mcp-poster-app`: the picture folder, its card, the tools that list, show and place pictures.

## Impact

- `mcp/src/posters/`: a picture store beside `store.ts`, two tools for the model and app-only ones for the view in `server.ts`.
- `mcp/viewer/poster.ts`: the card, and `pictureCard.ts`, the card, also given to the editor.
- `posters/src/editor.ts`: a place for a host's own picture panel, opened from the Insert menu.
- `posters/src/markers.ts`: the folder marker. `posters/src/guide.ts`: one sentence, shared by the three hosts, that says no more than is true in each.
- Tests: `mcp/test/posters.test.ts`, `posters/test/`, a new `e2e/mcp-poster-pictures.spec.ts`.
- Docs: `docs/claude-desktop.md`, `CHANGELOG.md`.
- No new permission: the server still reads and writes only the folder the person chose.
