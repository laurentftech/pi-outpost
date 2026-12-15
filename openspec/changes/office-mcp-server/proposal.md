# The Word and PowerPoint tools for another agent

## Why

pi-outpost's tools that build Word documents and PowerPoint decks into a template, and check them by rendering them,
exist only inside pi-outpost. People who work in opencode, or any other agent that speaks MCP, asked for them there.
The skills `pptx-from-template` and `docx-from-template` are already in a format opencode reads, but on their own they
teach tools that agent does not have.

## What Changes

- `pi-outpost mcp office` serves the `pptx_*` and `docx_*` tools as a local MCP server over stdio: the same
  definitions, schemas and confinement as in pi-outpost, the tools' guidelines in the server's instructions.
- The server serves the two skills through the MCP skills extension, and `--write-skills <folder>` copies them where
  a client without that extension looks for skills.
- `--docx-template`, `--pptx-template`, `--renderer` and `--root` set what pi-outpost's configuration sets for them.
- `docs/opencode.md`: install, the opencode 1 and 2 configurations, the skills, the options.

Not covered: the posters, plannings, draw.io and structured-exchange tools, which may follow the same way.

## Impact

- `server/src/officeMcp.ts` (new), `index.ts` (the `mcp` subcommand, before the configuration is read), `cli.ts` (help).
- `@modelcontextprotocol/server` becomes a dependency of the server, bundled in the package; `@modelcontextprotocol/client`
  a dev dependency, for the tests.
