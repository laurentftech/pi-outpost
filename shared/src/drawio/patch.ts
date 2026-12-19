/**
 * Puts new positions, waypoints and connector styles into a draw.io file's own text, and
 * changes nothing else: cells are named by their place in the document, since ids repeat
 * between pages and an `<object>` carries its cell's.
 */
import { scanXml, type TagSpan } from "../xml.ts";
import { DrawioReadError, type InflatePage } from "./read.ts";

export interface CellPatch {
  style?: string;
  x?: number;
  y?: number;
  /** All the waypoints; empty removes them. */
  points?: Array<{ x: number; y: number }>;
}

/** By the cell's index in its page, as `readDrawio` lists them. */
export type PagePatch = ReadonlyMap<number, CellPatch>;

interface TextEdit extends TagSpan {
  text: string;
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "&#10;");

const SPACE = /\s/;

/**
 * The tag with one attribute set. Walked one character at a time: text inside another
 * attribute's value is never taken for one, and no input makes it look back.
 */
export function setAttribute(tag: string, name: string, value: string): string {
  const written = `${name}="${escape(value)}"`;
  let at = 1;
  while (at < tag.length && !SPACE.test(tag[at]!) && tag[at] !== "/" && tag[at] !== ">") at += 1;
  while (at < tag.length) {
    while (at < tag.length && (SPACE.test(tag[at]!) || tag[at] === "/")) at += 1;
    const start = at;
    while (at < tag.length && !SPACE.test(tag[at]!) && tag[at] !== "=" && tag[at] !== "/" && tag[at] !== ">") at += 1;
    const found = tag.slice(start, at);
    while (at < tag.length && SPACE.test(tag[at]!)) at += 1;
    if (tag[at] !== "=") {
      if (at === start || tag[at] === ">") break;
      continue;
    }
    at += 1;
    while (at < tag.length && SPACE.test(tag[at]!)) at += 1;
    const quote = tag[at];
    if (quote !== '"' && quote !== "'") break;
    const end = tag.indexOf(quote, at + 1);
    if (end === -1) break;
    at = end + 1;
    if (found === name) return `${tag.slice(0, start)}${written}${tag.slice(at)}`;
  }
  const close = tag.endsWith("/>") ? "/>" : ">";
  return `${tag.slice(0, -close.length).trimEnd()} ${written}${close}`;
}

const waypoints = (points: Array<{ x: number; y: number }>) =>
  points.length === 0 ? "" : `<Array as="points">${points.map(({ x, y }) => `<mxPoint x="${x}" y="${y}"/>`).join("")}</Array>`;

function patchModel(model: string, patch: PagePatch): string {
  const edits: TextEdit[] = [];
  const stack: string[] = [];
  let index = -1;
  let current: CellPatch | undefined;
  /** The geometry being read, whose waypoints are to be replaced. */
  let geometry: { insertAt: number; depth: number; replaced: boolean } | undefined;
  let arrayStart: number | undefined;

  scanXml(model, (event, span) => {
    if (event.kind === "text" || span === undefined) return;
    if (event.kind === "close") {
      stack.pop();
      if (event.name === "Array" && arrayStart !== undefined && geometry !== undefined && stack.length === geometry.depth + 1) {
        edits.push({ start: arrayStart, end: span.end, text: geometry.replaced ? "" : waypoints(current!.points!) });
        geometry.replaced = true;
        arrayStart = undefined;
      } else if (event.name === "mxGeometry" && geometry !== undefined && stack.length === geometry.depth) {
        if (!geometry.replaced) edits.push({ start: geometry.insertAt, end: geometry.insertAt, text: waypoints(current!.points!) });
        geometry = undefined;
      } else if (event.name === "mxCell") current = undefined;
      return;
    }
    const tag = model.slice(span.start, span.end);
    if (event.name === "mxCell") {
      index += 1;
      current = patch.get(index);
      if (current?.style !== undefined) edits.push({ ...span, text: setAttribute(tag, "style", current.style) });
      if (event.selfClosing) current = undefined;
    } else if (event.name === "mxGeometry" && current !== undefined && stack[stack.length - 1] === "mxCell") {
      let next = tag;
      if (current.x !== undefined) next = setAttribute(next, "x", String(current.x));
      if (current.y !== undefined) next = setAttribute(next, "y", String(current.y));
      if (current.points !== undefined && event.selfClosing && current.points.length > 0) next = `${next.replace(/\s*\/>$/, ">")}${waypoints(current.points)}</mxGeometry>`;
      if (next !== tag) edits.push({ ...span, text: next });
      if (current.points !== undefined && !event.selfClosing) geometry = { insertAt: span.end, depth: stack.length, replaced: false };
    } else if (event.name === "Array" && geometry !== undefined && stack.length === geometry.depth + 1 && event.attributes.get("as") === "points") {
      if (event.selfClosing) {
        edits.push({ ...span, text: waypoints(current!.points!) });
        geometry.replaced = true;
      } else arrayStart = span.start;
    }
    if (!event.selfClosing) stack.push(event.name);
  });

  // Back to front, so that an edit never moves one still to make; an insertion right after a tag follows it
  return edits
    .map((edit, order) => ({ ...edit, order }))
    .sort((a, b) => b.start - a.start || b.order - a.order)
    .reduce((text, { start, end, text: replacement }) => `${text.slice(0, start)}${replacement}${text.slice(end)}`, model);
}

/**
 * The file with each page's patch applied. A page without one keeps its exact text; a
 * compressed page that has one is written back uncompressed, which draw.io reads as well.
 */
export function patchDrawio(xml: string, patches: ReadonlyMap<number, PagePatch>, inflatePage?: InflatePage): string {
  const needed = (page: number) => {
    const patch = patches.get(page);
    return patch !== undefined && patch.size > 0 ? patch : undefined;
  };
  if (!/<mxfile\b/.test(xml)) {
    const patch = needed(0);
    return patch === undefined ? xml : patchModel(xml, patch);
  }
  let page = -1;
  return xml.replace(/<diagram\b[^>]*?(?:\/>|>([\s\S]*?)<\/diagram>)/g, (whole, body: string | undefined) => {
    page += 1;
    const patch = needed(page);
    if (patch === undefined || body === undefined) return whole;
    const model = body.trim();
    if (!model.startsWith("<") && inflatePage === undefined) throw new DrawioReadError("its compressed data cannot be read here");
    const at = whole.lastIndexOf("</diagram>") - body.length;
    return `${whole.slice(0, at)}${model.startsWith("<") ? patchModel(body, patch) : patchModel(inflatePage!(model), patch)}</diagram>`;
  });
}
