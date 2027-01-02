/** What the model says and does in the requirements demo (requirements.mts). */
import path from "node:path";
import { scriptedModel } from "./model.mjs";

const windows = process.platform === "win32";
export const NOTES = "notes/purchasing-meeting.md";
export const REQUIREMENTS = "requirements/purchasing.json";
export const PROCEDURE = "processes/purchasing.bpmn";

/** Who does what: each lane's name and top. */
const LANES = { Team: 60, Finance: 190, Purchasing: 320 };
/** The process's steps: id, lane, element, name, place, and where its name goes when it is outside. For some, the requirement: its id, its text, what the notes say. */
const STEPS = [
  { id: "Need", lane: "Team", type: "startEvent", name: "Need", at: [165, 107, 36, 36], label: [170, 146, 27, 14] },
  { id: "Submit", lane: "Team", type: "userTask", name: "Submit the request", at: [240, 85, 110, 80], requirement: ["REQ-1", "A purchase request shall include a quote.", "Anyone can ask for a purchase, with a quote attached."] },
  { id: "Approve", lane: "Team", type: "userTask", name: "Approve the request", at: [390, 85, 110, 80], requirement: ["REQ-2", "The manager shall approve every request.", "The manager says yes or no to each one."] },
  { id: "Approved", lane: "Team", type: "exclusiveGateway", name: "Approved?", at: [540, 100, 50, 50], label: [530, 80, 70, 14] },
  { id: "Refused", lane: "Team", type: "endEvent", name: "Refused", at: [672, 107, 36, 36], label: [670, 146, 41, 14] },
  { id: "Large", lane: "Finance", type: "exclusiveGateway", name: "Above €1,000?", at: [540, 230, 50, 50], label: [456, 248, 76, 14] },
  { id: "Budget", lane: "Finance", type: "userTask", name: "Approve the budget", at: [650, 215, 110, 80], requirement: ["REQ-3", "Finance shall approve every request above €1,000.", "Above 1,000 euros, finance has to agree as well."] },
  { id: "Order", lane: "Purchasing", type: "serviceTask", name: "Place the order", at: [650, 345, 110, 80], requirement: ["REQ-4", "The order shall be placed within two days of the last approval.", "Once it is approved, we order within two days."] },
  { id: "Check", lane: "Purchasing", type: "task", name: "Check the delivery", at: [820, 345, 110, 80], requirement: ["REQ-5", "An invoice shall be paid only once the delivery has been checked.", "Nobody pays an invoice before the delivery has been checked."] },
  { id: "Pay", lane: "Finance", type: "serviceTask", name: "Pay the invoice", at: [820, 215, 110, 80] },
  { id: "Paid", lane: "Finance", type: "endEvent", name: "Paid", at: [975, 237, 36, 36], label: [982, 276, 23, 14] },
];
/** Its arrows: id, name, the two steps, the points, and where the name goes. */
const ARROWS = [
  ["F1", "", "Need", "Submit", [[201, 125], [240, 125]]],
  ["F2", "", "Submit", "Approve", [[350, 125], [390, 125]]],
  ["F3", "", "Approve", "Approved", [[500, 125], [540, 125]]],
  ["F4", "No", "Approved", "Refused", [[590, 125], [672, 125]], [620, 107, 22, 14]],
  ["F5", "Yes", "Approved", "Large", [[565, 150], [565, 230]], [570, 165, 24, 14]],
  ["F6", "Yes", "Large", "Budget", [[590, 255], [650, 255]], [607, 237, 24, 14]],
  ["F7", "No", "Large", "Order", [[565, 280], [565, 385], [650, 385]], [570, 335, 22, 14]],
  ["F8", "", "Budget", "Order", [[705, 295], [705, 345]]],
  ["F9", "", "Order", "Check", [[760, 385], [820, 385]]],
  ["F10", "", "Check", "Pay", [[875, 345], [875, 295]]],
  ["F11", "", "Pay", "Paid", [[930, 255], [975, 255]]],
];

