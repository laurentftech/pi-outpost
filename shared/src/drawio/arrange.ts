/**
 * Arranges draw.io pages (diagram-arrange): repairs where connectors meet shapes, and places
 * the shapes again as a flow when that is not enough. Works on a normalised copy of each page
 * and answers with a patch for the original text.
 *
 * The copy has ids of its own, n0, n1…: the advice is followed by id, ids repeat between
 * pages, and they may hold characters a pattern would trip on. Its connectors all sit on the
 * layer, with absolute waypoints, because the advice speaks in page coordinates.
 */
import { layeredLayout, type FlowDirection } from "../layeredLayout.ts";
import { checkPages } from "./check.ts";
import { followAdvice, setStyle } from "./followAdvice.ts";
import type { CellPatch, PagePatch } from "./patch.ts";
import { readDrawio, type DrawioCell, type DrawioPage } from "./read.ts";
import { writeDrawio } from "./write.ts";

export type ArrangeLayout = "auto" | "keep" | "flow";
export interface ArrangeOptions {
  layout?: ArrangeLayout;
  direction?: "auto" | FlowDirection;
}

export type ArrangeStage = "unchanged" | "connectors" | "flow";
export interface ArrangedPage {
  name: string;
  stage: ArrangeStage;
  direction?: FlowDirection;
  before: number;
  after: number;
  /** Why the shapes were not placed again, when that would have been the next step. */
  refused?: string;
  patch: PagePatch;
}

/** Past this a page is no diagram a reader follows, and checking it over and over takes too long. */
export const MAX_ARRANGED_CELLS = 400;
/** A shape this many times another's size is a zone drawn around it, not a box dropped on it. */
const ZONE_RATIO = 2;
const GRID = 10;
/** The defects that only moving shapes can cure. */
const NEEDS_MOVING = /^shapes .* overlap$|lies partly outside its container|runs through shape|sits on shape/;
const MANY_DEFECTS = 3;
const ATTACHMENT = /(^|;)(?:exit|entry)(?:X|Y|Dx|Dy|Perimeter)=[^;]*/g;

interface Box { x: number; y: number; width: number; height: number }
type Shape = DrawioCell & { id: string; geometry: NonNullable<DrawioCell["geometry"]> };
interface Link { cell: DrawioCell & { id: string }; order: number; from: Shape; to: Shape; /** Attached to the placed shapes themselves, not to something inside them. */ direct: boolean }

const isShape = (cell: DrawioCell | undefined): cell is Shape => cell !== undefined && cell.vertex && cell.geometry !== undefined && !cell.geometry.relative;
const contains = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const area = (box: Box) => box.width * box.height;

function normalise(page: DrawioPage): { page: DrawioPage; origins: Map<number, { x: number; y: number }> } {
  const index = new Map<string, number>();
  page.cells.forEach((cell, at) => {
    if (cell.id !== undefined && !index.has(cell.id)) index.set(cell.id, at);
  });
  const rename = (id: string | undefined) => (id === undefined ? undefined : `n${index.get(id) ?? "-missing"}`);
  const at = (id: string | undefined) => (id === undefined ? undefined : page.cells[index.get(id) ?? -1]);
  const origins = new Map<number, { x: number; y: number }>();
  const cells = page.cells.map((source, order): DrawioCell => {
    const cell: DrawioCell = { ...structuredClone(source), id: `n${order}`, parent: rename(source.parent), source: rename(source.source), target: rename(source.target) };
    if (!cell.edge || cell.geometry === undefined) return cell;
    // Up to the layer: the first ancestor that is not drawn
    let parent = at(source.parent);
    const origin = { x: 0, y: 0 };
    for (let depth = 0; parent !== undefined && (parent.vertex || parent.edge) && depth < page.cells.length; depth++) {
      if (parent.edge || parent.geometry?.relative) return cell;
      origin.x += parent.geometry?.x ?? 0;
      origin.y += parent.geometry?.y ?? 0;
      parent = at(parent.parent);
    }
    if (parent?.id === undefined || parent.id === source.parent) return cell;
    origins.set(order, origin);
    const move = (point: { x: number; y: number }) => ({ x: point.x + origin.x, y: point.y + origin.y });
    cell.parent = rename(parent.id);
    cell.geometry.points = cell.geometry.points.map(move);
    if (cell.geometry.sourcePointAt) cell.geometry.sourcePointAt = move(cell.geometry.sourcePointAt);
    if (cell.geometry.targetPointAt) cell.geometry.targetPointAt = move(cell.geometry.targetPointAt);
    return cell;
  });
  return { page: { name: page.name, cells }, origins };
}

