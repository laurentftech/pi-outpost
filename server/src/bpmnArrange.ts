/**
 * Arranges a BPMN diagram (diagram-arrange): repairs its flows where the shapes are, or places
 * the process again as a flow, routed by `bpmnFlowLayout.ts`, drawing what has no shape yet.
 * Only the `BPMNDiagram` element is written again; the rest of the file keeps its exact text.
 */
import { BpmnModdle } from "bpmn-moddle";
import type { BpmndiBPMNPlane } from "bpmn-moddle/types";
import type { FlowDirection } from "@pi-outpost/shared/layered-layout";
import { scanXml } from "@pi-outpost/shared/xml";
import type { ArrangedPage, ArrangeOptions } from "@pi-outpost/shared/drawio/arrange";
import { BpmnReadError, checkBpmn } from "./bpmn.ts";
import { checkBpmnLayout, filledBox, lengthInside, SUB_PROCESSES, type Box, type ModelElement, type Point } from "./bpmnLayout.ts";
import { centre, directRoute, flowLayout, nameBox, STUB, tidy } from "./bpmnFlowLayout.ts";

/** Past this a process is no diagram a reader follows. */
export const MAX_ARRANGED_NODES = 200;
const ORIGIN = { x: 100, y: 100 };

type Moddle = InstanceType<typeof BpmnModdle>;

/** A parsed element, as loosely as this file needs it. */
interface Element extends ModelElement {
  name?: string;
  sourceRef?: any;
  targetRef?: any;
  flowElements?: Element[];
  artifacts?: Element[];
  laneSets?: unknown[];
  dataInputAssociations?: Element[];
  dataOutputAssociations?: Element[];
}
interface DiElement {
  $type: string;
  bpmnElement?: Element;
  bounds?: Box;
  waypoint?: Point[];
  label?: { bounds?: Box };
}

const typeOf = (element: Element | undefined) => (element?.$type ?? "").replace(/^bpmn:/, "");
const nameOf = (element: Element) => (element.name ?? "").trim();
const NOT_DRAWN = new Set(["SequenceFlow", "DataObject"]);
const CONNECTS = new Set(["SequenceFlow", "Association", "MessageFlow", "DataInputAssociation", "DataOutputAssociation"]);

function defaultSize(element: Element): { width: number; height: number } {
  const type = typeOf(element);
  if (type.endsWith("Event")) return { width: 36, height: 36 };
  if (type.endsWith("Gateway")) return { width: 50, height: 50 };
  if (type === "DataObjectReference") return { width: 36, height: 50 };
  if (type === "DataStoreReference") return { width: 50, height: 50 };
  return { width: 120, height: 80 };
}

/** What an edge joins; a data association hangs from the task that holds it. */
function endsOf(element: Element): { from?: Element; to?: Element } {
  const first = (value: any) => (Array.isArray(value) ? value[0] : value) as Element | undefined;
  switch (typeOf(element)) {
    case "DataInputAssociation": return { from: first(element.sourceRef), to: element.$parent as Element };
    case "DataOutputAssociation": return { from: element.$parent as Element, to: first(element.targetRef) };
    default: return { from: first(element.sourceRef), to: first(element.targetRef) };
  }
}

