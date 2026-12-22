# Design

## Decisions

- **The frame does the work.** Paste and drop events only reach the sandboxed frame, and its policy already lets `data:` and `blob:` pictures in. It decodes, scales (800 px at most) and embeds them; the policy and sandbox do not change. The bar's file dialog is the application's, which posts the files in.
- **draw.io's own form.** `shape=image;…;image=data:image/png,<base64>`, without `;base64`, since `;` ends a style's value. A picture is placed at 160 units at most.
- **Copies are text.** An `<mxGraphModel>` in `text/plain`, as draw.io copies, so shapes go between diagrams and from draw.io. A wire is copied only with both its shapes: a loose end is an error for `drawio_check`.
- **Markers, as for posters.** The same hooks and the same rules, under the name `diagram-picture:N`. Pictures under 500 characters stay: they are icons drawn in SVG.
- **Where only places are read back**, a structured document's figure, additions are off: they would be lost without a word.

## Risks

- A compressed page is not text to the agent, pictures or not, as before this change. A touch-up saves it uncompressed, markers and all.
- A diagram full of photos is heavy in Git. Scaling keeps a picture to a few hundred kB; 16 MB bounds the file.
- The agent reading the file through `bash` gets the raw data. The skill says to use `read`.
