#!/usr/bin/env node
/**
 * Builds the `@pi-outpost/mcp` npm package: the MCP servers bundled (local code and npm
 * dependencies inlined), with the skills and pdf.js assets beside the bundle.
 *
 *   mcp-server/dist/mcp.mjs             the `pi-outpost-mcp` command, everything inlined
 *   mcp-server/dist/mermaid-worker.mjs  Mermaid's worker, beside the bundle that starts it
 *   mcp-server/dist/skills/            the office skills the server serves and --write-skills copies
 *   mcp-server/dist/pdfjs/              pdf.js's fonts, cMaps and decoders, beside the bundle
 *
 * What no bundle can carry stays external and is an optional dependency: the Mermaid runtime
 * (@resvg/resvg-js, the raster's native renderer — Mermaid 13 itself renders SVG in plain Node).
 * Without it, Mermaid diagrams stay their source
 * text. The agent runtime (@earendil-works/pi-coding-agent) is a type-only import everywhere
 * in the servers' sources; it is external as a seatbelt, and the build fails if the bundle
 * still references it — a value import sneaking in would drag the whole agent into a
 * package that is meant to stay small.
 */
import { chmod, cp, mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const require = createRequire(import.meta.url);
const PKG_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const REPO_ROOT = resolve(PKG_DIR, "..");
const OUT_DIR = resolve(PKG_DIR, "dist");
const BUNDLE = resolve(OUT_DIR, "mcp.mjs");

/** Loaded at run time through createRequire, next to wherever the package is installed. Mermaid 13 renders SVG in plain Node; only the raster's native renderer stays external. */
const MERMAID_RUNTIME = ["@resvg/resvg-js"];
/** Type-only in the servers' sources; must stay that way (see header). */
const AGENT_SDK = "@earendil-works/pi-coding-agent";

const BANNER = [
  "#!/usr/bin/env node",
  "import { createRequire as ___createRequire } from 'node:module'; const require = ___createRequire(import.meta.url);",
].join("\n");

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

console.log("[build] bundling the MCP servers …");
await esbuild.build({
  entryPoints: [resolve(PKG_DIR, "src/main.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: BUNDLE,
  external: [AGENT_SDK, ...MERMAID_RUNTIME],
  banner: { js: BANNER },
});
await chmod(BUNDLE, 0o755);

const bundle = await readFile(BUNDLE, "utf8");
if (bundle.includes(AGENT_SDK)) {
  throw new Error(`[build] the bundle references ${AGENT_SDK}: a value import crept into the servers' sources — keep the agent runtime out of this package`);
}

console.log("[build] bundling the Mermaid worker …");
await esbuild.build({
  entryPoints: [resolve(REPO_ROOT, "office/src/mermaidWorker.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: resolve(OUT_DIR, "mermaid-worker.mjs"),
  external: MERMAID_RUNTIME,
  banner: { js: BANNER.slice(BANNER.indexOf("\n") + 1) },
});

console.log("[build] copying the office skills …");
for (const skill of ["docx-from-template", "pptx-from-template"]) {
  await cp(resolve(REPO_ROOT, "skills", skill), resolve(OUT_DIR, "skills", skill), { recursive: true });
}

// pdf.js is inlined in the bundle, and its own files (wasm decoders, cMaps, standard fonts)
// travel beside it, where server/src/pdf.ts's pdfjsAssetCandidates() looks.
console.log("[build] copying pdf.js's fonts, cMaps and decoders …");
{
  const pdfjsRoot = dirname(require.resolve("pdfjs-dist/package.json"));
  for (const folder of ["wasm", "cmaps", "standard_fonts"]) {
    await cp(resolve(pdfjsRoot, folder), resolve(OUT_DIR, "pdfjs", folder), { recursive: true });
  }
  await cp(resolve(pdfjsRoot, "LICENSE"), resolve(OUT_DIR, "pdfjs", "LICENSE"));
}

console.log("[build] done:", BUNDLE);
