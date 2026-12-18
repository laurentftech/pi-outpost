/**
 * Markdown, as Word structure.
 *
 * The document is parsed with the same remark stack the viewer renders through —
 * `remark-gfm` for tables and strikethrough, `remark-math` for equations, and
 * `normalizeMathDelimiters` ahead of both. That sharing is the point rather than a
 * convenience: the defect this module most needs to avoid is an export that
 * disagrees with the rendering the reader was looking at when they asked for it.
 * A second parser would make every disagreement possible; one parser makes a whole
 * class of them unrepresentable.
 *
 * What comes out is Word's own structure — heading styles, list numbering, table
 * rows — and never Markdown punctuation. A `#` that survives into the export is a
 * bug, not a heading.
 */
import {
  AlignmentType,
  BorderStyle,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  Math as MathEquation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Code, Heading, Image, List, PhrasingContent, Root, RootContent, Table as MdTable } from "mdast";
import { normalizeMathDelimiters } from "../markdownMath.ts";
import { latexToOmml } from "./mathmlToOmml.ts";
import { xmlSafe } from "./xmlText.ts";
import type { DiagramImage, PictureSource, ReferencedImage } from "./images.ts";

/** A block Word understands: everything here reduces to one of these two. */
export type DocxBlock = Paragraph | Table;

/** The face code is set in. Word resolves the first of these it has. */
const MONOSPACE = "Consolas, Courier New, monospace";

/** Bullets and numbers are indented by half an inch per level, as Word's own are. */
const INDENT_PER_LEVEL = 360;

/** The numbering definition ordered lists are drawn from; declared by `docxDocument`. */
export const ORDERED_NUMBERING = "md-ordered";

/**
 * The document as a tree.
 *
 * `parse()` rather than `run()`: the plugins used here are parser extensions —
 * they teach micromark to recognise tables and `$…$`, and produce their nodes
 * during parsing. No transform pass is wanted, and running one would invite
 * plugins that rewrite the tree between what is read and what is rendered.
 */
export function parseMarkdown(text: string): Root {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .parse(normalizeMathDelimiters(text));
}

/** What can sit inside a paragraph: a run, a link, or a native equation. */
type InlineContent = TextRun | ExternalHyperlink | MathEquation | ImageRun;

/** Marks carried down the inline tree, since Word states them per run. */
type Marks = {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  code?: boolean;
};

function runOf(text: string, marks: Marks): TextRun {
  return new TextRun({
    text: xmlSafe(text),
    bold: marks.bold,
    italics: marks.italics,
    strike: marks.strike,
    ...(marks.code === true ? { font: MONOSPACE } : {}),
  });
}

/**
 * Inline content as runs.
 *
 * Word has no nesting inside a run: bold-inside-a-link is a run that is bold and a
 * hyperlink, not a hyperlink containing bold. The marks therefore travel down the
 * tree as a value and are applied at each leaf.
 */
