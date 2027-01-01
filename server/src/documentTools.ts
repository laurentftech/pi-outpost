/**
 * Which document extractors — and presentation tools — a piece of conversation calls for.
 *
 * The four extractor schemas come to some 8 000 characters — around a quarter of a
 * session's whole prompt floor — describing how to read Word, Excel, PowerPoint and
 * PDF to conversations that overwhelmingly never open one. They are published when a
 * document of their kind enters the conversation instead, and this is the reading of
 * "enters".
 *
 * It is a *text* test, not a filesystem one. The file may not exist yet, may sit
 * outside the sandbox, may be a path the user mistyped: none of that changes the
 * answer, because what is being decided is whether describing the tool is worth its
 * place in every subsequent request. A wrong guess publishes a tool that goes unused,
 * which is exactly where every session starts today.
 */

import { BROWSER_ACT_TOOL, BROWSER_LOOK_TOOL, BROWSER_OPEN_TOOL, PROJECT_MODEL_TOOL, WORK_PLAN_EXTENDED_TOOL } from "./documentToolNames.ts";

/**
 * The tools that make, update and check a PowerPoint deck. Published together: each is
 * useless without the others — layouts to choose from, a builder and an editor, and
 * the rendering that shows whether the result reads.
 */
export const PRESENTATION_TOOLS = ["pptx_layouts", "pptx_create", "pptx_update", "pptx_render"];

/** The skill that teaches the loop through them; loading it is asking for them. */
export const PRESENTATION_SKILL = "pptx-from-template";

/**
 * The tools that write, update and check Word documents in a template's styles.
 * Published together, for the same reason as the presentation tools.
 */
export const WORD_TOOLS = ["docx_styles", "docx_create", "docx_update", "docx_restyle", "docx_render"];

/** The skill that teaches the Word loop. */
export const WORD_SKILL = "docx-from-template";

/**
 * Comparing two versions of a Word document, which drives Microsoft Word itself. Only
 * Windows has it to drive; elsewhere the tool is not published, so its description is
 * not paid for in a conversation that could never use it.
 */
export const WORD_COMPARE_TOOL = "docx_compare";

/** The agent's browser (`agentBrowserTools.ts`): published when a web page enters the conversation. */
export const BROWSER_TOOLS = [BROWSER_OPEN_TOOL, BROWSER_ACT_TOOL, BROWSER_LOOK_TOOL];

/** Extension → the tools a document of that kind calls for, on any platform. */
const EXTRACTORS: Record<string, string[]> = {
  // `pdf_render` travels with the extractor because it is the answer to something the
  // extractor says: a page carrying neither text nor an image tells the caller to draw
  // it, and that advice is worthless if the tool it names was never offered.
  pdf: ["pdf_extract", "pdf_render"],
  // A Word document may be read, updated, or be the template a new one is written from.
  docx: ["docx_extract", ...WORD_TOOLS],
  // A .dotx is only ever a template.
  dotx: WORD_TOOLS,
  xlsx: ["xlsx_extract"],
  // A deck may be read, or be the template a new one is built from.
  pptx: ["pptx_extract", ...PRESENTATION_TOOLS],
  // A .potx is only ever a template.
  potx: PRESENTATION_TOOLS,
  // A message is read by one tool, which also unpacks what it carries. The
  // extractors for those attachments are published when they are *written*, not
  // here: naming a `.msg` says nothing about what is inside it.
  msg: ["mail_extract"],
  eml: ["mail_extract"],
  emlx: ["mail_extract"],
};

/** Every tool published on demand, on whatever platform: the order they are registered in. */
export const DOCUMENT_TOOLS = [...new Set(Object.values(EXTRACTORS).flat()), WORD_COMPARE_TOOL];

/**
 * Pi's tool search: how the agent loads a deferred tool by itself. The SDK registers it
 * inactive and exports no constant for its name.
 */
export const TOOL_SEARCH_TOOL = "tool_search";

/**
 * The tools registered `deferred`: on-demand document, diagram, poster and structure tools,
 * and the extended half of the Work Plan.
 *
 * Every tool the server withholds belongs here. One withheld through the active set alone
 * — registered `direct`, merely switched off — is out of `tool_search`'s reach, which only
 * looks at `deferred` and `codemode` tools: once withdrawn, the agent searches for it and
 * finds nothing. `work_plan_extended` was exactly that until it joined the list.
 */
export const DEFERRED_TOOLS = [
  ...DOCUMENT_TOOLS,
  PROJECT_MODEL_TOOL,
  "drawio_check",
  "bpmn_check",
  "diagram_arrange",
  "poster_check",
  "poster_pictures",
  "attached_pictures",
  "compare_timelines",
  "write_structure_figure",
  "write_structure_table",
  WORK_PLAN_EXTENDED_TOOL,
  ...BROWSER_TOOLS,
];

/**
 * Register the on-demand tools `deferred` rather than withholding them out of reach.
 *
 * A deferred tool is not declared until it is activated, so it costs a request nothing,
 * exactly like a withheld one. Unlike a withheld one it stays registered as reachable:
 * callable from other tools and codemode scripts through `ctx.executeTool()`, and
 * loadable by the agent with `tool_search`. Activating it — the server publishing it
 * on demand, or the search loading it — declares it as before.
 *
 * Applied where the definitions are handed to a session, in both runtimes, so that the
 * definitions themselves stay what their own modules say. `deferred` narrows the list for
 * a runtime that cannot publish a tool on its own (the RPC child keeps the extended Work
 * Plan tool declared, as it always has).
 */
