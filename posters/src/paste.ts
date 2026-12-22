/**
 * What the person pastes into a poster, read from the clipboard: text with its look, or a picture.
 *
 * Text copied from Word comes as a whole HTML document: classes and a stylesheet, `mso-`
 * declarations, `<o:p>` elements, list markers built from nested spans. None of it is cleaned:
 * the text is read out of it, run by run, with the few things worth keeping, and written again
 * from nothing. What is not read cannot reach the poster, a script or a remote picture included.
 *
 * Browser only.
 */

/** The class of a pasted run: the editor handles it as part of its text, never as an element of its own. */
export const PASTED_RUN = "poster-run";

/** What a run of text keeps of its look; absent: the poster's own. */
export interface Look {
  "font-family"?: string;
  "font-size"?: string;
  color?: string;
  "font-weight"?: "bold";
  "font-style"?: "italic";
  "text-decoration"?: "underline";
}

interface Run {
  text: string;
  look: Look;
}

export interface PastedText {
  lines: Run[][];
  /** Pictures the copied text held, which the clipboard does not carry. */
  pictures: number;
}

export type Pasted = { kind: "text"; text: PastedText } | { kind: "picture"; file: File };

const LOOK_NAMES = ["font-family", "font-size", "color", "font-weight", "font-style", "text-decoration"] as const;
const SKIPPED = new Set(["style", "script", "title", "meta", "link", "xml", "template", "noscript", "iframe", "object", "svg"]);
const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "ul", "ol", "table", "tr", "td", "th", "blockquote", "pre", "section", "article", "header", "footer"]);
const GENERIC_FONT = /(^|,)\s*(serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/i;

/** A size in the poster's pixels: Word writes points. Any other unit depends on what is around it. */
function pixels(size: string): string | undefined {
  const read = /^([\d.]+)(pt|px)$/.exec(size);
  if (!read) return undefined;
  const value = Number(read[1]) * (read[2] === "pt" ? 4 / 3 : 1);
  return value > 0 ? `${Math.round(value * 10) / 10}px` : undefined;
}

/** `look` with what `style` declares over it. */
function styled(look: Look, style: CSSStyleDeclaration): Look {
  const next = { ...look };
  const font = style.getPropertyValue("font-family");
  if (font && !/inherit|initial|var\(/.test(font)) next["font-family"] = GENERIC_FONT.test(font) ? font : `${font}, sans-serif`;
  const size = pixels(style.getPropertyValue("font-size"));
  if (size) next["font-size"] = size;
  const color = style.getPropertyValue("color");
  // windowtext is Word's "automatic": the reader's own text colour, so here the poster's.
  if (/^windowtext$/i.test(color)) delete next.color;
  else if (color && !/inherit|initial|currentcolor|var\(/i.test(color)) next.color = color;
  const weight = style.getPropertyValue("font-weight");
  if (weight === "bold" || Number(weight) >= 600) next["font-weight"] = "bold";
  else if (weight === "normal" || Number(weight) > 0) delete next["font-weight"];
  const slant = style.getPropertyValue("font-style");
  if (slant === "italic" || slant === "oblique") next["font-style"] = "italic";
  else if (slant === "normal") delete next["font-style"];
  const line = style.getPropertyValue("text-decoration-line") || style.getPropertyValue("text-decoration");
  if (line.includes("underline")) next["text-decoration"] = "underline";
  else if (line.startsWith("none")) delete next["text-decoration"];
  return next;
}

function tagLook(tag: string, look: Look): Look {
  if (tag === "b" || tag === "strong" || /^h[1-6]$/.test(tag)) return { ...look, "font-weight": "bold" };
  if (tag === "i" || tag === "em") return { ...look, "font-style": "italic" };
  if (tag === "u") return { ...look, "text-decoration": "underline" };
  return look;
}

/** The marker Word drew before a list item: its bullets are letters of a symbol font. */
function marker(drawn: string): string {
  const text = drawn.replace(/[\s\u00a0]+/g, "");
  return /[\p{L}\p{N}]{1,4}[.)]/u.test(text) || /^\p{N}+$/u.test(text) ? text : "•";
}

/** Drops empty lines at both ends, and the spaces at both ends of each line. */
function trimmed(lines: Run[][]): Run[][] {
  const tidy = lines.map((line) => {
    const runs = line.filter((run) => run.text !== "");
    if (runs[0]) runs[0].text = runs[0].text.replace(/^ +/, "");
    const last = runs.at(-1);
    if (last) last.text = last.text.replace(/ +$/, "");
    const kept = runs.filter((run) => run.text !== "");
    return kept.some((run) => /[^\s\u00a0]/.test(run.text)) ? kept : [];
  });
  while (tidy[0]?.length === 0) tidy.shift();
  while (tidy.at(-1)?.length === 0) tidy.pop();
  return tidy;
}

/** The text of `html` with its look, as Word, a browser or a mail program copies it. */
export function readHtml(html: string): PastedText {
  // Inert documents: nothing parsed into them runs or loads.
  const inert = document.implementation.createHTMLDocument("");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const rules: CSSStyleRule[] = [];
  for (const source of parsed.querySelectorAll("style")) {
    // A stylesheet read and applied to nothing. Word wraps its own in an HTML comment.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync((source.textContent ?? "").replace(/<!--|-->/g, ""));
    for (const rule of sheet.cssRules) if ("selectorText" in rule) rules.push(rule as CSSStyleRule);
  }
  const lines: Run[][] = [[]];
  let pictures = 0;
  // A block starts on a line of its own; an empty one is an empty line, as Word's blank paragraphs are.
  let open = false;
  const newLine = () => {
    lines.push([]);
    open = false;
  };
  const add = (text: string, look: Look) => {
    if (text === "") return;
    lines.at(-1)!.push({ text, look });
    open = true;
  };
  // `line` is the look of the paragraph around: a list marker's own spans name a symbol font.
  const walk = (node: Node, look: Look, line: Look, pre: boolean) => {
    if (node.nodeType === 3) {
      const text = node.nodeValue!;
      if (pre) {
        for (const [index, part] of text.split(/\r?\n/).entries()) {
          if (index) newLine();
          add(part, look);
        }
        return;
      }
      const flat = text.replace(/[^\S\u00a0]+/g, " ");
      // The spaces between two blocks are the markup's own.
      if (flat === " " && !open) return;
      const before = lines.at(-1)!.at(-1)?.text;
      add(before?.endsWith(" ") ? flat.replace(/^ /, "") : flat, look);
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    const tag = element.localName;
    if (SKIPPED.has(tag)) return;
    if (tag === "img") {
      pictures += 1;
      return;
    }
    if (tag === "br") return newLine();
    const written = element.getAttribute("style") ?? "";
    if (/display:\s*none|mso-hide:\s*all/i.test(written)) return;
    if (/mso-list:\s*Ignore/i.test(written)) return add(`${marker(element.textContent ?? "")} `, line);
    let own = tagLook(tag, look);
    for (const rule of rules) {
      try {
        if (element.matches(rule.selectorText)) own = styled(own, rule.style);
      } catch {
        // A selector this browser does not know selects nothing.
      }
    }
    // An inert document's element: its declarations are parsed, none is applied.
    if (written) {
      const holder = inert.createElement("span");
      holder.setAttribute("style", written);
      own = styled(own, holder.style);
    }
    const block = BLOCKS.has(tag);
    if (block && open) newLine();
    const from = lines.length;
    if (tag === "li") {
      const list = element.parentElement;
      let depth = 0;
      for (let above = list?.parentElement; above; above = above.parentElement) if (above.localName === "ul" || above.localName === "ol") depth += 1;
      const items = [...(list?.children ?? [])].filter((child) => child.localName === "li");
      const start = Number(list?.getAttribute("start") ?? 1) || 1;
      add(`${"\u00a0".repeat(depth * 4)}${list?.localName === "ol" ? `${start + items.indexOf(element)}.` : "•"} `, own);
    }
    for (const child of node.childNodes) walk(child, own, block ? own : line, pre || tag === "pre");
    if (block && (open || (tag === "p" && lines.length === from))) newLine();
  };
  walk(parsed.body, {}, {}, false);
  return { lines: trimmed(lines), pictures };
}

export function readPlain(text: string): PastedText {
  // Word's line break inside a paragraph is a vertical tab.
  return { lines: trimmed(text.split(/\r\n|[\r\n\v]/).map((line) => [{ text: line, look: {} }])), pictures: 0 };
}

/**
 * What to paste. Word puts a picture of the copied text beside the text itself, so text wins
 * whenever there is some; a picture copied in a browser comes with an `<img>` and no text.
 */
export function readClipboard(data: Pick<DataTransfer, "getData" | "files">): Pasted | undefined {
  const html = data.getData("text/html");
  const rich = html ? readHtml(html) : undefined;
  if (rich?.lines.length) return { kind: "text", text: rich };
  const file = [...data.files].find((candidate) => candidate.type.startsWith("image/"));
  if (file) return { kind: "picture", file };
  const plain = readPlain(data.getData("text/plain"));
  return plain.lines.length ? { kind: "text", text: plain } : undefined;
}

/** What every run shares: set on the text box itself, where the Format panel reads and changes it. */
export function sharedLook(text: PastedText): Look {
  const runs = text.lines.flat().filter((run) => /[^\s\u00a0]/.test(run.text));
  const shared: Look = {};
  for (const name of LOOK_NAMES) {
    const value = runs[0]?.look[name];
    if (value !== undefined && runs.every((run) => run.look[name] === value)) Object.assign(shared, { [name]: value });
  }
  return shared;
}

/**
 * The text as markup that may stand inside any text of a poster, a heading or a paragraph
 * included: lines apart by `<br>`, looks on spans. `left` are the names not to write.
 */
export function pastedMarkup(text: PastedText, left: readonly string[] = []): string {
  const inert = document.implementation.createHTMLDocument("");
  const holder = inert.createElement("div");
  for (const [index, line] of text.lines.entries()) {
    if (index) holder.append(inert.createElement("br"));
    let last: { key: string; node: HTMLElement | undefined } | undefined;
    for (const run of line) {
      const look = Object.entries(run.look).filter(([name]) => !left.includes(name));
      const key = JSON.stringify(look);
      if (last?.key !== key) {
        const span = look.length ? inert.createElement("span") : undefined;
        if (span) span.className = PASTED_RUN;
        for (const [name, value] of look) span!.style.setProperty(name, value as string);
        if (span) holder.append(span);
        last = { key, node: span };
      }
      (last.node ?? holder).append(run.text);
    }
  }
  return holder.innerHTML;
}

/** The first font each run names, without repeats. */
export function pastedFonts(text: PastedText): string[] {
  const fonts = text.lines.flat().flatMap((run) => run.look["font-family"]?.split(",")[0]!.replace(/["']/g, "").trim() ?? []);
  return [...new Set(fonts)];
}

/** Whether this computer has `font`: text drawn with it then differs from one of the two fallbacks. */
export function fontInstalled(font: string): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const width = (fonts: string) => {
    context.font = `72px ${fonts}`;
    return context.measureText("Bonjour mmmiiiWWW 0123").width;
  };
  const name = JSON.stringify(font);
  return ["monospace", "serif"].some((fallback) => width(`${name}, ${fallback}`) !== width(fallback));
}
