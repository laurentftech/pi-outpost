import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { checkBpmn, describeBpmnReport, BpmnReadError } from "../src/bpmn.ts";
import { createBpmnCheckToolDefinition } from "../src/bpmnTool.ts";
import { writeEnded, writeStarted } from "../src/pendingWrites.ts";
import { textOf, UNUSED_TOOL_CONTEXT } from "./toolContext.ts";

const EXAMPLE = path.join(import.meta.dirname, "..", "..", "skills", "bpmn", "example.bpmn");
const VALID = readFileSync(EXAMPLE, "utf8");

type Box = [x: number, y: number, width: number, height: number];
interface Drawing {
  /** Semantic XML inside the process. */
  process: string;
  shapes: Record<string, Box | { box: Box; attributes: string }>;
  edges?: Record<string, Array<[number, number]>>;
  root?: string;
  planeOf?: string;
}

function drawing({ process, shapes, edges = {}, root = "", planeOf = "P" }: Drawing): string {
  const di = [
    ...Object.entries(shapes).map(([id, shape]) => {
      const { box: [x, y, width, height], attributes } = Array.isArray(shape) ? { box: shape, attributes: "" } : shape;
      return `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}" ${attributes}><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/></bpmndi:BPMNShape>`;
    }),
    ...Object.entries(edges).map(([id, points]) =>
      `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join("")}</bpmndi:BPMNEdge>`),
  ].join("");
  return `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="D" targetNamespace="t">${root}<bpmn:process id="P">${process}</bpmn:process><bpmndi:BPMNDiagram id="Dia"><bpmndi:BPMNPlane id="Pl" bpmnElement="${planeOf}">${di}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
}

const TWO_TASKS = '<bpmn:task id="A"/><bpmn:task id="B"/><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/>';
const twoTasks = (a: Box, b: Box, points: Array<[number, number]>) => drawing({ process: TWO_TASKS, shapes: { A: a, B: b }, edges: { F: points } });

/** A decision with two branches, laid out cleanly. */
function decision({ yes = "", no = "", yesBody = "", noBody = "", gateway = "exclusiveGateway", attributes = "" }) {
  return drawing({
    process: `<bpmn:${gateway} id="G" ${attributes}/><bpmn:task id="A"/><bpmn:task id="B"/>
      <bpmn:sequenceFlow id="Yes" ${yes} sourceRef="G" targetRef="A">${yesBody}</bpmn:sequenceFlow>
      <bpmn:sequenceFlow id="No" ${no} sourceRef="G" targetRef="B">${noBody}</bpmn:sequenceFlow>`,
    shapes: { G: [100, 100, 50, 50], A: [210, 85, 120, 80], B: [210, 205, 120, 80] },
    edges: { Yes: [[150, 125], [210, 125]], No: [[125, 150], [125, 245], [210, 245]] },
  });
}
const condition = (body: string) => `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${body}</bpmn:conditionExpression>`;

async function issues(xml: string) {
  return (await checkBpmn(xml)).issues;
}

describe("checkBpmn", () => {
  // openlore: scenario=ACleanDiagramPasses spec=bpmn-diagrams
  test("ACleanDiagramPasses: the complete example passes with its contents counted", async () => {
    const report = await checkBpmn(VALID);
    assert.deepEqual(report, { issues: [], warnings: [], processes: 1, flowNodes: 3, sequenceFlows: 2, diagrams: 1 });
    assert.equal(
      describeBpmnReport("order.bpmn", report).split("\n")[0],
      "`order.bpmn` has a valid BPMN 2.0 structure and can be drawn: 1 process, 3 flow nodes, 2 sequence flows, 1 diagram.",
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

describe("checkBpmn layout", () => {
  // openlore: scenario=ShapesOnOneAnotherAreErrors spec=bpmn-diagrams
  test("ShapesOnOneAnotherAreErrors: overlapping and touching shapes are named, spaced ones are not", async () => {
    const at = async (x: number) => (await issues(twoTasks([100, 100, 120, 80], [x, 100, 120, 80], [[160, 100], [160, 60], [x + 60, 60], [x + 60, 100]])));
    const overlap = await at(200);
    assert.equal(overlap.length, 1);
    assert.equal(overlap[0].elementId, "A");
    assert.match(overlap[0].message, /^overlaps <B>: it covers x 100 to 220, y 100 to 180, the other x 200 to 320/);
    const touching = await issues(twoTasks([100, 100, 120, 80], [220, 100, 120, 80], [[160, 100], [160, 60], [280, 60], [280, 100]]));
    assert.deepEqual(touching.map(({ elementId, message }) => [elementId, message.split(":")[0]]), [["A", "touches <B>"]]);
    assert.deepEqual(await at(221), []);
    // Side by side on x only: a row below is not an overlap.
    assert.deepEqual(await issues(twoTasks([100, 100, 120, 80], [100, 220, 120, 80], [[160, 180], [160, 220]])), []);
  });

  // openlore: scenario=ShapesOnOneAnotherAreErrors spec=bpmn-diagrams
  test("ShapesOnOneAnotherAreErrors: a pile of shapes gives a few errors each, not one per pair", async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `T${i}`);
    const pile = drawing({
      process: ids.map((id) => `<bpmn:task id="${id}"/>`).join(""),
      shapes: Object.fromEntries(ids.map((id): [string, Box] => [id, [0, 0, 120, 80]])),
    });
    // 47 shapes with three neighbours each, then 2, 1 and 0 left to compare with.
    assert.equal((await issues(pile)).length, 47 * 3 + 2 + 1);
  });

  // openlore: scenario=NestedShapesAreNotOverlaps spec=bpmn-diagrams
  test("NestedShapesAreNotOverlaps: pools, lanes, sub-process content and boundary events may share space", async () => {
    const nested = drawing({
      root: '<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P"/></bpmn:collaboration>',
      planeOf: "C",
      process: `<bpmn:laneSet id="LS"><bpmn:lane id="L"><bpmn:flowNodeRef>S</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
        <bpmn:subProcess id="S"><bpmn:task id="Inner"/></bpmn:subProcess><bpmn:boundaryEvent id="Timer" attachedToRef="S"/>`,
      shapes: {
        Pool: [0, 0, 600, 400], L: [30, 0, 570, 400],
        S: { box: [100, 100, 300, 200], attributes: 'isExpanded="true"' },
        Inner: [180, 160, 120, 80], Timer: [200, 282, 36, 36],
      },
    });
    assert.deepEqual(await issues(nested), []);
  });

  // openlore: scenario=NestedShapesAreNotOverlaps spec=bpmn-diagrams
  test("NestedShapesAreNotOverlaps: the undrawn content of a collapsed sub-process is ignored, an expanded one is not", async () => {
    const sub = (expanded: boolean) => drawing({
      process: '<bpmn:subProcess id="S"><bpmn:task id="Inner"/></bpmn:subProcess><bpmn:task id="Next"/>',
      shapes: { S: { box: [100, 100, 100, 80], attributes: `isExpanded="${expanded}"` }, Inner: [250, 100, 120, 80], Next: [260, 100, 120, 80] },
    });
    assert.deepEqual(await issues(sub(false)), []);
    assert.deepEqual((await issues(sub(true))).map(({ elementId }) => elementId), ["Inner"]);
  });

  // openlore: scenario=DetachedArrowsAreErrors spec=bpmn-diagrams
  test("DetachedArrowsAreErrors: an arrow with no length or away from its shapes is named with its end", async () => {
    const flow = (points: Array<[number, number]>) => issues(twoTasks([100, 100, 120, 80], [300, 100, 120, 80], points));
    assert.deepEqual(await flow([[220, 140], [300, 140]]), []);
    assert.deepEqual(await flow([[223, 140], [297, 140]]), [], "a few units of rounding are not a gap");
    assert.deepEqual(await flow([[160, 140], [360, 140]]), [], "some editors dock at the centre");

    const [none, ...rest] = await flow([[220, 140], [220, 140]]);
    assert.deepEqual(rest, []);
    assert.equal(none.elementId, "F");
    assert.match(none.message, /no length: every waypoint is \(220, 140\)/);

    const start = await flow([[240, 140], [300, 140]]);
    assert.equal(start.length, 1);
    assert.match(start[0].message, /starts at \(240, 140\), 20 units away from its source <A>/);
    const end = await flow([[220, 140], [300, 210]]);
    assert.equal(end.length, 1);
    assert.match(end[0].message, /ends at \(300, 210\), 30 units away from its target <B>/);
  });
});

describe("checkBpmn arrow ends", () => {
  // openlore: scenario=DetachedArrowsAreErrors spec=bpmn-diagrams
  test("DetachedArrowsAreErrors: the empty corner of a gateway or event is not its border", async () => {
    const toShape = (tag: string, size: number, end: [number, number]) => issues(drawing({
      process: `<bpmn:task id="A"/><bpmn:${tag} id="B"/><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/>`,
      shapes: { A: [100, 100, 120, 80], B: [300, 100, size, size] },
      edges: { F: [[220, 140], end] },
    }));
    for (const [tag, size] of [["exclusiveGateway", 50], ["endEvent", 36]] as const) {
      const half = size / 2;
      for (const good of [[300, 100 + half], [300 + half, 100], [300 + half, 100 + size]] as Array<[number, number]>) {
        assert.deepEqual(await toShape(tag, size, good), [], `${tag} at ${good}`);
      }
      const corner = await toShape(tag, size, [300, 100]);
      assert.equal(corner.length, 1, tag);
      assert.match(corner[0].message, new RegExp(`target <B>; put that waypoint at its left \\(300, ${100 + half}\\)`));
    }
    assert.deepEqual(await toShape("task", 80, [300, 100]), [], "a task is drawn to its corners");
  });

  // openlore: scenario=ArrowsAcrossTheirOwnShapeAreErrors spec=bpmn-diagrams
  test("ArrowsAcrossTheirOwnShapeAreErrors: leaving by the far side or running along a side is named", async () => {
    const flow = (points: Array<[number, number]>) => issues(twoTasks([300, 100, 120, 80], [100, 300, 120, 80], points));
    assert.deepEqual(await flow([[300, 140], [160, 140], [160, 300]]), []);
    const across = await flow([[420, 140], [160, 140], [160, 300]]);
    assert.equal(across.length, 1);
    assert.equal(across[0].elementId, "F");
    assert.match(across[0].message, /across or along its source <A>.*left \(300, 140\)/);
    const gateway = (points: Array<[number, number]>) => issues(drawing({
      process: '<bpmn:exclusiveGateway id="A"/><bpmn:task id="B"/><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/>',
      shapes: { A: [300, 100, 50, 50], B: [100, 300, 120, 80] },
      edges: { F: points },
    }));
    assert.deepEqual(await gateway([[350, 125], [350, 340], [220, 340]]), [], "down past the empty corner of a diamond");
    assert.match((await gateway([[350, 125], [160, 125], [160, 300]]))[0].message, /across or along its source <A>/);
    const along = await flow([[360, 180], [360, 300], [100, 300]]);
    assert.equal(along.length, 1);
    assert.match(along[0].message, /across or along its target <B>.*right \(220, 340\)/);
  });
});

describe("checkBpmn meaning", () => {
  // openlore: scenario=UndeclaredPrefixesAreErrors spec=bpmn-diagrams
  test("UndeclaredPrefixesAreErrors: xsi used without its namespace is an error that gives the declaration", async () => {
    const good = decision({ yes: 'name="Yes"', no: 'name="No"', yesBody: condition("${paid}") });
    assert.deepEqual(await checkBpmn(good).then(({ issues, warnings }) => ({ issues, warnings })), { issues: [], warnings: [] });
    const bad = await issues(good.replace(/ xmlns:xsi="[^"]*"/, ""));
    assert.equal(bad.length, 1);
    assert.match(bad[0].message, /`xsi:` is used but never declared; add xmlns:xsi="http:\/\/www\.w3\.org\/2001\/XMLSchema-instance"/);
    // Text that only looks like a prefix: values, comments and CDATA.
    const quiet = good
      .replace('name="Yes"', 'name="a > b foo:bar=1"')
      .replace("${paid}", "<![CDATA[<zip:zap/>]]>")
      .replace("<bpmn:process", "<!-- <zip:zap/> \"it's --><?tool zip:zap?><bpmn:process");
    assert.deepEqual(await issues(quiet), []);
  });

  // openlore: scenario=MeaninglessDecisionsAreWarnings spec=bpmn-diagrams
  test("MeaninglessDecisionsAreWarnings: constant conditions warn, real ones do not", async () => {
    const warned = async (body: string) => (await checkBpmn(decision({ yes: 'name="Yes"', no: 'name="No"', yesBody: condition(body) }))).warnings;
    for (const body of ["true", "${true}", "#{ false }", "= TRUE"]) {
      const warnings = await warned(body);
      assert.deepEqual(warnings.map(({ elementId }) => elementId), ["Yes"], body);
      assert.match(warnings[0].message, /its condition is always/);
    }
    for (const body of ["${paid}", "${paid == true}", "trueColour"]) assert.deepEqual(await warned(body), [], body);
  });

  // openlore: scenario=MeaninglessDecisionsAreWarnings spec=bpmn-diagrams
  test("MeaninglessDecisionsAreWarnings: unnamed branches of a decision warn, defaults, parallel and nested ones are judged right", async () => {
    const warned = async (options: Parameters<typeof decision>[0]) => (await checkBpmn(decision(options))).warnings.map(({ elementId }) => elementId);
    assert.deepEqual(await warned({}), ["Yes", "No"]);
    assert.deepEqual(await warned({ yes: 'name="Yes"', no: 'name=" "' }), ["No"]);
    assert.deepEqual(await warned({ gateway: "inclusiveGateway" }), ["Yes", "No"]);
    assert.deepEqual(await warned({ yes: 'name="Yes"', attributes: 'default="No"' }), []);
    assert.deepEqual(await warned({ gateway: "parallelGateway" }), []);
    const nested = decision({}).replace(/(<bpmn:process id="P">)([\s\S]*)(<\/bpmn:process>)/, '$1<bpmn:subProcess id="S">$2</bpmn:subProcess>$3');
    assert.deepEqual((await checkBpmn(nested)).warnings.map(({ elementId }) => elementId), ["Yes", "No"]);
  });

  // openlore: scenario=MeaninglessDecisionsAreWarnings spec=bpmn-diagrams
  test("MeaninglessDecisionsAreWarnings: a report with only warnings still passes and lists them", async () => {
    const text = describeBpmnReport("d.bpmn", await checkBpmn(decision({})));
    assert.match(text, /^`d\.bpmn` has a valid BPMN 2\.0 structure/);
    assert.match(text, /\n2 warnings, to fix unless intended:\n- <Yes> leaves <G> without a name.*give its sequenceFlow a name attribute, for example name="Yes"/);
    assert.match(text, /does not check that the process itself is right/);
  });

  test("a long list of errors is cut, with the total kept", () => {
    const report = { issues: Array.from({ length: 45 }, (_, i) => ({ message: `defect ${i}` })), warnings: [], processes: 1, flowNodes: 0, sequenceFlows: 0, diagrams: 1 };
    const text = describeBpmnReport("d.bpmn", report, "![d](./d.bpmn)");
    assert.match(text, /not ready to show: 45 errors/);
    assert.match(text, /- defect 39\n- … and 5 more\n/);
    assert.ok(!text.includes("![d]"), "a file with errors is not offered for display");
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
    assert.match(textOf(result), /valid BPMN 2\.0 structure and can be drawn/);
  });

  // openlore: scenario=ACleanCheckGivesThePicture spec=bpmn-diagrams
  test("ACleanCheckGivesThePicture: the exact line to write, relative to the workspace and safe in Markdown", async () => {
    const folder = path.join(root, "my diagrams");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "order (v2).bpmn"), VALID);
    const line = "![order (v2)](./my%20diagrams/order%20%28v2%29.bpmn)";
    for (const target of [path.join("my diagrams", "order (v2).bpmn"), path.join(folder, "order (v2).bpmn")]) {
      const text = textOf(await run(target));
      assert.ok(text.includes(`write this line in your reply, as text: ${line}\n`), text);
      assert.match(text, /present_structure does not read BPMN/);
    }
  });

  // openlore: scenario=ACleanCheckGivesThePicture spec=bpmn-diagrams
  test("ACleanCheckGivesThePicture: no line where the reply could not draw it", async () => {
    writeFileSync(path.join(root, "clean.bpmn"), VALID);
    const elsewhere = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root], drawnInReply: false });
    const text = textOf(await elsewhere.execute("call", { path: "clean.bpmn" }, undefined, undefined, UNUSED_TOOL_CONTEXT));
    assert.match(text, /can be drawn/);
    assert.ok(!text.includes("!["));

    const other = realpathSync.native(mkdtempSync(path.join(tmpdir(), "pi-outpost-bpmn-other-")));
    try {
      writeFileSync(path.join(other, "far.bpmn"), VALID);
      const wide = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root, other] });
      const far = textOf(await wide.execute("call", { path: path.join(other, "far.bpmn") }, undefined, undefined, UNUSED_TOOL_CONTEXT));
      assert.match(far, /can be drawn/);
      assert.ok(!far.includes("!["), "the conversation only draws files of its workspace");
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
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
    assert.match(textOf(result), /valid BPMN 2\.0 structure and can be drawn/);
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
    assert.match(skill, /Both are tools, not shell commands/);
    assert.match(skill, /xmlns:xsi="http:\/\/www\.w3\.org\/2001\/XMLSchema-instance"/);
  });
});

/**
 * The reference models of https://github.com/bpmn-miwg/bpmn-miwg-test-suite, when
 * BPMN_MIWG_DIR names the `Reference` folder of a clone. They are not in this repository.
 */
const MIWG = process.env.BPMN_MIWG_DIR;
/** What is really wrong in them. Every other one passes. */
const MIWG_DEFECTS: Record<string, RegExp[]> = {
  "C.7.0.bpmn": [/^has no resolvable bpmnElement$/],
  "C.8.1.bpmn": [1, 2, 3].map(() => /unresolved reference <triso:unspecified> on bpmn:outMessageRef/),
};

describe("the MIWG reference models", { skip: MIWG === undefined && "BPMN_MIWG_DIR is not set" }, () => {
  for (const name of MIWG === undefined ? [] : readdirSync(MIWG).filter((each) => each.endsWith(".bpmn"))) {
    test(name, async () => {
      const found = (await issues(readFileSync(path.join(MIWG!, name), "utf8"))).map(({ message }) => message);
      const expected = MIWG_DEFECTS[name] ?? [];
      assert.equal(found.length, expected.length, found.join("\n"));
      expected.forEach((pattern, index) => assert.match(found[index]!, pattern));
    });
  }
});

describe("what other tools write is not a defect", () => {
  // openlore: scenario=DataIsDrawnByItsReference spec=bpmn-diagrams
  test("DataIsDrawnByItsReference: a data object needs no shape, its reference does", async () => {
    const process = '<bpmn:dataObjectReference id="R" dataObjectRef="O"/><bpmn:dataObject id="O"/>';
    assert.deepEqual(await issues(drawing({ process, shapes: { R: [100, 100, 36, 50] } })), []);
    assert.deepEqual(await issues(drawing({ process, shapes: {} })), [{ elementId: "R", message: "has no BPMNShape or BPMNEdge in a BPMNPlane" }]);
  });

  // openlore: scenario=AnotherEncodingIsReadOrSaid spec=bpmn-diagrams
  test("AnotherEncodingIsReadOrSaid: only characters lost in reading are an error", async () => {
    const latin = VALID.replace('encoding="UTF-8"', 'encoding="ISO-8859-1"');
    assert.notEqual(latin, VALID);
    assert.deepEqual(await issues(latin), []);
    const lost = Buffer.from(latin.replace("Review order", "Vérifier"), "latin1").toString("utf8");
    const [issue, ...others] = await issues(lost);
    assert.match(issue!.message, /not UTF-8.*save the file as UTF-8/);
    assert.deepEqual(others, []);
  });

  // openlore: scenario=ACalledProcessMayBeDrawnOrNot spec=bpmn-diagrams
  test("ACalledProcessMayBeDrawnOrNot: inside its expanded call activity, or nowhere", async () => {
    const root = '<bpmn:process id="Called"><bpmn:task id="Inner"/></bpmn:process>';
    const process = '<bpmn:callActivity id="Call" calledElement="Called"/>';
    const call = (isExpanded: boolean) => ({ box: [100, 100, 300, 200] as Box, attributes: `isExpanded="${isExpanded}"` });
    assert.deepEqual(await issues(drawing({ root, process, shapes: { Call: call(false) } })), []);
    assert.deepEqual(await issues(drawing({ root, process, shapes: { Call: call(true), Inner: [150, 150, 100, 80] } })), []);
    // Half in, or in an activity drawn closed, is one shape on another
    assert.match((await issues(drawing({ root, process, shapes: { Call: call(true), Inner: [350, 150, 100, 80] } })))[0]!.message, /overlaps/);
    assert.match((await issues(drawing({ root, process, shapes: { Call: call(false), Inner: [150, 150, 100, 80] } })))[0]!.message, /overlaps/);
    // And a process nothing calls has been forgotten
    assert.match((await issues(drawing({ root, process: '<bpmn:task id="A"/>', shapes: { A: [100, 100, 100, 80] } })))[0]!.message, /no BPMNShape/);
  });
});