/** The shapes that move as one (those on a layer), what links them, and what is linked to nothing. */
function graphOf(page: DrawioPage) {
  const byId = new Map(page.cells.map((cell) => [cell.id!, cell]));
  const onLayer = (cell: DrawioCell) => {
    const parent = cell.parent === undefined ? undefined : byId.get(cell.parent);
    return parent !== undefined && !parent.vertex && !parent.edge;
  };
  const outermost = (id: string | undefined): Shape | undefined => {
    let cell = id === undefined ? undefined : byId.get(id);
    for (let depth = 0; cell !== undefined && !onLayer(cell) && depth < page.cells.length; depth++) cell = cell.parent === undefined ? undefined : byId.get(cell.parent);
    return isShape(cell) ? cell : undefined;
  };
  const shapes = page.cells.filter((cell): cell is Shape => isShape(cell) && onLayer(cell));
  const links: Link[] = [];
  let free = 0;
  page.cells.forEach((cell, order) => {
    if (!cell.edge) return;
    const from = outermost(cell.source);
    const to = outermost(cell.target);
    if (from === undefined || to === undefined) free += 1;
    else if (from !== to) links.push({ cell: cell as Link["cell"], order, from, to, direct: from.id === cell.source && to.id === cell.target });
  });
  const linked = new Set(links.flatMap(({ from, to }) => [from, to]));
  return { shapes, links, free, linked: shapes.filter((shape) => linked.has(shape)), loose: shapes.filter((shape) => !linked.has(shape)) };
}

/** Boxes of like size lying wholly on one another: a pile, which the check takes for badges. */
function piled(page: DrawioPage): number {
  const { shapes } = graphOf(page);
  let count = 0;
  for (const [at, a] of shapes.entries()) {
    for (const b of shapes.slice(at + 1)) {
      if (area(a.geometry) === 0 || area(b.geometry) === 0) continue;
      if (!contains(a.geometry, b.geometry) && !contains(b.geometry, a.geometry)) continue;
      const [small, large] = [area(a.geometry), area(b.geometry)].sort((x, y) => x - y) as [number, number];
      if (large / small < ZONE_RATIO) count += 1;
    }
  }
  return count;
}

function judge(page: DrawioPage): { defects: number; serious: boolean; errors: boolean } {
  const { issues } = checkPages([page]);
  const piles = piled(page);
  return {
    defects: issues.length + piles,
    serious: piles > 0 || issues.length >= MANY_DEFECTS || issues.some(({ message }) => NEEDS_MOVING.test(message)),
    errors: issues.some(({ severity }) => severity === "error"),
  };
}

/** The connectors repaired where they are, following the check's own advice. */
const repaired = (page: DrawioPage): DrawioPage => readDrawio(followAdvice(writeDrawio(page)).xml)[0]!;

function whyNoFlow(page: DrawioPage): string | undefined {
  const { linked, loose, free } = graphOf(page);
  if (linked.length < 2) return "fewer than two shapes are connected";
  if (free > 0) return "a connector has an end that is on no shape";
  for (const zone of [...linked, ...loose]) {
    const inside = linked.find((shape) => shape !== zone && contains(zone.geometry, shape.geometry) && area(zone.geometry) >= ZONE_RATIO * area(shape.geometry));
    if (inside !== undefined) return "shapes are drawn on a larger shape that is not their container (give them its id as parent)";
  }
  return undefined;
}

