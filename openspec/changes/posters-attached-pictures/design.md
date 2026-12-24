# Design

## What exists

- `ui/src/attachments.ts`, `attachImageBytes`: an image up to 7 MB is attached as bytes with, on purpose, no upload; above that it is copied to `uploads/` and attached as a path.
- `WireImage` carries `data` and `mimeType`, no file name. The server accepts any `image/*`.
- The images are part of the user's message in pi's session, which a tool reads through `ctx.sessionManager.getBranch()`, as `sandboxGrantTool.ts` does. The branch still holds messages that a compaction took out of the model's context.
- `posters/src/editor.ts`: a frame carrying `data-picture-file` is filled on opening; a raster is scaled to at most 1200 pixels (`PICTURE_MAX_SIDE`). `MAX_POSTER_BYTES` is 8 MB.

OpenLore is not installed in the environment this was written in: the above comes from reading the code with `rg`.

## Decisions

### 1. A tool, rather than a copy at attach time

Copying every image into `uploads/` would be less code. It would also write a file for each pasted screenshot, the commonest attachment, dirty the repository, and fail in a read-only project; `composer-file-upload` forbids it for these reasons. A tool writes only what a request needs, and reaches pictures attached before anyone thought of a poster.

Rejected: a "keep in the project" switch on the attachment. The person would have to know beforehand that the agent cannot place what it sees, which is the very thing they do not know.

### 2. One tool, two uses

`attached_pictures()` lists. `attached_pictures({ save: [{ picture: 3, path: "posters/images/cat.png" }] })` writes. `show: [3]` returns pictures as images, for a conversation whose pictures left the context. At most eight are shown, as in `poster_pictures`.

### 3. Numbers, in the order attached

There is no file name to go by. Pictures are numbered from 1, oldest first, along the active branch: a later message never changes a number already given. The list groups them by message, with that message's first words, so that the agent can tell "the cats sent just now" from a screenshot sent earlier. Only pictures in the person's messages count, not those in tool results. Going back in the conversation and taking another path can change the numbers, so a call that saves answers with the pixel size and type of what it wrote.

### 4. Exact bytes, checked type, nothing overwritten

The bytes are written as attached. The type is read from the bytes, not from the declared one. PNG, JPEG, GIF, WebP and SVG are saved; anything else is refused by name, since a poster takes no other. The path's extension must agree with the type; the refusal gives the right one. An existing file is never replaced: the picture is refused and the others are still written. The destination is checked like that of any file the agent writes.

### 5. Published on demand

The tool is deferred like `poster_pictures`, found through `tool_search`, so a conversation that never needs it does not pay for its description. The posters skill names it. Its guideline says to use it only when a request needs a picture as a file.

### 6. Pictures filled on opening are sized to their frame

A border of 24 photos at 1200 pixels weighs around 8 MB, which a poster may not exceed, and saving would fail after the agent had done everything right. When the editor fills a raster on opening, it scales it to three times the frame's drawn size, at most 1200 pixels: about 288 dots per inch in print. Measured in the e2e: 24 frames of 90 pixels filled with 3000-pixel images of noise, which compress worse than photos, make a file of 1.7 MB.

The cost: enlarging such a picture a lot in the editor blurs it. The file is still in the project, and can be inserted again. A picture the person inserts from the menu keeps the 1200-pixel limit, since its final size is not known.

### 7. Where a sub-agent stands

A tool called from a sub-agent in its own process gets a context with no branch (`contextFor` in `childChannel.ts`). There the tool says that the attached pictures belong to the main conversation, and writes nothing.

## Risks

- **The model does not reach for the tool.** The first trials of the Claude Desktop card failed that way. Only a live run shows it: `live-run.md`.
- **Pictures attached from the file viewer** also travel as bytes without their path. They can be saved again under a second name, a duplicate that does no harm.