const named = (name) => (name ? ` name="${name}"` : "");
const bounds = ([x, y, width, height]) => `<dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}" />`;
const label = (at) => (at ? `
        <bpmndi:BPMNLabel>${bounds(at)}</bpmndi:BPMNLabel>` : "");
/** Each step names its requirement, and holds its text as documentation. */
export const procedure = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_Purchasing" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Company">
    <bpmn:participant id="Pool" name="Purchase request" processRef="Purchasing_Process" />
  </bpmn:collaboration>
  <bpmn:process id="Purchasing_Process" name="Purchase request" isExecutable="false">
    <bpmn:laneSet id="Lanes">
${Object.keys(LANES).map((lane) => `      <bpmn:lane id="Lane_${lane}" name="${lane}">
${STEPS.filter((step) => step.lane === lane).map(({ id }) => `        <bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join("\n")}
      </bpmn:lane>`).join("\n")}
    </bpmn:laneSet>
${STEPS.map(({ id, type, name, requirement }) => `    <bpmn:${type} id="${id}"${named(requirement ? `${name}&#10;${requirement[0]}` : name)}>${requirement ? `
      <bpmn:documentation>${requirement[0]}: ${requirement[1]}</bpmn:documentation>` : ""}
    </bpmn:${type}>`).join("\n")}
${ARROWS.map(([id, name, from, to]) => `    <bpmn:sequenceFlow id="${id}"${named(name)} sourceRef="${from}" targetRef="${to}" />`).join("\n")}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_Purchasing">
    <bpmndi:BPMNPlane id="Plane_Purchasing" bpmnElement="Company">
      <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true">
        ${bounds([100, 60, 940, 390])}
      </bpmndi:BPMNShape>
${Object.entries(LANES).map(([lane, top]) => `      <bpmndi:BPMNShape id="Lane_${lane}_di" bpmnElement="Lane_${lane}" isHorizontal="true">
        ${bounds([130, top, 910, 130])}
      </bpmndi:BPMNShape>`).join("\n")}
${STEPS.map(({ id, type, at, label: beside }) => `      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${type.endsWith("Gateway") ? ' isMarkerVisible="true"' : ""}>
        ${bounds(at)}${label(beside)}
      </bpmndi:BPMNShape>`).join("\n")}
${ARROWS.map(([id, , , , points, beside]) => `      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">
${points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`).join("\n")}${label(beside)}
      </bpmndi:BPMNEdge>`).join("\n")}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const asked = STEPS.filter(({ requirement }) => requirement);
/** A structured table: each row quotes the notes, opens them, and opens the process on its step. */
export const requirements = `${JSON.stringify({
  schema: "urn:structured-exchange:2",
  kind: "table",
  data: {
    columns: ["Requirement", "Text", "BPMN step"],
    rows: asked.map(({ id: step, name, requirement: [id, text, quote] }) => ({
      id: id.toLowerCase(),
      ref: id,
      kind: "requirement",
      cells: [id, text, name],
      attributes: { "the notes say": quote },
      locations: [{ uri: NOTES }, { uri: `${PROCEDURE}#${step}` }],
    })),
    relations: asked.map(({ id: step, requirement: [id] }) => ({ from: { id: id.toLowerCase() }, to: { ref: `${path.posix.basename(PROCEDURE)}#${step}` }, kind: "satisfiedBy" })),
  },
}, null, 2)}\n`;

export default scriptedModel([
  {
    when: /requirements/,
    steps: [
      { tool: [windows ? "powershell" : "bash", { command: `${windows ? "Get-Content" : "cat"} ${NOTES}` }] },
      { tool: ["write", { path: PROCEDURE, content: procedure }] },
      { tool: ["bpmn_check", { path: PROCEDURE }] },
      { tool: ["write", { path: REQUIREMENTS, content: requirements }] },
      { tool: ["present_structure", { document: requirements, summary: "Requirements drawn from the meeting notes, each with its quote and linked to its BPMN step" }] },
      { say: "Five requirements, each with its quote and linked to a step. **REQ-5 needs your answer**: who checks the delivery, a person or the system?" },
    ],
  },
]);