/** The way most connectors already go, when there is one. */
function readingDirection(links: Link[]): FlowDirection | undefined {
  let right = 0;
  let down = 0;
  for (const { from: { geometry: a }, to: { geometry: b } } of links) {
    const across = b.x + b.width / 2 - a.x - a.width / 2;
    const along = b.y + b.height / 2 - a.y - a.height / 2;
    if (across > Math.abs(along)) right += 1;
    else if (along > Math.abs(across)) down += 1;
  }
  if (right + down === 0 || Math.max(right, down) < 0.6 * links.length) return undefined;
  return right > down ? "right" : right < down ? "down" : undefined;
}

type Side = "right" | "left" | "bottom" | "top";

/** Every end on the side facing the other shape, one point each, in the order of the other shapes. */
function spreadEnds(links: Link[], direction: FlowDirection): void {
  const sides = new Map<string, Array<{ link: Link; prefix: "exit" | "entry"; side: Side; towards: number }>>();
  for (const link of links) {
    if (!link.direct) continue;
    for (const [prefix, own, other] of [["exit", link.from.geometry, link.to.geometry], ["entry", link.to.geometry, link.from.geometry]] as const) {
      const right = other.x >= own.x + own.width;
      const left = other.x + other.width <= own.x;
      const below = other.y >= own.y + own.height;
      const above = other.y + other.height <= own.y;
      const across: Side | undefined = right ? "right" : left ? "left" : undefined;
      const along: Side | undefined = below ? "bottom" : above ? "top" : undefined;
      const side = (direction === "right" ? (across ?? along) : (along ?? across)) ?? "right";
      const towards = side === "right" || side === "left" ? other.y + other.height / 2 : other.x + other.width / 2;
      const key = `${prefix === "exit" ? link.from.id : link.to.id}:${side}`;
      sides.set(key, [...(sides.get(key) ?? []), { link, prefix, side, towards }]);
    }
  }
  for (const ends of sides.values()) {
    // Two connectors between the same shapes keep one order at both, so they stay parallel
    ends.sort((a, b) => a.towards - b.towards || a.link.order - b.link.order);
    ends.forEach(({ link, prefix, side }, position) => {
      const along = Math.round(((position + 1) / (ends.length + 1)) * 100) / 100;
      const [x, y] = side === "right" ? [1, along] : side === "left" ? [0, along] : side === "bottom" ? [along, 1] : [along, 0];
      link.cell.style = setStyle(setStyle(link.cell.style, `${prefix}X`, String(x)), `${prefix}Y`, String(y));
    });
  }
}

const snap = (value: number) => Math.round(value / GRID) * GRID;

function asFlow(source: DrawioPage, direction: FlowDirection): DrawioPage {
  const page = structuredClone(source);
  const { links, linked, loose } = graphOf(page);
  const frame = { x: Math.min(...linked.map(({ geometry }) => geometry.x)), y: Math.min(...linked.map(({ geometry }) => geometry.y)) };
  const labels = new Map(page.cells.filter((cell) => cell.parent !== undefined && cell.label !== "").map((cell) => [cell.parent!, cell.label]));
  const placed = layeredLayout({
    direction,
    nodes: linked.map(({ id, geometry: { width, height } }) => ({ id, width, height })),
    links: links.map(({ cell, from, to }) => {
      const label = cell.label || labels.get(cell.id) || "";
      return { id: cell.id, from: from.id, to: to.id, ...(label === "" ? {} : { width: Math.min(160, 6.2 * label.length + 8), height: 18 }) };
    }),
  });
  const corner = (shape: Shape) => {
    const centre = placed.nodes.get(shape.id)!;
    return { x: centre.x - shape.geometry.width / 2, y: centre.y - shape.geometry.height / 2 };
  };
  const corners = new Map(linked.map((shape) => [shape, corner(shape)]));
  const left = Math.min(...[...corners.values()].map(({ x }) => x));
  const top = Math.min(...[...corners.values()].map(({ y }) => y));
  for (const [shape, { x, y }] of corners) Object.assign(shape.geometry, { x: snap(frame.x + x - left), y: snap(frame.y + y - top) });

  // What is linked to nothing and stood above the drawing (a title) stays there; the rest goes below it
  let x = frame.x;
  const bottom = Math.max(...linked.map(({ geometry }) => geometry.y + geometry.height)) + 60;
  for (const { geometry } of loose) {
    if (geometry.y + geometry.height <= frame.y) continue;
    Object.assign(geometry, { x: snap(x), y: snap(bottom) });
    x += geometry.width + 40;
  }

  for (const { cell } of links) {
    if (cell.geometry !== undefined) Object.assign(cell.geometry, { points: [], x: 0, y: 0 });
    const style = cell.style.replace(ATTACHMENT, "$1").replace(/(^|;)curved=1/, "$1").replace(/;{2,}/g, ";").replace(/^;/, "");
    cell.style = setStyle(style, "edgeStyle", "orthogonalEdgeStyle");
  }
  spreadEnds(links, direction);
  return page;
}