const usable = (box: Box | undefined): box is Box => box !== undefined && [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0;

/** The `BPMNDiagram` elements of the file's own text, the prefixes its root declares, and where that root closes. */
function readSpans(xml: string) {
  const diagrams: Array<{ start: number; end: number }> = [];
  const declared = new Map<string, string>();
  let depth = 0;
  let open: number | undefined;
  let rootClose: number | undefined;
  scanXml(xml, (event, span) => {
    if (event.kind === "text" || span === undefined) return;
    const local = event.name.slice(event.name.indexOf(":") + 1);
    if (event.kind === "open") {
      if (depth === 0) for (const [name, value] of event.attributes) if (name.startsWith("xmlns:")) declared.set(name, value);
      if (depth === 1 && local === "BPMNDiagram") {
        if (event.selfClosing) diagrams.push({ ...span });
        else open = span.start;
      }
      if (!event.selfClosing) depth += 1;
      return;
    }
    depth -= 1;
    if (depth === 1 && local === "BPMNDiagram" && open !== undefined) {
      diagrams.push({ start: open, end: span.end });
      open = undefined;
    } else if (depth === 0) rootClose = span.start;
  });
  return { diagrams, declared, rootClose };
}

/** The file with this diagram in place of its own, or before its end when it has none. */
async function withDiagram(xml: string, moddle: Moddle, diagram: any): Promise<string> {
  const { diagrams, declared, rootClose } = readSpans(xml);
  // A vendor's prefix is declared on the part too while it is written, or what uses it is
  // dropped. Whatever the file's root already declares is then taken out again.
  for (const [name, uri] of declared) if (!/:(?:bpmn|bpmndi|dc|di|bioc|color)$/.test(name)) diagram.$attrs[name] = uri;
  const written = (await moddle.toXML(diagram, { format: true, preamble: false })).xml.trim();
  const headEnd = written.indexOf(">");
  let head = written.slice(0, headEnd);
  for (const [name, uri] of declared) head = head.replace(` ${name}="${uri}"`, "");
  const newline = xml.includes("\r\n") ? "\r\n" : "\n";
  const text = `${head}${written.slice(headEnd)}`.split("\n").join(`${newline}  `);
  const own = diagrams[0];
  if (own !== undefined) return `${xml.slice(0, own.start)}${text}${xml.slice(own.end)}`;
  if (rootClose === undefined) throw new BpmnReadError("its root element is never closed");
  const before = xml.slice(0, rootClose);
  return `${before}${/\n[ \t]*$/.test(before) ? "" : newline}  ${text}${newline}${xml.slice(rootClose)}`;
}

/** How many times an edge runs through a shape it does not join: the check does not look at that. */
function crossings(plane: BpmndiBPMNPlane): number {
  const elements = (plane.planeElement ?? []) as unknown as DiElement[];
  const shapes = elements.filter((di) => di.$type === "bpmndi:BPMNShape" && di.bpmnElement && usable(di.bounds) && !/^(?:Participant|Lane|Group)$/.test(typeOf(di.bpmnElement)));
  const within = (element: Element | undefined, holder: Element) => {
    for (let at: ModelElement | undefined = element; at; at = at.$parent) if (at === holder) return true;
    return false;
  };
  let count = 0;
  for (const { bpmnElement: edge, waypoint: points, $type } of elements) {
    if ($type !== "bpmndi:BPMNEdge" || !edge || !points) continue;
    const { from, to } = endsOf(edge);
    for (const { bpmnElement, bounds } of shapes) {
      const shape = bpmnElement!;
      const joined = within(from, shape) || within(to, shape) || from?.attachedToRef === shape || to?.attachedToRef === shape || shape.attachedToRef === from || shape.attachedToRef === to;
      if (joined) continue;
      const box = filledBox({ element: shape, box: bounds! });
      if (points.slice(1).some((point, at) => lengthInside(points[at]!, point, box) > STUB)) count += 1;
    }
  }
  return count;
}

async function judge(xml: string): Promise<number> {
  const { issues } = await checkBpmn(xml);
  const { rootElement } = await new BpmnModdle().fromXML(xml);
  const planes = ((rootElement.diagrams ?? []) as any[]).map(({ plane }) => plane as BpmndiBPMNPlane | undefined);
  return issues.length + planes.reduce((sum, plane) => sum + (plane ? crossings(plane) : 0), 0);
}

export interface ArrangedBpmn extends Omit<ArrangedPage, "patch" | "name"> {
  xml: string;
}

/** Throws `BpmnReadError` for a file that is not BPMN. */
export async function arrangeBpmn(xml: string, options: ArrangeOptions = {}): Promise<ArrangedBpmn> {
  const layout = options.layout ?? "auto";
  const before = await judge(xml);
  const load = async () => {
    const moddle = new BpmnModdle();
    const { rootElement, warnings } = await moddle.fromXML(xml);
    return { moddle, root: rootElement as any, warnings };
  };
  const { root, warnings } = await load();
  let best: ArrangedBpmn = { xml, stage: "unchanged", before, after: before };
  if (warnings.some(({ property }) => !property?.endsWith("bpmnElement"))) return { ...best, refused: "it has errors in the process itself to fix first" };
  if ((root.diagrams ?? []).length > 1) return { ...best, refused: "it holds more than one BPMNDiagram" };
  if (layout !== "flow" && before === 0) return best;

  if (layout !== "flow" && (root.diagrams ?? []).length === 1) {
    const { moddle, root: copy } = await load();
    if (repair(moddle, copy.diagrams[0])) {
      const candidate = await withDiagram(xml, moddle, copy.diagrams[0]);
      const after = await judge(candidate);
      if (after < best.after) best = { xml: candidate, stage: "connectors", before, after };
    }
  }
  if (layout === "keep" || (layout === "auto" && best.after === 0)) return best;

  const refused = whyNoFlow(root);
  if (refused !== undefined) return { ...best, refused };
  // BPMN reads to the right unless the diagram, or the call, says otherwise
  const direction = options.direction === "right" || options.direction === "down" ? options.direction : (readingDirection(root) ?? "right");
  const { moddle, root: copy } = await load();
  const candidate = await withDiagram(xml, moddle, drawFlow(moddle, copy, direction));
  const after = await judge(candidate);
  if (after < best.after || (layout === "flow" && after === best.after)) return { xml: candidate, stage: "flow", direction, before, after };
  return layout === "flow" ? { ...best, refused: "a flow layout would have more defects than the diagram has now" } : best;
}

/** Routes again the edges a reader would see as broken, and draws the missing ones; the shapes stay. Says whether it changed any. */
function repair(moddle: Moddle, diagram: any): boolean {
  const plane = diagram.plane as BpmndiBPMNPlane | undefined;
  if (!plane) return false;
  const elements = ((plane as any).planeElement ??= []) as DiElement[];
  const boxes = new Map(elements.filter((di) => di.$type === "bpmndi:BPMNShape" && di.bpmnElement && usable(di.bounds)).map((di) => [di.bpmnElement!, di.bounds!]));
  const broken = new Set<string | undefined>();
  checkBpmnLayout(plane, (id) => broken.add(id));
  const drawn = new Set(elements.map(({ bpmnElement }) => bpmnElement));
  const process = (plane as any).bpmnElement as Element | undefined;
  const missing = (process?.flowElements ?? []).filter((element) => typeOf(element) === "SequenceFlow" && !drawn.has(element));
  const route = (element: Element): Point[] | undefined => {
    const { from, to } = endsOf(element);
    const [a, b] = [from && boxes.get(from), to && boxes.get(to)];
    return a && b ? directRoute(a, b) : undefined;
  };
  let changed = false;
  for (const di of elements) {
    const element = di.bpmnElement;
    if (di.$type !== "bpmndi:BPMNEdge" || !element || !CONNECTS.has(typeOf(element))) continue;
    if (!broken.has(element.id) && (di.waypoint?.length ?? 0) >= 2) continue;
    const points = route(element);
    if (points === undefined) continue;
    setRoute(moddle, di, element, points, "right");
    changed = true;
  }
  for (const element of missing) {
    const points = route(element);
    if (points === undefined) continue;
    addEdge(moddle, plane, element, points, "right");
    changed = true;
  }
  return changed;
}

function setRoute(moddle: Moddle, di: any, element: Element, points: Point[], direction: FlowDirection): void {
  di.waypoint = points.map((point) => moddle.create("dc:Point", { ...point }));
  if (nameOf(element) === "") return;
  di.label ??= moddle.create("bpmndi:BPMNLabel");
  di.label.$parent = di;
  di.label.bounds = moddle.create("dc:Bounds", { ...nameBox(nameOf(element), points, direction) });
}

/** An id nothing in the file has. `taken` is filled once and kept up to date. */
const takenIds = new WeakMap<object, Set<string>>();
function freshId(inside: any, wanted: string): string {
  let top = inside;
  while (top.$parent) top = top.$parent;
  let taken = takenIds.get(top);
  if (taken === undefined) {
    const ids = new Set<string>();
    const seen = new Set<object>();
    const pending: unknown[] = [top];
    while (pending.length > 0) {
      const value = pending.pop();
      if (value === null || typeof value !== "object" || seen.has(value)) continue;
      seen.add(value);
      if (typeof (value as { id?: unknown }).id === "string") ids.add((value as { id: string }).id);
      pending.push(...Object.values(value));
    }
    taken = ids;
    takenIds.set(top, taken);
  }
  let id = wanted;
  for (let n = 2; taken.has(id); n++) id = `${wanted}_${n}`;
  taken.add(id);
  return id;
}

function add(moddle: Moddle, plane: any, type: string, element: Element, properties: Record<string, unknown>): any {
  const di = moddle.create(type, { id: freshId(plane, `${element.id}_di`), bpmnElement: element, ...properties });
  di.$parent = plane;
  (plane.planeElement ??= []).push(di);
  return di;
}

function addEdge(moddle: Moddle, plane: any, element: Element, points: Point[], direction: FlowDirection): void {
  setRoute(moddle, add(moddle, plane, "bpmndi:BPMNEdge", element, {}), element, points, direction);
}

/** The one process a diagram can be drawn for. */
function onlyProcess(root: any): Element | undefined {
  const shown = root.diagrams?.[0]?.plane?.bpmnElement as Element | undefined;
  if (shown !== undefined) return typeOf(shown) === "Process" ? shown : undefined;
  const processes = ((root.rootElements ?? []) as Element[]).filter((element) => typeOf(element) === "Process");
  return processes.length === 1 ? processes[0] : undefined;
}

function whyNoFlow(root: any): string | undefined {
  if (((root.rootElements ?? []) as Element[]).some((element) => typeOf(element) === "Collaboration")) return "it has pools, which are not laid out";
  const process = onlyProcess(root);
  if (process === undefined) return "it does not show exactly one process";
  if ((process.laneSets ?? []).length > 0) return "it has lanes, which are not laid out";
  if ((process.artifacts ?? []).some((element) => typeOf(element) === "Group")) return "it has groups, which are not laid out";
  const count = (process.flowElements ?? []).filter((element) => !NOT_DRAWN.has(typeOf(element))).length;
  if (count === 0) return "its process has nothing to draw";
  if (count > MAX_ARRANGED_NODES) return `it has more than ${MAX_ARRANGED_NODES} shapes`;
  return undefined;
}

function readingDirection(root: any): FlowDirection | undefined {
  const elements = (root.diagrams?.[0]?.plane?.planeElement ?? []) as DiElement[];
  const boxes = new Map(elements.filter((di) => di.bpmnElement && usable(di.bounds)).map((di) => [di.bpmnElement!, di.bounds!]));
  let [right, down, all] = [0, 0, 0];
  for (const element of onlyProcess(root)?.flowElements ?? []) {
    if (typeOf(element) !== "SequenceFlow") continue;
    const { from, to } = endsOf(element);
    const [a, b] = [from && boxes.get(from), to && boxes.get(to)];
    if (!a || !b) continue;
    all += 1;
    const [start, end] = [centre(a), centre(b)];
    if (end.x - start.x > Math.abs(end.y - start.y)) right += 1;
    else if (end.y - start.y > Math.abs(end.x - start.x)) down += 1;
  }
  if (all === 0 || Math.max(right, down) < 0.6 * all) return undefined;
  return down > right ? "down" : "right";
}

const shiftBy = (box: Point, by: Point) => {
  box.x += by.x;
  box.y += by.y;
};

/** What a sub-process shows inside it goes with it. */
function moveContent(elements: DiElement[], holder: Element, by: Point): void {
  for (const di of elements) {
    let at: ModelElement | undefined = di.bpmnElement?.$parent;
    while (at && at !== holder) at = at.$parent;
    if (at === undefined) continue;
    if (di.bounds) shiftBy(di.bounds, by);
    if (di.label?.bounds) shiftBy(di.label.bounds, by);
    for (const point of di.waypoint ?? []) shiftBy(point, by);
  }
}

/** The process placed and routed again, in the diagram it has or in a new one. Returns the diagram. */
function drawFlow(moddle: Moddle, root: any, direction: FlowDirection): any {
  const process = onlyProcess(root)!;
  let diagram = root.diagrams?.[0];
  if (diagram === undefined) {
    diagram = moddle.create("bpmndi:BPMNDiagram", { id: freshId(root, "Diagram_1") });
    diagram.$parent = root;
  }
  if (!diagram.plane) {
    diagram.plane = moddle.create("bpmndi:BPMNPlane", { id: freshId(root, "Plane_1"), bpmnElement: process });
    diagram.plane.$parent = diagram;
  }
  const plane = diagram.plane;
  plane.bpmnElement ??= process;
  // A shape or an edge of nothing in this file draws nothing
  plane.planeElement = ((plane.planeElement ?? []) as DiElement[]).filter(({ bpmnElement }) => bpmnElement !== undefined);
  const di = new Map<Element, DiElement>((plane.planeElement as DiElement[]).map((element) => [element.bpmnElement!, element]));

  const all = [...(process.flowElements ?? []), ...(process.artifacts ?? [])].filter((element) => !NOT_DRAWN.has(typeOf(element)) && !CONNECTS.has(typeOf(element)));
  const attached = new Set(all.filter((element) => element.attachedToRef !== undefined && all.includes(element.attachedToRef as Element)));
  const nodes = all.filter((element) => !attached.has(element));
  const host = (element: Element) => (attached.has(element) ? (element.attachedToRef as Element) : element);
  const wereAt = new Map(all.map((element) => [element, di.get(element)?.bounds]));
  const size = (element: Element) => {
    const bounds = wereAt.get(element);
    return usable(bounds) ? { width: bounds.width, height: bounds.height } : defaultSize(element);
  };
  const edges = [
    ...(process.flowElements ?? []).filter((element) => typeOf(element) === "SequenceFlow"),
    ...(process.artifacts ?? []).filter((element) => typeOf(element) === "Association"),
    ...all.flatMap((element) => [...(element.dataInputAssociations ?? []), ...(element.dataOutputAssociations ?? [])]),
  ].flatMap((element) => {
    const { from, to } = endsOf(element);
    return from && to && all.includes(from) && all.includes(to) ? [{ element, from, to }] : [];
  });

  const key = new Map(nodes.map((element, at) => [element, `n${at}`]));
  const { corners, routes } = flowLayout(
    nodes.map((element) => ({ id: key.get(element)!, ...size(element), named: /(?:Event|Gateway)$/.test(typeOf(element)) && nameOf(element) !== "" })),
    edges.map(({ element, from, to }, at) => ({ id: `e${at}`, from: key.get(host(from))!, to: key.get(host(to))!, name: nameOf(element), apart: attached.has(from) })),
    direction,
  );

  // Where the drawing was, or the usual margin
  const old = nodes.map((element) => wereAt.get(element)).filter(usable);
  const start = old.length > 0 ? { x: Math.min(...old.map(({ x }) => x)), y: Math.min(...old.map(({ y }) => y)) } : ORIGIN;
  const points: Point[] = [...corners.values(), ...[...routes.values()].flat()];
  const shift = { x: Math.round(start.x - Math.min(...points.map(({ x }) => x))), y: Math.round(start.y - Math.min(...points.map(({ y }) => y))) };

  const boxes = new Map<Element, Box>();
  const place = (element: Element, corner: Point) => {
    const box = { x: Math.round(corner.x), y: Math.round(corner.y), ...size(element) };
    boxes.set(element, box);
    const bounds = moddle.create("dc:Bounds", { ...box });
    const existing = di.get(element);
    if (existing === undefined) {
      add(moddle, plane, "bpmndi:BPMNShape", element, { bounds, ...(typeOf(element) === "ExclusiveGateway" ? { isMarkerVisible: true } : {}) });
      return;
    }
    const was = wereAt.get(element);
    existing.bounds = bounds;
    if (!usable(was)) return;
    const by = { x: box.x - was.x, y: box.y - was.y };
    if (existing.label?.bounds) shiftBy(existing.label.bounds, by);
    if (SUB_PROCESSES.has(element.$type ?? "")) moveContent(plane.planeElement, element, by);
  };
  for (const element of nodes) {
    const corner = corners.get(key.get(element)!)!;
    place(element, { x: corner.x + shift.x, y: corner.y + shift.y });
  }
  const perHost = new Map<Element, number>();
  for (const element of attached) {
    const on = element.attachedToRef as Element;
    const [box, own, was, wasOn] = [boxes.get(on)!, size(element), wereAt.get(element), wereAt.get(on)];
    const touching = usable(was) && usable(wasOn) && was.x < wasOn.x + wasOn.width && was.x + was.width > wasOn.x && was.y < wasOn.y + wasOn.height && was.y + was.height > wasOn.y;
    if (touching) {
      place(element, { x: box.x + was.x - wasOn.x, y: box.y + was.y - wasOn.y });
      continue;
    }
    const order = (perHost.get(on) ?? 0) + 1;
    perHost.set(on, order);
    place(element, { x: box.x + box.width - (own.width + STUB) * order, y: box.y + box.height - own.height / 2 });
  }

  edges.forEach(({ element, from }, at) => {
    const planned = routes.get(`e${at}`)!.map(({ x, y }) => ({ x: x + shift.x, y: y + shift.y }));
    const route = attached.has(from) ? fromAttached(boxes.get(from)!, boxes.get(host(from))!, planned, direction) : planned;
    const existing = di.get(element);
    if (existing === undefined) addEdge(moddle, plane, element, tidy(route), direction);
    else setRoute(moddle, existing, element, tidy(route), direction);
  });
  return diagram;
}

/**
 * The route of a flow that leaves an event on the edge of a task: out below the event, then the
 * way planned for the task itself, from its turn in the gap after it.
 */
function fromAttached(event: Box, host: Box, planned: Point[], direction: FlowDirection): Point[] {
  const x = event.x + event.width / 2;
  const bottom = event.y + event.height;
  const end = planned[planned.length - 1]!;
  // Back to the task it sits on: round the task's corner, to its side
  if (end.x >= host.x && end.x <= host.x + host.width && end.y >= host.y && end.y <= host.y + host.height) {
    const [side, middle] = [host.x + host.width, host.y + host.height / 2];
    return [{ x, y: bottom }, { x, y: bottom + STUB }, { x: side + STUB, y: bottom + STUB }, { x: side + STUB, y: middle }, { x: side, y: middle }];
  }
  const [first, second] = planned as [Point, Point];
  const goesBack = direction === "right" ? first.x === second.x : first.y === second.y;
  if (direction === "down") {
    const turn = goesBack ? planned[2]!.y : planned.length > 2 ? second.y : (host.y + host.height + end.y) / 2;
    return [{ x, y: bottom }, { x, y: turn }, ...(goesBack ? planned.slice(3) : planned.length > 2 ? planned.slice(2) : [{ x: end.x, y: turn }, end])];
  }
  const below = bottom + STUB;
  const turn = goesBack ? planned[2]!.x : planned.length > 2 ? second.x : (host.x + host.width + end.x) / 2;
  return [{ x, y: bottom }, { x, y: below }, { x: turn, y: below }, ...(goesBack ? planned.slice(3) : planned.length > 2 ? planned.slice(2) : [{ x: turn, y: end.y }, end])];
}
