# The MCP servers as their own npm package

## Why

Today the only way to give another agent (opencode, Claude Code, any MCP client) pi-outpost's
Word and PowerPoint tools is to install all of pi-outpost (~190 MB unpacked) and run
`pi-outpost mcp office`. The office server bundled on its own is a single ~7 MB file: the tools,
`docx`, the MCP SDK, typebox and pdf.js. A separate package makes `npx` reasonable at first start.

## What Changes

- A new workspace `mcp-server/`, published as `@pi-outpost/mcp` (the private MCP Apps workspace
  `mcp/` is renamed `@pi-outpost/mcp-apps`). Its bin `pi-outpost-mcp` dispatches on the server
  name: `pi-outpost-mcp office [options]` runs the same server code as `pi-outpost mcp office`
  (`server/src/officeMcp.ts`), so there is one implementation. Further servers (`app`, …) join
  the same dispatch later.
- `server/src/pathConfinement.ts` (new): `realResolve`, `isWithin`, `isWithinAny`, the
  protected-files registry and `piConfigWriteRefusal`, moved out of `sandbox.ts`, which
  re-exports them. `server/src/officeDefaults.ts` (new): the Office size ceilings, renderers and
  render timeout, moved out of `config.ts`, which re-exports them.
  `server/src/documentToolNames.ts` (new): the two deferred tool names the skill texts mention.
  The office tool modules import these small modules instead of `sandbox.ts` / `config.ts`, so
  bundling the server no longer drags in the shell sandbox, the configuration loader or the
  agent runtime (`@earendil-works/pi-coding-agent` stays a type-only import; the build fails if
  the bundle references it).
- The package bundles everything into `dist/mcp.mjs` (+ `dist/mermaid-worker.mjs`, the two
  office skills in `dist/skills/`, pdf.js's assets in `dist/pdfjs/`). Mermaid's runtime
  (`jsdom`, `@napi-rs/canvas`, `@resvg/resvg-js`) stays an optional dependency: without it,
  diagrams remain their source text.
- `release.yml` publishes `mcp-server` alongside `cli` and `embed`; `docs/development.md`
  includes its `package.json` in the release version bump. The first publish of the new name on
  npm is done by hand (trusted publishing is configured per package).
- `pi-outpost mcp office` keeps working in the full package, unchanged.

## Impact

- `server/src`: the three new small modules; import updates in `officeMcp.ts`,
  `presentationRender.ts`, `presentationTools.ts`, `docxTool.ts`, `pptxTool.ts`,
  `extractionOutput.ts`, `documentTools.ts`, `projectModelTool.ts`, `workPlanTool.ts`.
  No behavior change for pi-outpost.
- New `mcp-server/` workspace; root `package.json` workspaces; `mcp/package.json` renamed.
- `.github/workflows/{ci,release}.yml`, docs, e2e comments: `--workspace @pi-outpost/mcp-apps`.
