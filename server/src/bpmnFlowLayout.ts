/**
 * Where the shapes of a BPMN process go and how its flows run between them. Boxes and points
 * only: `bpmnArrange.ts` reads them from a file and writes them back.
 *
 * BPMN viewers draw the waypoints they are given, so unlike draw.io every turn is chosen here.
 */
import { layeredLayout, type FlowDirection } from "@pi-outpost/shared/layered-layout";
import type { Box, Point } from "./bpmnLayout.ts";

/** How far a flow goes straight out of a shape before it may turn. */
export const STUB = 10;
/** Under an event or a gateway, for its name. */
const NAME_ROOM = 25;
const NAME_WIDTH = 90;
const LAYER_GAP = 60;
/** Between two flows that run back side by side. */
const LANE_GAP = 15;

export const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Whole coordinates, without the points that lie on their neighbours or straight between them. */
export function tidy(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const { x, y } of points) {
    const point = { x: Math.round(x), y: Math.round(y) };
    const [before, last] = [out[out.length - 2], out[out.length - 1]];
    if (last && last.x === point.x && last.y === point.y) continue;
    if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) out.pop();
    out.push(point);
  }
  return out;
}

/** From the side of one box facing the other to the side of that one facing back; nothing when they are too close to tell. */
export function directRoute(a: Box, b: Box): Point[] | undefined {
  const [from, to] = [centre(a), centre(b)];
  const across = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  const along = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
  if (Math.max(across, along) < STUB) return undefined;
  if (across >= along) {
    const [start, end] = b.x > a.x ? [a.x + a.width, b.x] : [a.x, b.x + b.width];
    const middle = (start + end) / 2;
    return tidy([{ x: start, y: from.y }, { x: middle, y: from.y }, { x: middle, y: to.y }, { x: end, y: to.y }]);
  }
  const [start, end] = b.y > a.y ? [a.y + a.height, b.y] : [a.y, b.y + b.height];
  const middle = (start + end) / 2;
  return tidy([{ x: from.x, y: start }, { x: from.x, y: middle }, { x: to.x, y: middle }, { x: to.x, y: end }]);
}

const textWidth = (text: string) => Math.min(NAME_WIDTH, Math.round(6.2 * text.length + 8));

/** Beside the first stretch that belongs to this flow alone: after its first turn, where branches have parted. */
export function nameBox(name: string, points: Point[], direction: FlowDirection): Box {
  const along = (a: Point, b: Point) => (direction === "right" ? a.y === b.y : a.x === b.x);
  const stretches = points.slice(1).map((end, at) => ({ start: points[at]!, end })).filter(({ start, end }) => along(start, end));
  const { start, end } = (points.length > 2 ? stretches[1] : undefined) ?? stretches[0] ?? { start: points[0]!, end: points[1]! };
  const width = textWidth(name);
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return direction === "right"
    ? { x: Math.round(middle.x - width / 2), y: Math.round(middle.y - 18), width, height: 14 }
    : { x: Math.round(middle.x + 6), y: Math.round(middle.y - 7), width, height: 14 };
}

export interface FlowNode {
  id: string;
  width: number;
  height: number;
  /** Its name is written under it, not in it. */
  named: boolean;
}
export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  name: string;
  /** It does not leave the shape itself but an event on its edge, so it shares no line with the shape's own flows. */
  apart: boolean;
}

/**
 * The shapes in layers, and each edge routed between them. Worked out as if reading to the
 * right; reading down is the same with the axes exchanged.
 *
 * An edge turns only in the gap between two layers and crosses a layer only where dagre kept
 * room for it, so it meets no shape but its own two. One going back (a loop) leaves by the top
 * and returns above everything: names are written under shapes, so the top is free.
 */
