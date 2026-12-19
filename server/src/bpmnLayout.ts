import type { BpmndiBPMNPlane } from "bpmn-moddle/types";

/** How far an arrow may end from its shape before it reads as detached: room for rounding, not for a gap. */
const DOCKING_TOLERANCE = 5;
/** Neighbours reported per shape: a pile of thousands would otherwise give millions of pairs. */
const MAX_NEIGHBOURS = 3;

/** Shapes drawn around others on purpose. */
const CONTAINERS = new Set(["bpmn:Participant", "bpmn:Lane", "bpmn:Group"]);
export const SUB_PROCESSES = new Set(["bpmn:SubProcess", "bpmn:Transaction", "bpmn:AdHocSubProcess"]);
const CONNECTIONS = new Set(["bpmn:SequenceFlow", "bpmn:MessageFlow"]);

export interface Point { x: number; y: number }
export interface Box extends Point { width: number; height: number }

export interface ModelElement {
  $type?: string;
  $parent?: ModelElement;
  id?: string;
  attachedToRef?: ModelElement;
  sourceRef?: ModelElement;
  targetRef?: ModelElement;
}

interface PlaneElement {
  $type?: string;
  bpmnElement?: ModelElement;
  isExpanded?: boolean;
  bounds?: Partial<Box>;
  waypoint?: Array<Partial<Point>>;
}

interface Shape { element: ModelElement; box: Box; isExpanded?: boolean }

export type AddIssue = (elementId: string | undefined, message: string) => void;

function usableBox(bounds: Partial<Box> | undefined): bounds is Box {
  return bounds !== undefined
    && [bounds.x, bounds.y, bounds.width, bounds.height].every((value) => Number.isFinite(value))
    && bounds.width! > 0 && bounds.height! > 0;
}

function usablePoints(points: Array<Partial<Point>> | undefined): points is Point[] {
  return points !== undefined && points.length >= 2 && points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
}

function isInside(element: ModelElement, ancestor: ModelElement): boolean {
  for (let parent = element.$parent; parent; parent = parent.$parent) if (parent === ancestor) return true;
  return false;
}

/** Nested or attached shapes share space by design: a sub-process and its content, a boundary event and its host. */
function belongTogether(a: ModelElement, b: ModelElement): boolean {
  return a === b || a.attachedToRef === b || b.attachedToRef === a || isInside(a, b) || isInside(b, a);
}

function rootOf(element: ModelElement): ModelElement {
  let root = element;
  while (root.$parent && root.$type !== "bpmn:Process") root = root.$parent;
  return root;
}

/** An expanded call activity shows, inside it, the process it calls, which is not its child in the file. */
function showsCalled(outer: Shape, inner: Shape): boolean {
  return outer.isExpanded === true && outer.element.$type === "bpmn:CallActivity" && rootOf(inner.element) !== rootOf(outer.element)
    && inner.box.x >= outer.box.x && inner.box.x + inner.box.width <= outer.box.x + outer.box.width
    && inner.box.y >= outer.box.y && inner.box.y + inner.box.height <= outer.box.y + outer.box.height;
}

