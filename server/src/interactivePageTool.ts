/**
 * The tool that draws a small interactive page in the conversation: a chart to explore, a
 * simulation with its controls, an explanation the reader can try.
 *
 * The page is the call's own argument, so the session keeps it and nothing is written in the
 * project. The browser draws it from there, in a frame with no network and no way to the
 * application (`ui/src/util/interactivePage.ts`). Here it is only read: what would leave the
 * reader in front of a broken page is refused, with the reason, while the agent can still mend it.
 */
import vm from "node:vm";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { INTERACTIVE_PAGE_TOOL, MAX_INTERACTIVE_PAGE_CHARS } from "@pi-outpost/shared/interactive-page";

const parameters = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 120, description: "What the page shows, in the user's language." }),
  html: Type.String({ description: "The page's body: markup, then a <script>. No <html> or <head>." }),
});

const DESCRIPTION = [
  "Draw a small interactive page in the conversation: a chart to hover and filter, a simulation or a formula with sliders, a step-by-step explanation to try.",
  "Use it when seeing the thing move or respond explains it better than text. Not for a static diagram (mermaid, present_structure), a plain table (markdown), or a page the user wants to keep as a file of the project (write it).",
  "The page has no network: put the data in it, and load no script, font or picture. D3 7 is there as `d3`; canvas and inline SVG work.",
  "It is styled already, light and dark: use plain elements (h3, p, label, input type=range, select, button, table), the classes row, card, muted and legend, and the CSS variables --bg --fg --muted --line --accent --c1 to --c8 (series colours, in that order) rather than colours of your own.",
  "It is as wide as the column, from 320 px on a phone: give an SVG a viewBox and no fixed width. Its height follows its content.",
  "Formulas: LaTeX between $…$ or $$…$$ in the page's own text is drawn; in an SVG, or in text a script writes, use plain characters (ζ, x², √k).",
  "Label axes and units, name each series beside its curve or in a coloured legend, and show the value under the pointer. The user sees the page at once: do not repeat its content in your reply.",
].join(" ");

/** What each tag loads from, where that is not what the page itself holds. */
const LOADS = /<(script|link|img|image|source|video|audio|iframe|object|embed)\s[^<>]{0,2000}?(?:src|href|data)\s{0,9}=\s{0,9}["']?\s{0,9}((?:https?:)?\/\/[^\s"'<>]{1,200})/gi;

/** The page's classic inline scripts. Searched by hand: a pattern over a whole page can be made slow. */
function inlineScripts(html: string): string[] {
  const lower = html.toLowerCase();
  const scripts: string[] = [];
  for (let at = lower.indexOf("<script"); at >= 0; at = lower.indexOf("<script", at)) {
    const opened = lower.indexOf(">", at);
    if (opened < 0) break;
    const closed = lower.indexOf("</script", opened);
    const end = closed < 0 ? html.length : closed;
    const attributes = lower.slice(at + "<script".length, opened);
    // A module or a block of data is not read as a classic script.
    if (!/\stype\s*=/.test(attributes) || /\stype\s*=\s*["']?(?:text|application)\/javascript/.test(attributes)) scripts.push(html.slice(opened + 1, end));
    at = end;
  }
  return scripts;
}

/** Why this page would not work, one line each; empty when nothing was found. */
export function interactivePageProblems(html: string): string[] {
  if (html.trim() === "") return ["The page is empty."];
  if (html.length > MAX_INTERACTIVE_PAGE_CHARS) {
    return [`The page is ${html.length} characters long, over the ${MAX_INTERACTIVE_PAGE_CHARS} allowed: aggregate or sample its data.`];
  }
  const problems: string[] = [];
  for (const [, tag, url] of html.matchAll(LOADS)) {
    problems.push(
      /\bd3(?:\.v\d+)?(?:@[^/]*)?(?:\.min)?(?:\.js|\/|$)/i.test(url!)
        ? `<${tag}> loads ${url}: remove it, D3 7 is already there as \`d3\`.`
        : `<${tag}> loads ${url}: the page has no network, put what it needs inside it.`,
    );
  }
  for (const [index, script] of inlineScripts(html).entries()) {
    try {
      // Compiled, never run.
      new vm.Script(script, { filename: `script-${index + 1}` });
    } catch (error) {
      const line = /^script-\d+:(\d+)/.exec(error instanceof Error ? (error.stack ?? "") : "")?.[1];
      problems.push(`Script ${index + 1} does not parse${line === undefined ? "" : `, line ${line}`}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems;
}

export function createInteractivePageToolDefinition(): ToolDefinition {
  return {
    name: INTERACTIVE_PAGE_TOOL,
    label: "Interactive page",
    description: DESCRIPTION,
    promptSnippet: "Draw an interactive chart, simulation or explanation in the conversation",
    promptGuidelines: [
      `When the user wants to understand how something behaves, or to explore data, offer them something to handle: ${INTERACTIVE_PAGE_TOOL} draws a page with sliders, a simulation or a chart to hover, right in the conversation.`,
    ],
    parameters,
    async execute(_toolCallId, params) {
      const { title, html } = params as { title: string; html: string };
      const problems = interactivePageProblems(html);
      // Thrown, so that the call reads as failed and its page is never drawn.
      if (problems.length > 0) throw new Error(["The page was not shown:", ...problems.map((problem) => `- ${problem}`)].join("\n"));
      return {
        content: [{ type: "text", text: `The page "${title}" is shown in the conversation. To change it, call ${INTERACTIVE_PAGE_TOOL} again with the whole page.` }],
        details: undefined,
      };
    },
  };
}
