import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { checkBpmn, describeBpmnReport, BpmnReadError } from "../src/bpmn.ts";
import { createBpmnCheckToolDefinition } from "../src/bpmnTool.ts";
import { writeEnded, writeStarted } from "../src/pendingWrites.ts";
import { textOf, UNUSED_TOOL_CONTEXT } from "./toolContext.ts";

const EXAMPLE = path.join(import.meta.dirname, "..", "..", "skills", "bpmn", "example.bpmn");
const VALID = readFileSync(EXAMPLE, "utf8");

async function issues(xml: string) {
  return (await checkBpmn(xml)).issues;
}

describe("checkBpmn", () => {
  // openlore: scenario=ACleanDiagramPasses spec=bpmn-diagrams
  test("ACleanDiagramPasses: the complete example passes with its contents counted", async () => {
    const report = await checkBpmn(VALID);
    assert.deepEqual(report, { issues: [], processes: 1, flowNodes: 3, sequenceFlows: 2, diagrams: 1 });
    assert.equal(
      describeBpmnReport("order.bpmn", report),
      "`order.bpmn` is valid, displayable BPMN 2.0: 1 process, 3 flow nodes, 2 sequence flows, 1 diagram.",
    );
  });

  // openlore: scenario=TheCheckerReportsDefects spec=bpmn-diagrams
  test("TheCheckerReportsDefects: duplicate ids and unresolved references name the defect", async () => {
    const duplicate = await issues(VALID.replace('<bpmn:task id="Task_Review"', '<bpmn:task id="Start_Order"'));
    assert.match(duplicate.map((issue) => issue.message).join("\n"), /duplicate ID <Start_Order>/);
    assert.match(duplicate.map((issue) => issue.message).join("\n"), /unresolved reference <Task_Review>/);

    const unresolved = await issues(VALID.replace('targetRef="Task_Review"', 'targetRef="Missing_Task"'));
    assert.ok(unresolved.some((issue) => issue.elementId === "Flow_Review" && /unresolved reference <Missing_Task>/.test(issue.message)));

    const unresolvedDi = await issues(VALID.replace('bpmnElement="Task_Review"', 'bpmnElement="Missing_Task"'));
    assert.ok(unresolvedDi.some((issue) => /unresolved reference <Missing_Task>/.test(issue.message) && /bpmnElement/.test(issue.message)));
  });

  // openlore: scenario=TheCheckerReportsDefects spec=bpmn-diagrams
  test("TheCheckerReportsDefects: malformed XML, another root and entity declarations are refused", async () => {
    await assert.rejects(() => checkBpmn("<bpmn:definitions"), BpmnReadError);
    await assert.rejects(() => checkBpmn("<html/>"), /failed to parse document as <bpmn:Definitions>/);
    await assert.rejects(
      () => checkBpmn('<?xml version="1.0"?><!DOCTYPE bpmn [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><bpmn:definitions />'),
      /DOCTYPE and entity declarations are not allowed/,
    );
  });

  // openlore: scenario=TheCheckerReportsDefects spec=bpmn-diagrams
  test("TheCheckerReportsDefects: invalid bounds and waypoints name their business elements", async () => {
    const bounds = await issues(VALID.replace('width="120" height="80"', 'width="0" height="80"'));
    assert.ok(bounds.some((issue) => issue.elementId === "Task_Review" && /Shape_Review needs finite x\/y and positive width\/height/.test(issue.message)));

    for (const xml of [VALID, VALID.replace(/\r?\n/g, "\r\n")]) {
      const waypoints = await issues(xml.replace(/\r?\n\s*<di:waypoint x="240" y="178" \/>/, ""));
      assert.ok(waypoints.some((issue) => issue.elementId === "Flow_Review" && /Edge_Review needs at least two waypoints/.test(issue.message)));
    }
  });

  // openlore: scenario=TheCheckerRequiresDisplayableLayout spec=bpmn-diagrams
  test("TheCheckerRequiresDisplayableLayout: missing diagrams, planes and element DI are explained", async () => {
    const noDiagram = await issues(VALID.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*?<\/bpmndi:BPMNDiagram>/, ""));
    assert.ok(noDiagram.some((issue) => issue.elementId === "Definitions_Order" && /has no BPMNDiagram/.test(issue.message)));
    assert.ok(noDiagram.some((issue) => issue.elementId === "Task_Review" && /has no BPMNShape or BPMNEdge/.test(issue.message)));

    const noPlane = await issues(VALID.replace(/\s*<bpmndi:BPMNPlane[\s\S]*?<\/bpmndi:BPMNPlane>/, ""));
    assert.ok(noPlane.some((issue) => issue.elementId === "Diagram_Order" && /has no BPMNPlane/.test(issue.message)));

    const noShape = await issues(VALID.replace(/\s*<bpmndi:BPMNShape id="Shape_Review"[\s\S]*?<\/bpmndi:BPMNShape>/, ""));
    assert.ok(noShape.some((issue) => issue.elementId === "Task_Review" && /has no BPMNShape or BPMNEdge/.test(issue.message)));

    const noEdge = await issues(VALID.replace(/\s*<bpmndi:BPMNEdge id="Edge_Review"[\s\S]*?<\/bpmndi:BPMNEdge>/, ""));
    assert.ok(noEdge.some((issue) => issue.elementId === "Flow_Review" && /has no BPMNShape or BPMNEdge/.test(issue.message)));
  });
});

