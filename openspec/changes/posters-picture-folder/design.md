# Design

## Context

- A tool call carries what the model writes, which is text. An attached picture never reaches the server, on any plan.
- `update_poster` already puts back any picture of the poster its marker names, as many times as the marker is written, in the markup or in a `url()`. Measured on the real server with two pictures of 150 kB: twenty `<img>` make a 4.0 MB file, the same twenty drawn by two stylesheet rules 0.4 MB. A poster may hold 8 MB.
- The editor already has a `pictures` host interface (`list`, `read`), used by pi-outpost for the project's files. The extension does not connect it.
- The server is plain JavaScript in a bundle and cannot resize a picture. The view can: `embeddablePicture`, 1200 px. Its arguments and answers are JSON, so a 20 MB file crosses in parts.

## Decisions

### 1. One folder for all posters, visible

`Images` in the posters folder. The same drawings serve several posters, and the person finds them where the posters are.

*Alternative:* a tray in each poster. Rejected: it needs a poster first, weighs on its 8 MB, and is lost for the next one.

### 2. A card of its own, not only a panel in the editor

The need appears when the pictures are attached, often before there is a poster. `show_pictures` uses the same view resource as `show_poster`; the structured content says which of the two to draw. One bundle, one URI.

In the editor the panel is the host's own element, given through a new `picturePanel` in the editor's host interface. The `pictures` interface pi-outpost uses is a list of project paths a frame may name; it has nothing to add, remove or select with. pi-outpost and Open WebUI do not give the panel, and their menu is unchanged.

### 3. The marker is the file's name

`folder-picture:Rose%20rouge.png`: the name percent-encoded, quotes and parentheses included, so it stands in an attribute and in `url()`. `list_pictures` gives each marker ready to copy. Nothing to number, so a file arriving later changes no other's marker.

The server replaces the markers when it writes, beside `poster-picture:N`. Once written, the picture belongs to the poster: changing or removing the file afterwards changes nothing in it, and the model next reads it as `poster-picture:N`. An unknown name refuses the whole write.

### 4. Prepared by the view, original untouched

The card shrinks what is dropped on it before sending it. For a file put in the folder by hand, it makes on opening a copy of at most 1200 px and a small one to look at, in the hidden `.posters/.pictures` (a name no poster's history can have), keyed by the file's name, size and date. The server embeds the prepared copy when there is one, else the file itself up to 3 MB. Above that it refuses, and tells the model to call `show_pictures`, which prepares it: the refusal has a way out. A model that shows the card and writes again at once would come before the copy: for twenty seconds after the card is shown, the write waits for it.

### 5. Looking costs tokens and has a size limit

`list_pictures` returns names, sizes and markers. Images come only when asked for by name, eight at most as for `see_pictures`, from the small copies.

### 6. Telling Claude the pictures are there

After a drop the view calls `updateModelContext` where the host declares it, so the next message finds Claude informed. It does not call `sendMessage`: a message in the person's name is theirs to write. In every host the card also says what to ask next, so nothing depends on the capability.

### 7. Same guard as dropped posters

Names only, never paths. Regular files directly in `Images`; links and hidden files ignored; opened once, without following links, measured and read through the same handle. PNG, JPEG, GIF and WebP, recognised by their first bytes and not their extension. `Images` itself being a link is refused.

### 8. Removing is the person's, and final

The card removes selected pictures after a second press in the card itself: a sandboxed frame has no `confirm()`. The question says the files are erased from the computer, since a photo put there by hand may be the only copy. The prepared copies go too. Posters are untouched: they hold their own (decision 3).

The tool is app-only, so the model cannot erase a file. The view sends the size and date it showed: a file replaced since is refused rather than erased unseen.

*Alternative:* a hidden bin. Rejected: someone who removes pictures expects them gone, and a hidden folder growing unseen is worse.

### 9. Decorating a finished poster

Nothing new in the server: `update_poster` starts from the revision read, touch-ups included. Two things need words in the descriptions. A finished page has no free margin, so a border needs room: make the content slightly smaller, never lay pictures over a text. And an unsaved correction is not in what Claude reads: the card, opened from an editor with unsaved changes, says to save first. A forgotten one is not lost silently, as the editor refuses to save over a newer revision.

## Risks

- **Claude may still lay out empty frames.** Descriptions influence, they do not oblige. Checked with a real model without file access, on the original request (task 5.2).
- **Dropping several files on the card in Claude Desktop** is assumed from the single drop that works in the editor. To be checked there; a button choosing several files is there in any case.
- **Size of a tool answer in Claude Desktop** when eight pictures are returned: small copies of 400 pixels in WebP, a few tens of kB each, keep it low. To be checked there.
- **Background pictures are not moved one by one** like an `<img>`: the guidance keeps the stylesheet for repeated decoration.