function inlineRuns(nodes: readonly PhrasingContent[], refs: Refs, marks: Marks = {}): InlineContent[] {
  const out: InlineContent[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        out.push(runOf(node.value, marks));
        break;
      case "strong":
        out.push(...inlineRuns(node.children, refs, { ...marks, bold: true }));
        break;
      case "emphasis":
        out.push(...inlineRuns(node.children, refs, { ...marks, italics: true }));
        break;
      case "delete":
        out.push(...inlineRuns(node.children, refs, { ...marks, strike: true }));
        break;
      case "inlineCode":
        out.push(runOf(node.value, { ...marks, code: true }));
        break;
      case "link":
        // The children carry the label; the hyperlink carries the target. A link
        // whose runs were dropped would leave a target with nothing to click.
        out.push(
          new ExternalHyperlink({
            children: inlineRuns(node.children, refs, marks),
            link: node.url,
          }),
        );
        break;
      case "break":
        out.push(new TextRun({ text: "", break: 1 }));
        break;
      case "image": {
        // A diagram is drawn by the application, not by Word: it travels as a
        // link naming the file, never as a picture that could not be had
        const drawio = isDrawioReference(node.url);
        if (drawio || isBpmnReference(node.url)) {
          const label = drawio ? drawioLinkLabel(node.url, node.alt) : bpmnLinkLabel(node.url, node.alt);
          out.push(new ExternalHyperlink({ children: [runOf(label, marks)], link: node.url }));
          break;
        }
        // A reference the export could load is the picture the reader saw; one it
        // could not — a file that is gone, a path the server refuses, an absolute
        // URL it will not reach for — falls back to the words the author wrote
        // about it, because losing those silently would lose content.
        const picture = refs.get(node);
        if (picture === undefined) out.push(runOf(node.alt ?? node.url, marks));
        else out.push(pictureRun(picture, node.alt));
        break;
      }
      case "inlineMath":
        out.push(...equationRuns(node.value, false, marks));
        break;
      default:
        // Anything the mapping does not know is still content: carry whatever text
        // hangs beneath it rather than dropping the node on the floor.
        out.push(...inlineRuns(childPhrasing(node), refs, marks));
        break;
    }
  }
  return out;
}

/**
 * An equation, as a native Word equation where that is possible.
 *
 * The fallback is the point of the shape here: a formula the transform cannot model
 * comes back as its own LaTeX source in a monospace run, because a reader who sees
 * `\frac{a}{b}` knows what was meant, and a reader shown a confidently wrong
 * equation does not know anything is missing. One unmappable formula must never
 * cost the document.
 */
function equationRuns(latex: string, displayMode: boolean, marks: Marks): InlineContent[] {
  try {
    return [new MathEquation({ children: latexToOmml(latex, displayMode) })];
  } catch {
    return [runOf(latex, { ...marks, code: true })];
  }
}

/** The phrasing children of a node the mapping does not recognise, if it has any. */
function childPhrasing(node: RootContent): readonly PhrasingContent[] {
  const children = (node as { children?: unknown }).children;
  return Array.isArray(children) ? (children as PhrasingContent[]) : [];
}

const HEADING_FOR_DEPTH = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
] as const;

function headingBlock(node: Heading, refs: Refs): Paragraph {
  return new Paragraph({
    heading: HEADING_FOR_DEPTH[Math.min(node.depth, 6) - 1],
    children: inlineRuns(node.children, refs),
  });
}

/**
 * A code block, line by line.
 *
 * One paragraph per line rather than one paragraph with breaks: Word keeps a
 * paragraph together, and a long listing that cannot break across a page is a
 * listing that runs off the bottom of one. Leading whitespace is preserved by
 * carrying the line's text verbatim — the writer marks the run `xml:space="preserve"`.
 */
function codeBlocks(node: Code): Paragraph[] {
  return node.value.split("\n").map(
    (line) =>
      new Paragraph({
        // A blank line still needs a run, or the paragraph collapses and the
        // listing loses the gap the author put in it.
        children: [new TextRun({ text: xmlSafe(line === "" ? " " : line), font: MONOSPACE })],
        spacing: { before: 0, after: 0 },
      }),
  );
}

/**
 * How wide the text is on the page, in the pixels the writer measures images in.
 *
 * A Letter page with one-inch margins leaves 6.5 inches. The writer converts a
 * pixel to an EMU at 96 dpi (9525 EMU each), so 624 px is 5 943 600 EMU — the
 * figure the capability states. Anything wider is scaled down to it, keeping its
 * proportions, because a picture wider than the text block is a picture with its
 * right-hand side off the page.
 */
const TEXT_WIDTH_PX = 624;

/** A diagram's size on the page: its own, unless that is wider than the text. */
export function diagramSize(width: number, height: number): { width: number; height: number } {
  if (width <= TEXT_WIDTH_PX) return { width: Math.round(width), height: Math.round(height) };
  return { width: TEXT_WIDTH_PX, height: Math.round((height * TEXT_WIDTH_PX) / width) };
}

