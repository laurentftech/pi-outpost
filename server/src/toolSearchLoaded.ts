/**
 * `tool_search` also names the matching tools that are already loaded.
 *
 * Pi's search covers only the tools that are not active yet: searched for a second time in a
 * conversation, a tool it loaded earlier is answered with "No matching tools found.", or with
 * other tools. A model reads that as the tool being gone, though it can call it
 * (earendil-works/pi#11921). What was searched and loaded is left as it is: only text is added.
 */
import type { ExtensionFactory, ToolInfo } from "@earendil-works/pi-coding-agent";
import { TOOL_SEARCH_TOOL } from "./documentTools.ts";

/** The most tools named: more would cost the context a search is there to save. */
const MAX_NAMED = 8;

/** Words that say "a tool" without saying which. */
const GENERIC = new Set(["mcp", "tool", "tools", "server", "servers", "the", "for", "and", "with", "use", "from"]);

type SearchedTool = Pick<ToolInfo, "name" | "description" | "exposure">;

const isMcp = (name: string) => name.startsWith("mcp__");
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1);
/** The same word, or one that begins with the other: "zebras" finds "zebra". */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * The active tools a search could have meant, best first: those a search loads, and MCP's, which
 * may be declared from the start. At least half of the query's words must be found; a query that
 * names nothing in particular ("mcp tools") means every MCP tool.
 */
export function loadedMatches(query: string, tools: readonly SearchedTool[], active: readonly string[]): SearchedTool[] {
  const activeNames = new Set(active);
  const candidates = tools.filter(
    (tool) => activeNames.has(tool.name) && (tool.exposure === "deferred" || tool.exposure === "codemode" || isMcp(tool.name)),
  );
  const asked = wordsOf(query);
  const wanted = [...new Set(asked)].filter((word) => !GENERIC.has(word));
  if (wanted.length === 0) return asked.includes("mcp") ? candidates.filter((tool) => isMcp(tool.name)) : [];
  return candidates
    .map((tool) => {
      const known = wordsOf(`${tool.name} ${tool.description}`);
      return { tool, found: wanted.filter((word) => known.some((other) => sameWord(word, other))).length };
    })
    .filter(({ found }) => found * 2 >= wanted.length)
    .sort((a, b) => b.found - a.found)
    .map(({ tool }) => tool);
}

/** The result's text with the loaded matches named, or undefined when there are none. */
export function withLoadedMatches(text: string, loadedNow: number, matches: readonly SearchedTool[]): string | undefined {
  if (matches.length === 0) return undefined;
  const lines = matches.slice(0, MAX_NAMED).map((tool) => `- ${tool.name}: ${tool.description.trim().split(/\r?\n/)[0]}`);
  const more = matches.length > MAX_NAMED ? [`- … ${matches.length - MAX_NAMED} more`] : [];
  const loaded = ["Already loaded, call them directly without searching again:", ...lines, ...more].join("\n");
  return loadedNow === 0 ? `No other tool to load.\n${loaded}` : `${text}\n${loaded}`;
}

export function createToolSearchLoadedExtension(): ExtensionFactory {
  return (pi) => {
    pi.on("tool_result", (event) => {
      if (event.toolName !== TOOL_SEARCH_TOOL || event.isError) return undefined;
      // Pi's own result says what it loaded; another extension's tool of that name is not ours to reword.
      const loaded = (event.details as { loaded?: unknown } | undefined)?.loaded;
      const query = (event.input as { query?: unknown }).query;
      if (!Array.isArray(loaded) || typeof query !== "string") return undefined;
      const tools = pi.getAllTools().filter((tool) => !loaded.includes(tool.name));
      const text = event.content.map((part) => (part.type === "text" ? part.text : "")).join("");
      const reworded = withLoadedMatches(text, loaded.length, loadedMatches(query, tools, pi.getActiveTools()));
      return reworded === undefined ? undefined : { content: [{ type: "text" as const, text: reworded }] };
    });
  };
}