export function deferOnDemandTools<T extends { name: string }>(tools: T[], deferred: readonly string[] = DEFERRED_TOOLS): T[] {
  return tools.map((tool) => (deferred.includes(tool.name) ? { ...tool, exposure: "deferred" as const } : tool));
}

/** The tools a document of this extension calls for on this platform. */
function extractorsFor(extension: string, platform: NodeJS.Platform): string[] {
  const tools = EXTRACTORS[extension] ?? [];
  return extension === "docx" && platform === "win32" ? [...tools, WORD_COMPARE_TOOL] : tools;
}

/**
 * A path-like token ending in one of the document extensions.
 *
 * The boundary before the name is what keeps prose out: "convert this to PDF" names no
 * file, and publishing on the bare word would put all four back in every conversation
 * that merely discusses documents.
 *
 * Inside the name, almost anything goes — parentheses and brackets included, because
 * `report (1).pdf` is what a browser calls the second copy of a download and
 * `report[final].docx` is what a colleague sends. An earlier version excluded them and
 * silently failed on exactly the files people attach most.
 *
 * What still ends a name: whitespace, quotes and angle brackets, followed by the
 * extension and then end-of-token — whitespace, closing punctuation (a bracket that
 * closed a parenthetical, "(report.pdf)", as much as a comma), or a sentence's full
 * stop.
 */
const MENTION = /(?:^|[\s"'`<])(?:[^\s"'`<>]*[/\\])?[^\s"'`<>/\\]+\.(pdf|docx|dotx|xlsx|pptx|potx|msg|eml|emlx)(?=$|[\s"'`>)\],;:!?.])/gi;

/** A page named in a prompt: an HTML file, or an address of a development server on this machine. */
const PAGE_MENTION = /(?:^|[\s"'`<(])(?:[^\s"'`<>/\\]+\.html?(?=$|[\s"'`>)\],;:!?.])|[^\s"'`<>]*[/\\][^\s"'`<>/\\]+\.html?(?=$|[\s"'`>)\],;:!?.])|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=$|[:/\s]))/i;

/**
 * The tools the text calls for, in the order they are registered.
 *
 * Case-insensitive: `REPORT.PDF` off a Windows share is the same document as
 * `report.pdf`. Invoking the presentation skill by name (`/skill:pptx-from-template`)
 * calls for the presentation tools even before any file is named.
 */
export function documentToolsFor(text: string, platform: NodeJS.Platform = process.platform): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(MENTION)) {
    for (const tool of extractorsFor(match[1].toLowerCase(), platform)) found.add(tool);
  }
  if (new RegExp(`(?:^|\\s)/skill:${PRESENTATION_SKILL}(?=$|\\s)`).test(text)) {
    for (const tool of PRESENTATION_TOOLS) found.add(tool);
  }
  if (new RegExp(`(?:^|\\s)/skill:${WORD_SKILL}(?=$|\\s)`).test(text)) {
    for (const tool of WORD_TOOLS) found.add(tool);
  }
  return [...DOCUMENT_TOOLS.filter((tool) => found.has(tool)), ...(PAGE_MENTION.test(text) ? BROWSER_TOOLS : [])];
}

/**
 * The presentation tools a call the agent is making calls for, published inside the
 * same turn.
 *
 * Two cases. Reading the presentation skill's SKILL.md is how a model loads a skill on
 * its own, and the skill is useless without the tools it teaches. And a `path`
 * argument naming a .pptx or .potx — a template found with `find`, a deck the agent
 * just listed — is a template arriving from the agent's side rather than the user's.
 *
 * Only the presentation tools: the extractors stay the user's to bring back by naming
 * a document (the agent spec's "only way back"), so nothing the agent does republishes
 * `pptx_extract`.
 */
/**
 * The tools a document *this system has just written* calls for.
 *
 * The one way an extractor is published other than by the user naming a document,
 * and the distinction is the point: a path the agent merely mentions, lists or finds
 * publishes nothing, because the trigger there is a text match that can be wrong. A
 * path handed to this function was written by this system a moment ago — unpacking an
 * email's attachments is what does it — so the file provably exists, and it exists at
 * a path the user never had the chance to name.
 *
 * Only the extractor for each kind written. The authoring tools that travel with an
 * extractor when a *template* is named are not called for by an attachment: reading
 * the deck someone emailed is not a reason to start writing one.
 */
export function documentToolsForWrittenPaths(paths: string[]): string[] {
  const found = new Set<string>();
  for (const written of paths) {
    const extension = /\.([A-Za-z0-9]+)$/.exec(written.replace(/\\/g, "/"))?.[1]?.toLowerCase() ?? "";
    for (const tool of EXTRACTORS[extension] ?? []) {
      if (tool.endsWith("_extract") || tool === "pdf_render") found.add(tool);
    }
  }
  return DOCUMENT_TOOLS.filter((tool) => found.has(tool));
}

export function documentToolsForToolCall(toolName: string, args: unknown): string[] {
  const target = (args as { path?: unknown } | null)?.path;
  if (typeof target !== "string") return [];
  const normalized = target.replace(/\\/g, "/");
  if (toolName === "read" && normalized.endsWith(`/${PRESENTATION_SKILL}/SKILL.md`)) return PRESENTATION_TOOLS;
  if (toolName === "read" && normalized.endsWith(`/${WORD_SKILL}/SKILL.md`)) return WORD_TOOLS;
  if (/\.(docx|dotx)$/i.test(normalized)) return WORD_TOOLS;
  // A page being written is one to test; one merely read is not.
  if ((toolName === "write" || toolName === "edit") && /\.html?$/i.test(normalized)) return BROWSER_TOOLS;
  return /\.(pptx|potx)$/i.test(normalized) ? PRESENTATION_TOOLS : [];
}