/** Whether a fence is a diagram rather than a listing. */
function isDiagram(node: Code): boolean {
  return (node.lang ?? "").toLowerCase() === "mermaid";
}

/**
 * Every diagram in the document, drawn before the tree is walked.
 *
 * Rendering is asynchronous and the walk is not, so the pictures are made first
 * and looked up by node during it. A diagram that will not draw maps to `undefined`
 * and falls back to its source, which is a local failure by design: one diagram
 * that cannot be produced must not cost the document.
 */
async function renderDiagrams(root: Root, render: PictureSource["renderDiagram"]): Promise<Map<Code, DiagramImage>> {
  const drawn = new Map<Code, DiagramImage>();
  if (render === undefined) return drawn;
  const fences: Code[] = [];
  const walk = (node: { type: string; children?: unknown[] }) => {
    if (node.type === "code" && isDiagram(node as Code)) fences.push(node as Code);
    for (const child of (node.children ?? []) as { type: string; children?: unknown[] }[]) walk(child);
  };
  walk(root);

  for (const [index, fence] of fences.entries()) {
    try {
      drawn.set(fence, await render(fence.value, `docx-export-${index}`));
    } catch {
      // Left out of the map on purpose: the walk falls back to the source text.
    }
  }
  return drawn;
}

/** How many mermaid fences the document holds — the ones a caller without a renderer leaves as code. */
export function countDiagrams(text: string): number {
  let count = 0;
  const walk = (node: { type: string; children?: unknown[] }) => {
    if (node.type === "code" && isDiagram(node as Code)) count++;
    for (const child of (node.children ?? []) as { type: string; children?: unknown[] }[]) walk(child);
  };
  walk(parseMarkdown(text));
  return count;
}

/** Where a loaded picture is looked up during the walk. */
type Refs = Map<Image, ReferencedImage>;

/**
 * Every referenced picture in the document, loaded before the tree is walked.
 *
 * The same shape of answer diagrams take, for the same reason: fetching is
 * asynchronous and the walk is not. Keyed by node rather than by path, because
 * two references to one file are two nodes with two alt texts — and deduplicated
 * by path before fetching, so that file is asked for once. A reference that will
 * not load is simply absent from the map, and the walk falls back to its alt text.
 */