describe("bpmn_check", () => {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "pi-outpost-bpmn-")));
  after(() => rmSync(root, { recursive: true, force: true }));
  const tool = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root] });
  const run = (target: string) => tool.execute("call", { path: target }, undefined, undefined, UNUSED_TOOL_CONTEXT);

  test("reports on a file inside the workspace", async () => {
    writeFileSync(path.join(root, "clean.bpmn"), VALID);
    const result = await run("clean.bpmn");
    assert.equal(result.isError, undefined);
    assert.match(textOf(result), /valid, displayable BPMN 2\.0/);
  });

  // openlore: scenario=TheCheckerStaysInTheSandbox spec=bpmn-diagrams
  test("TheCheckerStaysInTheSandbox: outside paths, missing files, other XML and large files are refused", async () => {
    const outside = realpathSync.native(mkdtempSync(path.join(tmpdir(), "pi-outpost-bpmn-outside-")));
    try {
      writeFileSync(path.join(outside, "secret.bpmn"), VALID);
      await assert.rejects(() => run(path.join(outside, "secret.bpmn")), /Access denied/);
      await assert.rejects(() => run(path.join("..", path.basename(outside), "secret.bpmn")), /Access denied/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }

    writeFileSync(path.join(root, "page.bpmn"), "<html/>");
    const unreadable = await run("page.bpmn");
    assert.equal(unreadable.isError, true);
    assert.match(textOf(unreadable), /cannot be opened as BPMN/);

    const missing = await run("missing.bpmn");
    assert.equal(missing.isError, true);
    assert.match(textOf(missing), /No such file/);

    const small = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 100 });
    const large = await small.execute("call", { path: "clean.bpmn" }, undefined, undefined, UNUSED_TOOL_CONTEXT);
    assert.equal(large.isError, true);
    assert.match(textOf(large), /larger than/);
  });

  test("a write sent with the check lands before the report", async () => {
    const file = path.join(root, "racing.bpmn");
    writeFileSync(file, "<html/>");
    writeStarted("bpmn-edit", file);
    let settled = false;
    const pending = run("racing.bpmn").then((result) => {
      settled = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(settled, false);
    writeFileSync(file, VALID);
    writeEnded("bpmn-edit");
    const result = await pending;
    assert.equal(result.isError, undefined);
    assert.match(textOf(result), /valid, displayable BPMN 2\.0/);
  });
});

describe("the agent is told to show the diagram", () => {
  // openlore: scenario=TheGuidanceAsksToShowTheDiagram spec=bpmn-diagrams
  test("TheGuidanceAsksToShowTheDiagram: the tool and skill require a picture reference after a clean check", () => {
    const root = path.join(import.meta.dirname, "..", "..");
    const tool = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root] });
    const guidance = (tool.promptGuidelines ?? []).join("\n");
    assert.match(guidance, /Once bpmn_check reports a valid diagram, show it in your reply as a picture of the file/);
    assert.match(guidance, /!\[name\]\(\.\/path\/to\/file\.bpmn\)/);
    const skill = readFileSync(path.join(root, "skills", "bpmn", "SKILL.md"), "utf8");
    assert.match(skill, /^4\. Show it in your reply, as a picture of the file/m);
    assert.match(skill, /!\[Order review\]\(\.\/diagrams\/order\.bpmn\)/);
    assert.match(skill, /BPMNDiagram/);
  });
});
