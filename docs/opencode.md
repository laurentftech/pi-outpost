# Word and PowerPoint in opencode

[Home](../README.md) · [Integrations](integrations.md) · [Command line](command-line.md)

pi-outpost's Word and PowerPoint tools also work in [opencode](https://opencode.ai), and in any
other agent that starts a local MCP server. `pi-outpost mcp office` serves them over stdio:
the same tools, descriptions and confinement as in pi-outpost, with the two skills that teach
the render-and-fix loop.

- [What the agent gets](#what-the-agent-gets)
- [Install](#install)
- [Add the server to opencode](#add-the-server-to-opencode)
- [Add the skills](#add-the-skills)
- [Templates and options](#templates-and-options)
- [What the server can reach](#what-the-server-can-reach)

## What the agent gets

| Tool | What it does |
|---|---|
| `pptx_layouts` | the layouts a template offers, or the built-in Office theme's |
| `pptx_create` | a deck built into those layouts: titles, bullets, pictures, native tables, editable charts |
| `pptx_update` | slides of an existing deck replaced, inserted or removed, the rest untouched |
| `pptx_render` | the slides drawn as pictures, with the text that did not fit; a PDF on request |
| `pptx_extract` | the text and tables of a deck |
| `docx_styles` | what a Word template offers: styles, cover page, table of contents |
| `docx_create` | a document written from Markdown into a template's styles |
| `docx_update` | sections of an existing document rewritten, as tracked changes |
| `docx_restyle` | an existing document brought onto a template |
| `docx_render` | pages drawn as pictures; a PDF on request |
| `docx_extract` | the text, headings and tables of a document |
| `docx_compare` | two versions compared by Word itself (Windows only) |

opencode names each tool after the server, as `office_pptx_create`. The server also tells the
client how the tools fit together, in the instructions an MCP server sends when it connects.

The render tools need an office application on the machine: PowerPoint or Word on Windows,
LibreOffice, or ONLYOFFICE. Without one, everything else works and the render tools say which
application they did not find.

## Install

The server also ships as its own small package, `@pi-outpost/mcp` — the tools, the skills and
nothing else, a few MB instead of the whole pi-outpost package (~190 MB). Node.js 24.21 or
later:

```bash
npx -y @pi-outpost/mcp office
```

For opencode, point the server at it (the first start downloads just this package):

```json
{ "mcp": { "office": { "type": "local", "command": ["npx", "-y", "@pi-outpost/mcp", "office"] } } }
```

With all of pi-outpost installed, the same server runs as `pi-outpost mcp office`:

```bash
npm install -g --allow-scripts=node-pty,koffi pi-outpost
```

`npx -y pi-outpost mcp office` works without installing, but the first start downloads the
whole package, which can take longer than a client waits for a server to connect.

## Add the server to opencode

In the project's `opencode.json`, or in `~/.config/opencode/opencode.json` for every project.
For opencode 1 (the version published on npm, checked with 1.19.6):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "office": {
      "type": "local",
      "command": ["pi-outpost", "mcp", "office"],
      "enabled": true
    }
  }
}
```

opencode 2 keeps servers under `mcp.servers` and has no `enabled` field:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "office": {
        "type": "local",
        "command": ["pi-outpost", "mcp", "office"]
      }
    }
  }
}
```

`opencode mcp list` then shows `office connected`.

## Add the skills

The skills `pptx-from-template` and `docx-from-template` are what make a model check its deck
by rendering it and fix what the render shows. Copy them where opencode looks for skills, in
the project:

```bash
pi-outpost mcp office --write-skills .opencode/skills
```

or for every project:

```bash
pi-outpost mcp office --write-skills ~/.config/opencode/skills
```

`opencode debug skill` lists them. Run the command again after updating pi-outpost, to get the
skills that go with the new tools. Claude Code reads `.claude/skills`, and pi `.agents/skills`.

The server also serves both skills through the MCP skills extension
(`io.modelcontextprotocol/skills`). A client that supports it, as opencode 2 does, lists them
as `office:pptx-from-template` and `office:docx-from-template` without any copy.

## Templates and options

```bash
pi-outpost mcp office --docx-template ~/templates/report.dotx --pptx-template ~/templates/brand.potx
```

| Option | Effect |
|---|---|
| `--root <folder>` | the only folder the tools read and write (default: the folder the client starts the server in, the project) |
| `--docx-template <file>` | the Word template (`.dotx` or `.docx`) used when the agent names none |
| `--pptx-template <file>` | the PowerPoint template (`.potx` or `.pptx`) used when the agent names none |
| `--renderer <name>` | what draws documents for the render tools: `auto`, `word`, `powerpoint`, `libreoffice` or `onlyoffice` (default `auto`) |
| `--write-skills <folder>` | copy the two skills into `<folder>` and exit |

In opencode, the options go in `command`, for example
`["pi-outpost", "mcp", "office", "--pptx-template", "/home/me/templates/brand.potx"]`.
Without a template, documents are built on the built-in Office theme, and the tools say so.

## What the server can reach

Every path the agent gives must resolve inside one folder, `--root` or the folder the client
starts the server in. A template, a picture or a destination outside it is refused, as in a
pi-outpost workspace. The two template options are yours, not the agent's, so they may point
outside. The server does not run the agent's commands and does not go online.