/** How far outside its drawn outline a point is: a diamond and a circle leave the corners of their box empty. */
function distance(point: Point, { element, box }: Shape): number {
  const type = element.$type ?? "";
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  const fromCentre = { x: Math.abs(point.x - box.x - halfWidth), y: Math.abs(point.y - box.y - halfHeight) };
  if (type.endsWith("Gateway")) {
    const beyond = fromCentre.x / halfWidth + fromCentre.y / halfHeight - 1;
    return Math.max(0, beyond * halfWidth * halfHeight / Math.hypot(halfWidth, halfHeight));
  }
  if (type.endsWith("Event")) return Math.max(0, Math.hypot(fromCentre.x, fromCentre.y) - Math.min(halfWidth, halfHeight));
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

/** Length of the part of a segment that lies in a box, its border included. */
export function lengthInside(from: Point, to: Point, box: Box): number {
  let enter = 0;
  let leave = 1;
  for (const [start, delta, low, high] of [
    [from.x, to.x - from.x, box.x, box.x + box.width],
    [from.y, to.y - from.y, box.y, box.y + box.height],
  ]) {
    if (delta === 0) {
      if (start < low || start > high) return 0;
      continue;
    }
    const [first, last] = [(low - start) / delta, (high - start) / delta].sort((a, b) => a - b);
    enter = Math.max(enter, first);
    leave = Math.min(leave, last);
  }
  return Math.max(0, leave - enter) * Math.hypot(to.x - from.x, to.y - from.y);
}

/** The largest box the drawn shape fills: crossing the empty corner of a diamond or a circle is not crossing it. */
export function filledBox({ element, box }: Shape): Box {
  const type = element.$type ?? "";
  const share = type.endsWith("Gateway") ? 0.5 : type.endsWith("Event") ? Math.SQRT1_2 : 1;
  const width = box.width * share;
  const height = box.height * share;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

/** Some editors dock at the centre: such an arrow has to cross its shape, and is drawn under it. */
function docksInside({ x, y }: Point, box: Box): boolean {
  return Math.min(x - box.x, box.x + box.width - x, y - box.y, box.y + box.height - y) > DOCKING_TOLERANCE;
}

/** Where an arrow may meet a shape of any outline. */
function dockingPoints({ x, y, width, height }: Box): string {
  const middle = { x: x + width / 2, y: y + height / 2 };
  return `left (${x}, ${middle.y}), right (${x + width}, ${middle.y}), top (${middle.x}, ${y}) or bottom (${middle.x}, ${y + height})`;
}

const span = ({ x, y, width, height }: Box) => `x ${x} to ${x + width}, y ${y} to ${y + height}`;

function checkOverlaps(shapes: Shape[], add: AddIssue): void {
  // Left to right, so each shape is only compared with those that start before it ends.
  const sorted = shapes.filter(({ element }) => !CONTAINERS.has(element.$type ?? "")).sort((a, b) => a.box.x - b.box.x);
  for (const [index, a] of sorted.entries()) {
    const right = a.box.x + a.box.width;
    let reported = 0;
    for (let next = index + 1; reported < MAX_NEIGHBOURS && next < sorted.length && sorted[next].box.x <= right; next++) {
      const b = sorted[next];
      const across = right - b.box.x;
      const down = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
      if (down < 0 || belongTogether(a.element, b.element) || showsCalled(a, b) || showsCalled(b, a)) continue;
      reported++;
      const verb = across > 0 && down > 0 ? "overlaps" : "touches";
      add(a.element.id, `${verb} <${b.element.id}>: it covers ${span(a.box)}, the other ${span(b.box)}; leave at least 40 units between them`);
    }
  }
}

function checkConnection(flow: ModelElement, points: Point[], drawn: Map<ModelElement, Shape>, add: AddIssue): void {
  if (points.every((point) => point.x === points[0].x && point.y === points[0].y)) {
    add(flow.id, `its edge has no length: every waypoint is (${points[0].x}, ${points[0].y})`);
    return;
  }
  const ends = [
    { verb: "starts", role: "source", element: flow.sourceRef, point: points[0] },
    { verb: "ends", role: "target", element: flow.targetRef, point: points[points.length - 1] },
  ];
  for (const { verb, role, element, point } of ends) {
    const shape = element && drawn.get(element);
    if (!shape) continue;
    const { box } = shape;
    const gap = distance(point, shape);
    if (gap > DOCKING_TOLERANCE) {
      add(flow.id, `its edge ${verb} at (${point.x}, ${point.y}), ${Math.round(gap)} units away from its ${role} <${element.id}>; put that waypoint at its ${dockingPoints(box)}`);
      continue;
    }
    if (docksInside(point, box)) continue;
    const across = points.slice(1).reduce((sum, to, index) => sum + lengthInside(points[index], to, filledBox(shape)), 0);
    if (across > 2 * DOCKING_TOLERANCE) {
      add(flow.id, `its edge runs across or along its ${role} <${element.id}> instead of meeting it at one point; use the side facing the other shape: ${dockingPoints(box)}`);
    }
  }
}

/** What a reader would see as broken in one plane: shapes on one another, arrows attached to nothing. */
export function checkBpmnLayout(plane: BpmndiBPMNPlane, add: AddIssue): void {
  const elements = (plane.planeElement ?? []) as unknown as PlaneElement[];
  const collapsed = new Set(elements
    .filter(({ bpmnElement, isExpanded }) => SUB_PROCESSES.has(bpmnElement?.$type ?? "") && isExpanded !== true)
    .map(({ bpmnElement }) => bpmnElement!));
  // The content of a collapsed sub-process keeps its coordinates but is not drawn.
  const hidden = (element: ModelElement): boolean => {
    if (collapsed.size === 0) return false;
    for (let parent = element.$parent; parent; parent = parent.$parent) if (collapsed.has(parent)) return true;
    return false;
  };

  const shapes: Shape[] = [];
  for (const { $type, bpmnElement, bounds, isExpanded } of elements) {
    if ($type === "bpmndi:BPMNShape" && bpmnElement && usableBox(bounds) && !hidden(bpmnElement)) shapes.push({ element: bpmnElement, box: bounds, isExpanded });
  }
  checkOverlaps(shapes, add);

  const drawn = new Map(shapes.map((shape) => [shape.element, shape]));
  for (const { $type, bpmnElement, waypoint } of elements) {
    if ($type !== "bpmndi:BPMNEdge" || !bpmnElement || !CONNECTIONS.has(bpmnElement.$type ?? "")) continue;
    if (usablePoints(waypoint) && !hidden(bpmnElement)) checkConnection(bpmnElement, waypoint, drawn, add);
  }
}

/** Every opening tag of well-formed XML, without its angle brackets: comments, CDATA and instructions are stepped over. */
function* openingTags(xml: string): Generator<string> {
  const skipped = [["<!--", "-->"], ["<![CDATA[", "]]>"], ["<?", "?>"], ["</", ">"]];
  for (let start = xml.indexOf("<"); start !== -1; ) {
    const [, close] = skipped.find(([open]) => xml.startsWith(open, start)) ?? [];
    let end = start + 1;
    if (close !== undefined) {
      end = xml.indexOf(close, start);
      if (end === -1) return;
    } else {
      // A quoted value may hold a ">".
      for (let quote = ""; end < xml.length && (quote !== "" || xml[end] !== ">"); end++) {
        if (quote !== "") quote = xml[end] === quote ? "" : quote;
        else if (xml[end] === '"' || xml[end] === "'") quote = xml[end];
      }
      yield xml.slice(start + 1, end);
    }
    start = xml.indexOf("<", end);
  }
}

/** Prefixes an XML namespace parser would refuse. `bpmn-moddle` accepts `xsi` undeclared; other tools do not. */
export function undeclaredPrefixes(xml: string): string[] {
  const declared = new Set(["xml", "xmlns"]);
  const used = new Set<string>();
  for (const tag of openingTags(xml)) {
    for (const name of tag.replace(/"[^"]*"|'[^']*'/g, " ").split(/[\s=/]+/)) {
      const colon = name.indexOf(":");
      if (colon <= 0) continue;
      const prefix = name.slice(0, colon);
      if (prefix === "xmlns") declared.add(name.slice(colon + 1));
      else used.add(prefix);
    }
  }
  return [...used].filter((prefix) => !declared.has(prefix));
}
