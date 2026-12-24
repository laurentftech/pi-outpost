# Design

## 1. A picture, as in the other exports

The PDF holds the same drawing as the Word and PowerPoint files. Two ways give real text in a PDF, and neither fits:

- **The browser's print dialog** makes a better PDF, but the editor runs in sandboxed frames in Claude Desktop and Open WebUI, where printing is not ours to allow, and it is a dialog rather than a file. The web page export keeps that way open.
- **A PDF library** lays out its own text: it would not follow the poster's CSS, and would need its fonts embedded.

So texts in the PDF cannot be selected or searched. An invisible text layer could be added later.

## 2. Written by hand

One page with one picture is six objects. The Office files are written the same way, without a dependency. The browser compresses (`CompressionStream`); one too old for it is told to use another format.

## 3. Without loss

JPEG would be smaller but blurs the edges of texts and flat colours, which is most of a poster. The pixels are kept, compressed with PNG's row filters, which on the poster tried came out smaller than the Word file (424 kB for 660 kB).

## 4. No margin

Word adds margins because a Word page is printed as it is. A PDF is as often sent as printed, and print dialogs fit a page to the printer: the page is the poster, as when its web page is printed.

## 5. A menu

The bar holds one kind of action per control. PDF comes first, as the plainest answer to "give me the file". Opening one menu closes the other, and the menu ends with its button where the window is too narrow for it to start there.
