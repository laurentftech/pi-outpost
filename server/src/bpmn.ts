/// <reference path="./bpmn-moddle.d.ts" />

import { BpmnModdle, type BpmnParseResult, type BpmnParseWarning } from "bpmn-moddle";
import type {
  BpmnBaseElement,
  BpmnFlowElement,
  BpmnProcess,
  BpmndiBPMNDiagram,
  BpmndiBPMNEdge,
  BpmndiBPMNPlane,
  BpmndiBPMNShape,
  DiDiagramElement,
} from "bpmn-moddle/types";

export class BpmnReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BpmnReadError";
  }
}

export interface BpmnIssue {
  elementId?: string;
  message: string;
}

export interface BpmnReport {
  issues: BpmnIssue[];
  processes: number;
  flowNodes: number;
  sequenceFlows: number;
  diagrams: number;
}

type TypedElement = BpmnBaseElement & { $type?: string };
type DiagramElement = DiDiagramElement & Partial<BpmndiBPMNShape & BpmndiBPMNEdge> & { $type?: string };

const NON_FLOW_NODES = new Set([
  "bpmn:SequenceFlow",
  "bpmn:DataObject",
  "bpmn:DataObjectReference",
  "bpmn:DataInput",
  "bpmn:DataOutput",
  "bpmn:DataStoreReference",
  "bpmn:DataInputAssociation",
  "bpmn:DataOutputAssociation",
  "bpmn:InputOutputSpecification",
]);

function typeOf(element: BpmnBaseElement): string {
  return (element as TypedElement).$type ?? "";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function warningIssue(warning: BpmnParseWarning): BpmnIssue {
  return {
    ...(warning.element?.id ? { elementId: warning.element.id } : warning.value ? { elementId: warning.value } : {}),
    message: `${warning.message}${warning.property ? ` on ${warning.property}` : ""}`,
  };
}

function finite(...values: Array<number | undefined>): boolean {
  return values.every((value) => typeof value === "number" && Number.isFinite(value));
}

export async function checkBpmn(xml: string): Promise<BpmnReport> {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new BpmnReadError("DOCTYPE and entity declarations are not allowed");
  }

  let parsed: BpmnParseResult;
  try {
    parsed = await new BpmnModdle().fromXML(xml);
  } catch (error) {
    throw new BpmnReadError(messageOf(error));
  }

  if (!parsed.rootElement) {
    throw new BpmnReadError("the root element is not bpmn:Definitions");
  }

  const issues: BpmnIssue[] = parsed.warnings.map(warningIssue);
  const issueKeys = new Set(issues.map((issue) => `${issue.elementId ?? ""}\0${issue.message}`));
  const add = (elementId: string | undefined, message: string) => {
    const key = `${elementId ?? ""}\0${message}`;
    if (issueKeys.has(key)) return;
    issueKeys.add(key);
    issues.push({ ...(elementId ? { elementId } : {}), message });
  };

  const rootElements = parsed.rootElement.rootElements ?? [];
  const processes = rootElements.filter((element) => "flowElements" in element) as unknown as BpmnProcess[];
  const flowElements = processes.flatMap((process) => process.flowElements ?? []) as unknown as BpmnFlowElement[];
  const sequenceFlows = flowElements.filter((element) => typeOf(element) === "bpmn:SequenceFlow");
  const flowNodes = flowElements.filter((element) => !NON_FLOW_NODES.has(typeOf(element)));
  const diagrams = (parsed.rootElement.diagrams ?? []) as unknown as BpmndiBPMNDiagram[];
  const displayedElements = new Set<BpmnBaseElement>();
  const warnedDiReferences = new Set(parsed.warnings.filter((warning) => warning.property?.endsWith("bpmnElement")).map((warning) => warning.element));

  if (diagrams.length === 0) {
    add(parsed.rootElement.id, "has no BPMNDiagram; add a BPMNPlane with shapes, bounds, edges and waypoints");
  }

  for (const diagram of diagrams) {
    const plane = diagram.plane as BpmndiBPMNPlane | undefined;
    if (!plane) {
      add(diagram.id, "has no BPMNPlane");
      continue;
    }
    if (!plane.bpmnElement && !warnedDiReferences.has(plane)) {
      add(plane.id, "has no resolvable bpmnElement");
    }

    for (const value of plane.planeElement ?? []) {
      const element = value as DiagramElement;
      const type = (element as TypedElement).$type ?? "";
      const businessElement = element.bpmnElement;
      if (businessElement) displayedElements.add(businessElement);
      const elementId = businessElement?.id ?? element.id;
      if (!businessElement && !warnedDiReferences.has(element)) {
        add(element.id, "has no resolvable bpmnElement");
      }

      if (type === "bpmndi:BPMNShape") {
        const bounds = element.bounds;
        if (!bounds) {
          add(elementId, `${element.id ?? "shape"} has no dc:Bounds`);
        } else if (!finite(bounds.x, bounds.y, bounds.width, bounds.height) || (bounds.width ?? 0) <= 0 || (bounds.height ?? 0) <= 0) {
          add(elementId, `${element.id ?? "shape"} needs finite x/y and positive width/height`);
        }
      } else if (type === "bpmndi:BPMNEdge") {
        const waypoints = element.waypoint ?? [];
        if (waypoints.length < 2 || !waypoints.every((point) => finite(point.x, point.y))) {
          add(elementId, `${element.id ?? "edge"} needs at least two waypoints with finite x/y`);
        }
      }
    }
  }

  for (const element of flowElements) {
    if (!displayedElements.has(element)) {
      add(element.id, "has no BPMNShape or BPMNEdge in a BPMNPlane");
    }
  }

  return {
    issues,
    processes: processes.length,
    flowNodes: flowNodes.length,
    sequenceFlows: sequenceFlows.length,
    diagrams: diagrams.length,
  };
}

export function describeBpmnReport(target: string, report: BpmnReport): string {
  if (report.issues.length > 0) {
    return [
      `\`${target}\` is not displayable BPMN: ${report.issues.length} error${report.issues.length === 1 ? "" : "s"}.`,
      ...report.issues.map((issue) => `- ${issue.elementId ? `<${issue.elementId}> ` : ""}${issue.message}`),
      "Fix the errors, then run bpmn_check again.",
    ].join("\n");
  }
  return `\`${target}\` is valid, displayable BPMN 2.0: ${report.processes} process${report.processes === 1 ? "" : "es"}, ${report.flowNodes} flow node${report.flowNodes === 1 ? "" : "s"}, ${report.sequenceFlows} sequence flow${report.sequenceFlows === 1 ? "" : "s"}, ${report.diagrams} diagram${report.diagrams === 1 ? "" : "s"}.`;
}
