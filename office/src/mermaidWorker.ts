/**
 * Mermaid 13, drawn without a browser: the worker side of `mermaidRender.ts`.
 *
 * Mermaid 13 renders SVG natively in Node — no DOM, no text-measurement shims: it measures
 * text from its own font tables. The jsdom window and the canvas-measured `getBBox` the v12
 * worker installed are gone with it. What remains here:
 *
 * - isolating a diagram that hangs: the parent kills this thread on timeout, and one bad
 *   diagram must not block the next;
 * - resolving the theme's CSS variables into plain attributes. v13 styles through
 *   `var(--…)` references and defines the `--_…` names on the root `<svg style>`, but
 *   neither Word/LibreOffice nor resvg resolves custom properties — v12 shipped a `<style>`
 *   block for exactly this reason, v13 puts everything in attributes.
 */
import { parentPort } from "node:worker_threads";
import { viewBoxSize, withExplicitSize } from "@pi-outpost/shared/docx";

export interface MermaidRequest {
  id: number;
  source: string;
  font: string;
}

/** One self-contained SVG: appearance in attributes, no variables, no stylesheet. */
export type MermaidReply =
  | { id: number; svg: string; width: number; height: number }
  | { id: number; error: string };

type Mermaid = typeof import("mermaid")["default"];

let ready: Promise<Mermaid> | undefined;

function mermaid(font: string): Promise<Mermaid> {
  ready ??= import("mermaid").then(({ default: m }) => {
    // The viewer's export settings (`ui/src/export/mermaidToImage.ts`), so a diagram
    // drawn here looks like the one the viewer exports. v13: labels are SVG text by
    // default (htmlLabels is gone), the look is classic by default.
    m.initialize({
      startOnLoad: false,
      theme: "default",
      securityLevel: "strict",
      suppressErrorRendering: true,
      fontFamily: font,
      // Mermaid wraps a label at 120 px and breaks any longer word letter by letter
      // ("Word/PowerPoin|t"). A page has the room: words up to 200 px stay whole.
      flowchart: { wrappingWidth: 200 },
      // A gantt chart is as wide as its container; without a container there is none.
      // The width of a page's text (`TEXT_WIDTH_PX` in the Word mapping), drawn larger
      // so its bars and dates stay legible once fitted to the page.
      gantt: { useWidth: 960 },
    });
    return m;
  });
  return ready;
}

/** Color functions no office reader parses; their resolved value is replaced by this. */
const UNSUPPORTED_COLOR = /\b(?:color|oklab|oklch|lab|lch|hsl|hwb)\s*\(/i;

/**
 * Parse the CSS custom property definitions `--name: value` from every
 * `style="…"` attribute in the SVG. The value may hold HTML entities
 * (`&quot;` carries its own `;`), so a `;` ends it only outside one.
 */
function parseDefinitions(svg: string): Map<string, string> {
  const definitions = new Map<string, string>();
  const styleRegex = /style="([^"]*)"/g;
  const defRegex = /(--[\w-]+)\s*:\s*((?:&[a-zA-Z#][a-zA-Z0-9#]*;|[^;"])+)/g;
  for (const styleMatch of svg.matchAll(styleRegex)) {
    for (const defMatch of styleMatch[1].matchAll(defRegex)) {
      definitions.set(defMatch[1], defMatch[2].trim());
    }
  }
  return definitions;
}

/**
 * One `var(--name)` or `var(--name, fallback)` reference, from `at`: the reference's
 * inner text and where it ends. The fallback may hold nested parens (`var(--a, var(--b))`),
 * so the close is found by counting, not by a regex.
 */
function readReference(value: string, at: number): { inner: string; end: number } | undefined {
  if (!value.startsWith("var(", at)) return undefined;
  let depth = 1;
  let at2 = at + 4;
  while (at2 < value.length && depth > 0) {
    if (value[at2] === "(") depth++;
    else if (value[at2] === ")") depth--;
    at2++;
  }
  if (depth !== 0) return undefined;
  return { inner: value.slice(at + 4, at2 - 1), end: at2 };
}

/**
 * The diagram with every `var(--…)` reference replaced by its value.
 *
 * Definitions come from the root `<svg style="…">` (that is where v13 writes them); a
 * reference to an undefined name takes the reference's own fallback, as CSS does.
 * Values that still hold a modern color function after resolution — the auto-contrast
 * text color is one — are left as-is in definitions; paint attributes that end up with
 * one are replaced by a plain dark ink, which is what they compute to on the default
 * theme anyway.
 */
function resolveCssVariables(svg: string): string {
  const definitions = parseDefinitions(svg);
  const resolve = (value: string, depth: number): string => {
    if (depth > 20) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(`[mermaidWorker] CSS variable resolution exceeded depth 20 for: ${value.substring(0, 100)}...`);
      }
      return value;
    }
    let out = "";
    let at = 0;
    for (;;) {
      const start = value.indexOf("var(", at);
      if (start === -1) return out + value.slice(at);
      const reference = readReference(value, start);
      if (reference === undefined) return out + value.slice(at);
      out += value.slice(at, start);
      const comma = reference.inner.indexOf(",");
      const name = (comma === -1 ? reference.inner : reference.inner.slice(0, comma)).trim();
      const fallback = comma === -1 ? undefined : reference.inner.slice(comma + 1);
      const defined = definitions.get(name);
      const resolved = resolve(defined ?? fallback ?? `var(${reference.inner})`, depth + 1);
      out += resolved;
      at = reference.end;
    }
  };
  // Only inside tags: text content may quote CSS without being CSS. A literal (non-var)
  // modern color in a paint attribute is replaced as a whole; style is never touched.
  // The tag regex respects quoted attribute values so `>` inside them does not end the tag.
  return svg.replace(/<([^>"']|"[^"]*"|'[^']*')*>/g, (tag) =>
    tag.replace(/([\w-]+)="([^"]*)"/g, (attribute, name: string, value: string) => {
      const resolved = resolve(value, 0);
      if (name !== "style" && UNSUPPORTED_COLOR.test(resolved)) return `${name}="#333333"`;
      return `${name}="${resolved}"`;
    }),
  );
}

parentPort?.on("message", async (request: MermaidRequest) => {
  try {
    const m = await mermaid(request.font);
    const { svg } = await m.render(`mermaid-${request.id}`, request.source);
    const size = viewBoxSize(svg);
    if (size === null) throw new Error("Mermaid drew a diagram with no usable size");
    const sized = withExplicitSize(svg, size.width, size.height);
    parentPort!.postMessage({ id: request.id, svg: resolveCssVariables(sized), ...size } satisfies MermaidReply);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    parentPort!.postMessage({ id: request.id, error: message } satisfies MermaidReply);
  }
});
