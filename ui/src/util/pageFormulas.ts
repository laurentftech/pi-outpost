/**
 * The formulas of an interactive page: `$…$` and `$$…$$` in its text, turned into MathML before the
 * page is drawn. A browser draws MathML by itself: the page loads no library, style or font for it,
 * and a downloaded page keeps its formulas. What a script writes later is left as it writes it.
 */
import katex from "katex";

/** Past this many, tried or drawn, the rest stays as written: drawing them would hold the application. */
const MAX_FORMULAS = 500;

/** Where a `$` is code, a value or a name, or where MathML could not be drawn. */
const LITERAL = "script, style, textarea, title, option, pre, code, svg, math";

const mathml = (latex: string, displayMode: boolean): string | undefined => {
  try {
    const made = document.createElement("template");
    made.innerHTML = katex.renderToString(latex, { output: "mathml", displayMode, throwOnError: true, strict: false });
    return made.content.querySelector("math")?.outerHTML;
  } catch {
    // Not LaTeX after all, or not any that KaTeX knows: the text says more than an error would.
    return undefined;
  }
};

const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The index of the `$` that closes a formula opened before `from`, or -1. */
function closing(text: string, from: number, mark: string): number {
  for (let at = from; at < text.length; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === "$") return text.startsWith(mark, at) ? at : -1;
  }
  return -1;
}

/** The text as HTML with its formulas drawn; undefined when it holds none. */
function textWithFormulas(text: string, budget: { left: number }): string | undefined {
  let html = "";
  let kept = 0;
  let at = text.indexOf("$");
  while (at >= 0 && budget.left > 0) {
    if (text[at - 1] === "\\") {
      at = text.indexOf("$", at + 1);
      continue;
    }
    const mark = text.startsWith("$$", at) ? "$$" : "$";
    const start = at + mark.length;
    const end = closing(text, start, mark);
    const latex = end < 0 ? "" : text.slice(start, end);
    // "from $5 to $10", "5$ or 10$", "US$5": amounts, not formulas.
    const amount = mark === "$" && (/^\s|\s$/.test(latex) || /[\p{L}\p{N}]/u.test(text[at - 1] ?? "") || /\p{N}/u.test(text[end + 1] ?? ""));
    const tried = latex.trim() !== "" && !amount;
    if (tried) budget.left--;
    const drawn = tried ? mathml(latex, mark === "$$") : undefined;
    if (drawn === undefined) {
      at = text.indexOf("$", start);
      continue;
    }
    html += escapeText(text.slice(kept, at)) + drawn;
    kept = end + mark.length;
    at = text.indexOf("$", kept);
  }
  return kept === 0 ? undefined : html + escapeText(text.slice(kept));
}

/** The page with the formulas of its text drawn. Returned as it came when it holds none. */
export function withFormulas(html: string): string {
  if (!html.includes("$")) return html;
  // A template's content is inert: no script runs, no picture loads.
  const page = document.createElement("template");
  page.innerHTML = html;
  const texts = document.createTreeWalker(page.content, NodeFilter.SHOW_TEXT);
  const budget = { left: MAX_FORMULAS };
  const found: [Text, string][] = [];
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (!text.data.includes("$") || text.parentElement?.closest(LITERAL)) continue;
    const drawn = textWithFormulas(text.data, budget);
    if (drawn !== undefined) found.push([text, drawn]);
  }
  if (found.length === 0) return html;
  for (const [text, drawn] of found) {
    // One element around the sentence: in a flex row, such as a label, its pieces would be spread
    // apart. Of a name of its own, so that no selector of the page takes it for one of its elements.
    const sentence = document.createElement("page-text");
    sentence.innerHTML = drawn;
    text.replaceWith(sentence);
  }
  return page.innerHTML;
}
