/** Showing one step of a diagram: the one a link leads to, or the one the reader chose. */
import type { DetailedElement } from "../components/BpmnDetails";

export interface DrawnElement { id: string; x?: number; y?: number; width?: number; height?: number; waypoints?: { x: number; y: number }[]; labelTarget?: DetailedElement; businessObject?: DetailedElement["businessObject"] }
interface Box { x: number; y: number; width: number; height: number }
interface Services {
  canvas: {
    findRoot(element: DrawnElement): DrawnElement | undefined;
    getRootElement(): DrawnElement;
    setRootElement(root: DrawnElement): void;
    addMarker(element: DrawnElement, marker: string): void;
    removeMarker(element: DrawnElement, marker: string): void;
    viewbox(): { outer: { width: number; height: number }; scale: number };
    viewbox(box: Box): void;
  };
  elementRegistry: { get(id: string): DrawnElement | undefined };
}
export interface DrawnDiagram { get<T>(name: string): T }

/** Below this a step's name cannot be read, and the diagram is moved to it instead of shown whole. */
const READABLE = 0.6;

export const LINKED = "bpmn-linked";

/** The element a link names, on the plane it is drawn on: a collapsed sub-process has its own. */
export function findStep(diagram: DrawnDiagram, id: string): DrawnElement | undefined {
  const element = diagram.get<Services["elementRegistry"]>("elementRegistry").get(id);
  if (element === undefined) return undefined;
  const canvas = diagram.get<Services["canvas"]>("canvas");
  const root = canvas.findRoot(element);
  if (root !== undefined && root !== canvas.getRootElement()) canvas.setRootElement(root);
  return element;
}

export function markStep(diagram: DrawnDiagram, element: DrawnElement) {
  diagram.get<Services["canvas"]>("canvas").addMarker(element, LINKED);
}

export function unmarkStep(diagram: DrawnDiagram, element: DrawnElement) {
  diagram.get<Services["canvas"]>("canvas").removeMarker(element, LINKED);
}

/** Brings the step to the middle, large enough to read, when the whole diagram is drawn too small. */
export function approachStep(diagram: DrawnDiagram, element: DrawnElement) {
  const canvas = diagram.get<Services["canvas"]>("canvas");
  const { outer, scale } = canvas.viewbox();
  if (scale >= READABLE) return;
  const point = element.waypoints?.[Math.floor(element.waypoints.length / 2)];
  const middle = point ?? { x: (element.x ?? 0) + (element.width ?? 0) / 2, y: (element.y ?? 0) + (element.height ?? 0) / 2 };
  const [width, height] = [outer.width / READABLE, outer.height / READABLE];
  canvas.viewbox({ x: middle.x - width / 2, y: middle.y - height / 2, width, height });
}