/** A picture reference to a workspace `.drawio` file (not one on another site). */
export function isDrawioReference(url: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url) && /\.(drawio|dio)$/i.test(url.split(/[?#]/)[0]);
}

export function isBpmnReference(url: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url) && /\.bpmn$/i.test(url.split(/[?#]/)[0]);
}

function diagramLinkLabel(url: string, alt: string | null | undefined, kind: string): string {
  let path = url.split(/[?#]/)[0].replace(/^\.\//, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // A path that is not valid percent-encoding is shown as written
  }
  return alt && alt.trim() !== "" ? `${alt.trim()} (${kind}: ${path})` : `${kind}: ${path}`;
}

/** What a `.drawio` reference reads as where it cannot be drawn: its words, and the file. */
export function drawioLinkLabel(url: string, alt: string | null | undefined): string {
  return diagramLinkLabel(url, alt, "draw.io diagram");
}

export function bpmnLinkLabel(url: string, alt: string | null | undefined): string {
  return diagramLinkLabel(url, alt, "BPMN diagram");
}

async function loadReferences(root: Root, source: PictureSource): Promise<Refs> {
  const refs: Refs = new Map();
  const { imageKey, loadImage } = source;
  if (imageKey === undefined || loadImage === undefined) return refs;
  const nodes: Image[] = [];
  const walk = (node: { type: string; children?: unknown[] }) => {
    if (node.type === "image" && !isDrawioReference((node as Image).url) && !isBpmnReference((node as Image).url)) nodes.push(node as Image);
    for (const child of (node.children ?? []) as { type: string; children?: unknown[] }[]) walk(child);
  };
  walk(root);

  // Keyed by what the reference resolves to, and holding the misses as well as the
  // hits: a file that is not there must not be asked for once per mention.
  const byKey = new Map<string, ReferencedImage | undefined>();
  for (const node of nodes) {
    const key = imageKey(node.url);
    // Not ours to fetch — an absolute URL, a data URI, a protocol-relative host.
    if (key === undefined) continue;
    if (!byKey.has(key)) byKey.set(key, await loadImage(node.url));
    const picture = byKey.get(key);
    if (picture !== undefined) refs.set(node, picture);
  }
  return refs;
}

/**
 * A vector as a picture run, with a raster behind it.
 *
 * The raster is not optional — it is what a reader without SVG support sees, and
 * the writer's own type requires it. Word draws the vector. A rendered diagram
 * and a referenced figure go through this one function, so a reader cannot get a
 * sharp diagram and a soft figure out of the same document.
 */
function vectorRun(image: DiagramImage): ImageRun {
  return new ImageRun({
    type: "svg",
    // Bytes, not the markup string: the writer reads a `string` here as base64
    // and tries to decode it, so handing it SVG source throws before a single
    // diagram is written. Encoding it makes the intent unambiguous.
    data: new TextEncoder().encode(image.svg),
    fallback: { type: "png", data: image.png },
    transformation: diagramSize(image.width, image.height),
  });
}

/** A diagram, centred in a paragraph of its own. */
function diagramBlock(image: DiagramImage): Paragraph {
  return new Paragraph({ alignment: AlignmentType.CENTER, children: [vectorRun(image)] });
}

/**
 * A referenced picture, as the run that draws it.
 *
 * A raster travels as the format it already is — the bytes that were on disk, not
 * a redrawing of them — carrying the physical size its own pixels imply, scaled
 * down to the text width when it would otherwise run off the page.
 */
function pictureRun(reference: ReferencedImage, alt?: string | null): ImageRun {
  if (reference.kind === "vector") return vectorRun(reference.image);
  return new ImageRun({
    type: reference.type,
    data: reference.bytes,
    transformation: diagramSize(reference.width, reference.height),
    ...altTextOf(alt),
  });
}

/**
 * A picture's alternative text, from the Markdown that referenced it.
 *
 * `![the third quarter's revenue](chart.png)` says what the picture is, and that was
 * being dropped: the document came out with `descr=""`, so a reader — a screen reader,
 * or the extraction reading the document back — had nothing. `pptx_create` has always
 * written it, and the two writers had no business disagreeing.
 *
 * `name` is required by the writer and is not the alt text: it is the shape's name in
 * the drawing, which Word shows in the selection pane.
 */
function altTextOf(alt: string | null | undefined): { altText?: { name: string; description: string } } {
  const description = alt?.trim() ?? "";
  return description === "" ? {} : { altText: { name: "Picture", description } };
}

/**
 * Where ordered lists are up to, and whether we are inside a quotation.
 *
 * The quotation depth is carried rather than applied afterwards: a `Paragraph` is
 * built from its options and cannot be re-styled once made, so the indent and the
 * rule have to be known at the point each paragraph is constructed.
 */
type ListState = { instance: number; quoteDepth: number; diagrams: Map<Code, DiagramImage>; images: Refs };

/** Indented and ruled on the left, which is what a quotation looks like in Word. */
function quoteStyle(depth: number) {
  return depth === 0
    ? {}
    : {
        indent: { left: INDENT_PER_LEVEL * depth },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: "CCCCCC", space: 12 } },
      };
}

/**
 * A list, flattened.
 *
 * Word has no nested list element: nesting is a level on each paragraph, and the
 * numbering definition supplies the marker. An ordered list takes a fresh
 * `instance` so the second list in a document starts at 1 rather than continuing
 * the first one's count.
 */
function listBlocks(node: List, state: ListState, level = 0): DocxBlock[] {
  const ordered = node.ordered === true;
  const instance = ordered ? state.instance++ : 0;
  const out: DocxBlock[] = [];

  for (const item of node.children) {
    let first = true;
    for (const child of item.children) {
      if (child.type === "list") {
        out.push(...listBlocks(child, state, level + 1));
        continue;
      }
      if (child.type === "paragraph") {
        out.push(
          new Paragraph({
            children: inlineRuns(child.children, state.images),
            // Only the item's first paragraph carries the marker; a second one is a
            // continuation of the same item and must not be numbered again.
            ...(first
              ? ordered
                ? { numbering: { reference: ORDERED_NUMBERING, level, instance } }
                : { bullet: { level } }
              : { indent: { left: INDENT_PER_LEVEL * (level + 1) } }),
          }),
        );
        first = false;
        continue;
      }
      out.push(...blocksFrom([child], state));
    }
  }
  return out;
}

function tableBlock(node: MdTable, refs: Refs): Table {
  const rows = node.children.map(
    (row, index) =>
      new TableRow({
        // The header row repeats when the table breaks across pages, which is what
        // marking it as a header is actually for.
        tableHeader: index === 0,
        children: row.children.map(
          (cell) =>
            new TableCell({
              children: [new Paragraph({ children: inlineRuns(cell.children, refs) })],
            }),
        ),
      }),
  );
  return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } });
}

