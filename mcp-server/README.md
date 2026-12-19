# @pi-outpost/mcp

pi-outpost's MCP servers, standalone: the same Word and PowerPoint tools the pi-outpost app
gives its agent, served over stdio to another agent — opencode, Claude Code, any MCP client —
without installing all of pi-outpost (~a few MB instead of ~190 MB).

## Usage

```bash
npx -y @pi-outpost/mcp office
```

starts the `office` server over stdio. An MCP client starts it; it is not run by hand. For
opencode, in `opencode.json`:

```json
{
  "mcp": {
    "office": {
      "type": "local",
      "command": ["npx", "-y", "@pi-outpost/mcp", "office"]
    }
  }
}
```

or `opencode mcp add office -- npx -y @pi-outpost/mcp office`.

Copy the two skills that teach the render-and-fix loop into a folder your client reads skills
from (for opencode: `.opencode/skills` or `~/.config/opencode/skills`):

```bash
npx -y @pi-outpost/mcp office --write-skills .opencode/skills
```

The server also serves the skills itself through the MCP skills extension, for clients that
support it (opencode lists them as `office:<skill>`).

## Options

```
--root <folder>          the only folder the tools read and write (default: the folder the
                         client starts the server in, normally the project)
--docx-template <file>   the Word template (.dotx or .docx) used when none is named
--pptx-template <file>   the PowerPoint template (.potx or .pptx) used when none is named
--renderer <name>        what draws documents for docx_render and pptx_render:
                         auto, word, powerpoint, libreoffice, onlyoffice (default: auto)
-h, --help               show this help
```

Every path the tools read or write must resolve inside `--root`, symlinks included — the same
confinement the tools have inside pi-outpost's workspace.

## Mermaid diagrams

Documents can carry Mermaid diagrams, drawn without a browser: a ```mermaid fence in
docx_create/docx_update markdown, or a `mermaid` field on a slide of pptx_create/pptx_update
(drawn as that slide's picture, instead of `image`). Mermaid 13 renders the SVG in plain
Node; drawing the PNG raster behind it needs `@resvg/resvg-js` and a system font, installed
with this package as an optional dependency. Without them, a diagram stays its source
text with a note.

## draw.io diagrams

`drawio_check` checks a `.drawio` file the agent has written — the errors draw.io would
refuse or mis-draw and the layout warnings a reader would trip on — since the agent cannot
see the rendered diagram. Write the diagram as XML with the ordinary file tools, then run
`drawio_check` after every write or edit and fix what it reports.

`diagram_arrange` fixes most of that for the agent: it rewrites the layout of a `.drawio` or
`.bpmn` file in place, repairing connectors and placing badly placed shapes again, and draws
a BPMN process that has no diagram yet. `bpmn_check` is the same check for `.bpmn` files.

## In pi-outpost

The full `pi-outpost` package runs the same servers as `pi-outpost mcp office`, for those who
already have it.
