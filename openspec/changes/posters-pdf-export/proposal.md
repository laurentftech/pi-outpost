# Export posters to PDF

## Why

A poster downloads for Word, for PowerPoint or as a web page. Someone who only wants to print it or send it has to go through one of these to get the PDF. A fourth button would also crowd a bar that already wraps in a narrow window.

## What Changes

- The editor makes a PDF: one page of the poster's paper, the poster covering it.
- One **Export ▾** menu replaces the three download buttons: PDF, Word, PowerPoint, Web page.
- The Claude Desktop extension keeps the PDF beside the poster, as it does the other files.

## Capabilities

### Modified Capabilities

- `poster-documents`: the PDF itself.
- `poster-editor`: the menu.
- `poster-files`, `mcp-poster-app`, `openwebui-posters`: the PDF downloads in each host.

## Impact

`posters/src` (new `pdf.ts`, `picture.ts`, `editor.ts`, the guide's sentence on exports), `mcp/src/posters` (`save_export` takes `pdf`), the skill, the documentation. No dependency added.
