/**
 * The server's Mermaid renderer, shared by every Word tool call.
 *
 * Mermaid is drawn in a worker thread (`@pi-outpost/office`'s `mermaidRender.ts`), made
 * once, on the first diagram, and left idle in between: it does not keep the process
 * alive. Bundled — the npm package's `pi-outpost.mjs` and its tools extension — the
 * worker is `mermaid-worker.mjs` beside the bundle; run from source, it is the office
 * package's TypeScript module. An executable has it in its own folder, where
 * `build-exe` puts it; one downloaded alone has not, and an install
 * may lack a native package it needs: there is then no renderer, and a Mermaid fence
 * is written as its source with a note, as before diagrams were drawn here.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { besideDir } from "@pi-outpost/office/beside.ts";
import { createMermaidRenderer, defaultMermaidWorkerUrl, mermaidUnavailable, type MermaidRenderer } from "@pi-outpost/office/mermaidRender.ts";

let shared: MermaidRenderer | null | undefined;

/** The worker beside the bundle `moduleUrl` is part of, or the office package's own module. */
export function workerUrl(moduleUrl: string = import.meta.url, beside: string | undefined = besideDir()): URL {
  try {
    const bundled = new URL("./mermaid-worker.mjs", moduleUrl);
    if (bundled.protocol === "file:" && existsSync(fileURLToPath(bundled))) return bundled;
  } catch {
    // An executable's own module URL may not be a file at all: fall through.
  }
  if (beside !== undefined) return pathToFileURL(path.join(beside, "mermaid-worker.mjs"));
  return defaultMermaidWorkerUrl();
}

/** The renderer, or `null` when this installation cannot draw Mermaid. */
export function serverMermaidRenderer(): MermaidRenderer | null {
  if (shared !== undefined) return shared;
  const url = workerUrl();
  shared = mermaidUnavailable(url) === undefined ? createMermaidRenderer({ workerUrl: url }) : null;
  return shared;
}