function patchBetween(page: DrawioPage, origins: ReadonlyMap<number, { x: number; y: number }>, before: DrawioPage, after: DrawioPage): PagePatch {
  const patch = new Map<number, CellPatch>();
  page.cells.forEach((_cell, index) => {
    const [was, is] = [before.cells[index]!, after.cells[index]!];
    const change: CellPatch = {};
    if (was.edge && was.style !== is.style) change.style = is.style;
    if (was.geometry !== undefined && is.geometry !== undefined) {
      if (was.geometry.x !== is.geometry.x) change.x = is.geometry.x;
      if (was.geometry.y !== is.geometry.y) change.y = is.geometry.y;
      const points = JSON.stringify(is.geometry.points);
      if (was.edge && JSON.stringify(was.geometry.points) !== points) {
        const origin = origins.get(index) ?? { x: 0, y: 0 };
        change.points = is.geometry.points.map((point) => ({ x: point.x - origin.x, y: point.y - origin.y }));
      }
    }
    if (Object.keys(change).length > 0) patch.set(index, change);
  });
  return patch;
}

export function arrangePage(page: DrawioPage, options: ArrangeOptions = {}): ArrangedPage {
  const layout = options.layout ?? "auto";
  const { page: original, origins } = normalise(page);
  const start = judge(original);
  const unchanged = (refused?: string): ArrangedPage => ({ name: page.name, stage: "unchanged", before: start.defects, after: start.defects, patch: new Map(), ...(refused === undefined ? {} : { refused }) });
  if (checkPages([page]).issues.some(({ severity }) => severity === "error")) return unchanged("it has errors to fix first");
  if (page.cells.length > MAX_ARRANGED_CELLS) return unchanged(`it has more than ${MAX_ARRANGED_CELLS} cells`);
  if (layout !== "flow" && start.defects === 0) return unchanged();

  let best: { page: DrawioPage; stage: ArrangeStage; direction?: FlowDirection; defects: number; serious: boolean } = { page: original, stage: "unchanged", ...start };
  if (layout !== "flow") {
    const candidate = repaired(original);
    const result = judge(candidate);
    if (result.defects < best.defects) best = { page: candidate, stage: "connectors", ...result };
  }

  let refused: string | undefined;
  if (layout === "flow" || (layout === "auto" && best.serious)) {
    refused = whyNoFlow(original);
    if (refused === undefined) {
      const wanted = options.direction === undefined || options.direction === "auto" ? readingDirection(graphOf(original).links) : options.direction;
      const candidates = (wanted === undefined ? (["right", "down"] as const) : [wanted]).map((direction) => {
        const flow = repaired(asFlow(original, direction));
        return { page: flow, stage: "flow" as const, direction, ...judge(flow) };
      }).sort((a, b) => a.defects - b.defects);
      const flow = candidates[0]!;
      // Asked for, a flow is kept when it is no worse; chosen here, only when it is better
      if (flow.defects < best.defects || (layout === "flow" && flow.defects === best.defects)) best = flow;
      else if (layout === "flow") refused = "a flow layout would have more defects than the page has now";
    }
  }
  if (best.stage === "unchanged") return unchanged(refused);
  return {
    name: page.name,
    stage: best.stage,
    ...(best.direction === undefined ? {} : { direction: best.direction }),
    before: start.defects,
    after: best.defects,
    ...(refused === undefined ? {} : { refused }),
    patch: patchBetween(page, origins, original, best.page),
  };
}
