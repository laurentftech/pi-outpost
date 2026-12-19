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
import { checkBpmnLayout, undeclaredPrefixes } from "./bpmnLayout.ts";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
/** Enough to repair a file by; a badly laid out one can produce hundreds. */
const MAX_LISTED = 40;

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
  /** Errors: the file is not finished while there is one. */
  issues: BpmnIssue[];
  /** Drawable, but probably not what the author meant. */
  warnings: BpmnIssue[];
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

/**
 * The file is read as UTF-8 whatever its declaration says, which the parser remarks on. Only a
 * character that was lost that way is a defect.
 */
const isAboutEncoding = (warning: BpmnParseWarning) => /^unsupported document encoding/.test(warning.message);

/** Processes a call activity names and no diagram shows: what is called can be left undrawn, as when it is in another file. */
function calledUndrawn(processes: BpmnProcess[], displayed: Set<BpmnBaseElement>): Set<BpmnProcess> {
  const called = new Set(processes.flatMap((process) => allFlowElements((process.flowElements ?? []) as unknown as BpmnFlowElement[]))
    .filter((element) => typeOf(element) === "bpmn:CallActivity")
    .map((element) => (element as { calledElement?: string }).calledElement?.replace(/^.*:/, "")));
  return new Set(processes.filter((process) => called.has(process.id)
    && !((process.flowElements ?? []) as unknown as BpmnFlowElement[]).some((element) => displayed.has(element))));
}

function finite(...values: Array<number | undefined>): boolean {
  return values.every((value) => typeof value === "number" && Number.isFinite(value));
}

/** The flow elements of a process and of its sub-processes, at any depth. */
function allFlowElements(elements: BpmnFlowElement[]): BpmnFlowElement[] {
  return elements.flatMap((element) => [
    element,
    ...allFlowElements((element as { flowElements?: BpmnFlowElement[] }).flowElements ?? []),
  ]);
}

/** `true`, `${false}`, `#{ true }`, `= true`: a condition that never depends on anything. */
function isConstant(condition: string): boolean {
  const inner = condition.trim().replace(/^[#$]\{([^}]*)\}$/, "$1").replace(/^=/, "");
  return /^(?:true|false)$/i.test(inner.trim());
}

/** What parses and draws but leaves a decision unreadable or meaningless. */
function checkDecisions(elements: BpmnFlowElement[]): BpmnIssue[] {
  const warnings: BpmnIssue[] = [];
  const branches = new Map<unknown, number>();
  for (const value of elements) {
    if (typeOf(value) !== "bpmn:SequenceFlow") continue;
    const { sourceRef } = value as unknown as { sourceRef?: unknown };
    branches.set(sourceRef, (branches.get(sourceRef) ?? 0) + 1);
  }
  for (const value of elements) {
    const element = value as unknown as {
      id?: string;
      name?: string;
      conditionExpression?: { body?: string };
      sourceRef?: { $type?: string; id?: string; default?: unknown };
    };
    if (typeOf(value) !== "bpmn:SequenceFlow") continue;
    const body = element.conditionExpression?.body;
    if (body !== undefined && isConstant(body)) {
      warnings.push({ elementId: element.id, message: `its condition is always \`${body.trim()}\`; write the test that really decides, or remove the condition` });
    }
    const source = element.sourceRef;
    if (source?.$type !== "bpmn:ExclusiveGateway" && source?.$type !== "bpmn:InclusiveGateway") continue;
    if ((branches.get(source) ?? 0) > 1 && !element.name?.trim() && source.default !== value) {
      warnings.push({ elementId: element.id, message: `leaves <${source.id}> without a name, so a reader cannot tell which answer it is; give its sequenceFlow a name attribute, for example name="Yes"` });
    }
  }
  return warnings;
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

  const issues: BpmnIssue[] = parsed.warnings.filter((warning) => !isAboutEncoding(warning)).map(warningIssue);
  const issueKeys = new Set(issues.map((issue) => `${issue.elementId ?? ""}\0${issue.message}`));
  const add = (elementId: string | undefined, message: string) => {
    const key = `${elementId ?? ""}\0${message}`;
    if (issueKeys.has(key)) return;
    issueKeys.add(key);
    issues.push({ ...(elementId ? { elementId } : {}), message });
  };

  if (xml.includes("\uFFFD")) {
    add(undefined, "some characters are not UTF-8 and could not be read; save the file as UTF-8, with encoding=\"UTF-8\" in its XML declaration");
  }

  for (const prefix of undeclaredPrefixes(xml)) {
    add(undefined, `the prefix \`${prefix}:\` is used but never declared; add ${prefix === "xsi" ? `xmlns:xsi="${XSI}"` : `its xmlns:${prefix}="…"`} to the root element`);
  }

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
    checkBpmnLayout(plane, add);
  }

  const undrawn = calledUndrawn(processes, displayedElements);
  for (const element of processes.filter((process) => !undrawn.has(process)).flatMap((process) => process.flowElements ?? []) as unknown as BpmnFlowElement[]) {
    // Data itself is never drawn: the references to it are
    if (!displayedElements.has(element) && typeOf(element) !== "bpmn:DataObject") {
      add(element.id, "has no BPMNShape or BPMNEdge in a BPMNPlane");
    }
  }

  return {
    issues,
    warnings: checkDecisions(allFlowElements(flowElements)),
    processes: processes.length,
    flowNodes: flowNodes.length,
    sequenceFlows: sequenceFlows.length,
    diagrams: diagrams.length,
  };
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function listed(issues: BpmnIssue[]): string[] {
  const lines = issues.slice(0, MAX_LISTED).map((issue) => `- ${issue.elementId ? `<${issue.elementId}> ` : ""}${issue.message}`);
  if (issues.length > MAX_LISTED) lines.push(`- … and ${issues.length - MAX_LISTED} more`);
  return lines;
}

/** `picture` is the Markdown that draws the file in the reply, when the reply is ours to draw. */
export function describeBpmnReport(target: string, report: BpmnReport, picture?: string): string {
  const warnings = report.warnings.length === 0 ? [] : [`${plural(report.warnings.length, "warning")}, to fix unless intended:`, ...listed(report.warnings)];
  if (report.issues.length > 0) {
    return [
      `\`${target}\` is not ready to show: ${plural(report.issues.length, "error")}.`,
      ...listed(report.issues),
      ...warnings,
      "Fix the errors, then run bpmn_check again.",
    ].join("\n");
  }
  return [
    `\`${target}\` has a valid BPMN 2.0 structure and can be drawn: ${plural(report.processes, "process", "processes")}, ${plural(report.flowNodes, "flow node")}, ${plural(report.sequenceFlows, "sequence flow")}, ${plural(report.diagrams, "diagram")}.`,
    ...warnings,
    "This does not check that the process itself is right: reread its steps, decisions and end events against what was asked.",
    ...(picture ? [`To show it, write this line in your reply, as text: ${picture}`, "No tool call draws it; present_structure does not read BPMN."] : []),
  ].join("\n");
}
