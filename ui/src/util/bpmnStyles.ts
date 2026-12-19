/**
 * The stylesheets and icon font of `bpmn-js`, put where a diagram is drawn.
 *
 * Imported the ordinary way they go to the page's own stylesheet, which the embedded widget's
 * shadow root does not see. And a font is declared by the document or not at all: an
 * `@font-face` inside a shadow tree is ignored, so the font is registered by script.
 */
import diagramCss from "bpmn-js/dist/assets/diagram-js.css?inline";
import bpmnCss from "bpmn-js/dist/assets/bpmn-js.css?inline";
import iconCodes from "bpmn-js/dist/assets/bpmn-font/css/bpmn-codes.css?inline";
import iconFont from "bpmn-js/dist/assets/bpmn-font/font/bpmn.woff2?inline";

const ICONS = `[class^="bpmn-icon-"]::before, [class*=" bpmn-icon-"]::before {
  font-family: "bpmn"; font-style: normal; font-weight: normal; font-variant: normal;
  display: inline-block; width: 1em; line-height: 1em; text-align: center; text-transform: none;
}
/* The step a link leads to: thicker as well as blue, for a reader who cannot see the blue */
.bpmn-linked .djs-visual > :first-child { stroke: hsl(205, 100%, 40%) !important; stroke-width: 5px !important; }
.djs-shape.bpmn-linked .djs-visual > :first-child { fill: hsl(205, 100%, 92%) !important; }
/* The library's is too pale to read at this size */
.djs-parent { --search-result-secondary-color: var(--bio-text-subtle); }`;

/**
 * The dark theme, as a filter over the light drawing: black ink turns light, white fills turn
 * dark, and a colour the file gives keeps its hue. Nothing is drawn again, so a change of theme
 * keeps edits under way, and an exported SVG holds the file's own colours in either theme.
 *
 * A filter makes an element the one its fixed and absolute descendants are placed in, so what is
 * filtered is each menu, pad and tooltip, not the box the library puts it in: that one has no
 * place of its own. What is filtered starts from dark ink: the application's own, inherited, is
 * light already and would be turned dark. A tooltip is light on dark to begin with, and sets its own.
 */
const DARK = `
.bpmn-dark .djs-container > :not(.djs-popup-parent, .djs-context-pad-parent, .djs-hover-tooltip-container),
.bpmn-dark .djs-popup, .bpmn-dark .djs-context-pad, .bpmn-dark .bjs-powered-by {
  filter: invert(0.9) hue-rotate(180deg);
  color: var(--bio-text);
  color-scheme: light;
}
.bpmn-dark .djs-hover-tooltip { filter: invert(0.9) hue-rotate(180deg); }
.bpmn-dark .djs-popup, .bpmn-dark .djs-search-container { box-shadow: none; border: 1px solid var(--bio-border); }`;

/** What a diagram is drawn on; `bpmn-dark` turns the drawing itself. */
export const bpmnGround = (theme: "light" | "dark") => (theme === "dark" ? "bpmn-dark bg-zinc-950" : "bg-white");

let sheet: CSSStyleSheet | undefined;
let fontAdded = false;

/** The font's bytes rather than its URL, which a host page's security policy could refuse. */
function addFont() {
  if (fontAdded) return;
  fontAdded = true;
  const bytes = Uint8Array.from(atob(iconFont.slice(iconFont.indexOf(",") + 1)), (char) => char.charCodeAt(0));
  const font = new FontFace("bpmn", bytes.buffer);
  document.fonts.add(font);
  font.load().catch((error: unknown) => console.error("BPMN icons could not be loaded", error));
}

/** Styles the document or shadow root `element` is in; once for each. */
export function adoptBpmnStyles(element: Element) {
  addFont();
  const root = element.getRootNode() as Document | ShadowRoot;
  if (sheet === undefined) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync([diagramCss, bpmnCss, iconCodes, ICONS, DARK].join("\n"));
  }
  if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
}