/** A horizontal rule: an empty paragraph wearing a bottom border. */
function thematicBreakBlock(): Paragraph {
  return new Paragraph({
    children: [],
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } },
  });
}

function blocksFrom(nodes: readonly RootContent[], state: ListState): DocxBlock[] {
  const out: DocxBlock[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "heading":
        out.push(headingBlock(node, state.images));
        break;
      case "paragraph":
        out.push(new Paragraph({ children: inlineRuns(node.children, state.images), ...quoteStyle(state.quoteDepth) }));
        break;
      case "list":
        out.push(...listBlocks(node, state));
        break;
      case "table":
        out.push(tableBlock(node, state.images));
        break;
      case "code": {
        // A diagram that drew becomes a picture; one that did not falls back to its
        // source, which is still the thing the author wrote.
        const drawn = state.diagrams.get(node);
        if (drawn === undefined) out.push(...codeBlocks(node));
        else out.push(diagramBlock(drawn));
        break;
      }
      case "blockquote":
        out.push(...blocksFrom(node.children, { ...state, quoteDepth: state.quoteDepth + 1 }));
        break;
      case "thematicBreak":
        out.push(thematicBreakBlock());
        break;
      case "math":
        // A display equation is a block of its own, centred — never folded into the
        // paragraph beside it, which is the distinction the source drew by using
        // `$$` and the reader saw on screen.
        out.push(
          new Paragraph({
            children: equationRuns(node.value, true, {}),
            alignment: AlignmentType.CENTER,
          }),
        );
        break;
      default: {
        // Unknown block: keep whatever text it holds rather than losing it.
        const runs = inlineRuns(childPhrasing(node), state.images);
        if (runs.length > 0) out.push(new Paragraph({ children: runs }));
        break;
      }
    }
  }
  return out;
}

/**
 * The document's blocks, in the order it declares them.
 *
 * Asynchronous only because pictures have to be produced — diagrams drawn,
 * references loaded — which happens once up front rather than during the walk:
 * the mapping itself stays a plain recursive function over the tree, which is
 * much easier to reason about than one that awaits inside itself. Who produces
 * them, and how, is the caller's (`PictureSource`).
 */
export async function markdownToDocx(text: string, source: PictureSource = {}): Promise<DocxBlock[]> {
  const root = parseMarkdown(text);
  const diagrams = await renderDiagrams(root, source.renderDiagram);
  const images = await loadReferences(root, source);
  return blocksFrom(root.children, { instance: 0, quoteDepth: 0, diagrams, images });
}