export function flowLayout(nodes: FlowNode[], edges: FlowEdge[], direction: FlowDirection): { corners: Map<string, Box>; routes: Map<string, Point[]> } {
  const down = direction === "down";
  const turn = ({ x, y }: Point): Point => (down ? { x: y, y: x } : { x, y });
  const roomFor = ({ width, height, named }: FlowNode) => (named ? { width: Math.max(width, NAME_WIDTH), height: height + 2 * NAME_ROOM } : { width, height });
  const placed = layeredLayout({
    direction,
    layerGap: LAYER_GAP,
    nodes: nodes.map((node) => ({ id: node.id, ...roomFor(node) })),
    links: edges.filter(({ from, to }) => from !== to).map(({ id, from, to, name }) => ({ id, from, to, ...(name === "" ? {} : { width: textWidth(name) + 20, height: 20 }) })),
  });

  // Along the reading direction: x. Across it: y.
  const at = new Map(nodes.map((node) => {
    const middle = turn(placed.nodes.get(node.id)!);
    const room = roomFor(node);
    const depth = down ? room.height : room.width;
    const [length, breadth] = down ? [node.height, node.width] : [node.width, node.height];
    return [node.id, { middle, length, breadth, start: middle.x - depth / 2, end: middle.x + depth / 2, top: middle.y - breadth / 2 }];
  }));
  const layers = [...new Set([...at.values()].map(({ middle }) => Math.round(middle.x)))].sort((a, b) => a - b).map((x) => {
    const members = [...at.values()].filter(({ middle }) => Math.round(middle.x) === x);
    return { x, start: Math.min(...members.map((member) => member.start)), end: Math.max(...members.map((member) => member.end)) };
  });
  const layerOf = (id: string) => layers.findIndex(({ x }) => x === Math.round(at.get(id)!.middle.x));
  const goesOn = (edge: FlowEdge) => layerOf(edge.from) < layerOf(edge.to);

  // The lines to turn on in the gap after each layer: one per shape the edges leave, apart from each other
  const lines = layers.map(() => new Map<string, number>());
  const claim = (layer: number, key: string) => {
    if (!lines[layer]!.has(key)) lines[layer]!.set(key, lines[layer]!.size + 1);
  };
  const lineKey = (edge: FlowEdge) => (edge.apart ? edge.id : edge.from);
  for (const edge of edges) {
    if (goesOn(edge)) for (let layer = layerOf(edge.from); layer < layerOf(edge.to); layer++) claim(layer, lineKey(edge));
    else if (edge.from !== edge.to) {
      claim(layerOf(edge.from), `${edge.id}:out`);
      claim(layerOf(edge.to), `${edge.id}:in`);
    }
  }
  const line = (layer: number, key: string) => {
    const end = layers[layer]!.end;
    const gap = (layers[layer + 1]?.start ?? end + LAYER_GAP) - end;
    const order = lines[layer]!.get(key)!;
    return end + Math.min(15 * order, (gap * order) / (lines[layer]!.size + 1));
  };

  const ceiling = Math.min(...[...at.values()].map(({ top }) => top), ...[...placed.links.values()].flat().map((point) => turn(point).y));
  let back = 0;
  const routes = new Map<string, Point[]>();
  for (const edge of edges) {
    const [from, to] = [at.get(edge.from)!, at.get(edge.to)!];
    const points: Point[] = [];
    if (goesOn(edge)) {
      const reserved = placed.links.get(edge.id)!.map(turn);
      const last = layerOf(edge.to);
      let y = from.middle.y;
      points.push({ x: from.middle.x + from.length / 2, y });
      for (let layer = layerOf(edge.from); layer < last; layer++) {
        const ahead = layers[layer + 1]!.x;
        const next = layer + 1 === last ? to.middle.y : reserved.reduce((best, point) => (Math.abs(point.x - ahead) < Math.abs(best.x - ahead) ? point : best)).y;
        const x = line(layer, lineKey(edge));
        points.push({ x, y }, { x, y: next });
        y = next;
      }
      points.push({ x: to.middle.x - to.length / 2, y: to.middle.y });
    } else if (edge.from === edge.to) {
      // Round its corner, from one side's middle to the next: those are on the outline of any shape
      const [side, above] = [from.middle.x + from.length / 2, from.top - STUB];
      points.push({ x: from.middle.x, y: from.top }, { x: from.middle.x, y: above }, { x: side + STUB, y: above }, { x: side + STUB, y: from.middle.y }, { x: side, y: from.middle.y });
    } else {
      const lane = ceiling - 3 * STUB - LANE_GAP * back++;
      const [out, into] = [line(layerOf(edge.from), `${edge.id}:out`), line(layerOf(edge.to), `${edge.id}:in`)];
      points.push(
        { x: from.middle.x, y: from.top }, { x: from.middle.x, y: from.top - STUB }, { x: out, y: from.top - STUB }, { x: out, y: lane },
        { x: into, y: lane }, { x: into, y: to.top - STUB }, { x: to.middle.x, y: to.top - STUB }, { x: to.middle.x, y: to.top },
      );
    }
    routes.set(edge.id, points.map(turn));
  }
  const corners = new Map(nodes.map(({ id, width, height }) => {
    const middle = placed.nodes.get(id)!;
    return [id, { x: middle.x - width / 2, y: middle.y - height / 2, width, height }];
  }));
  return { corners, routes };
}
