/**
 * diagram_arrange (diagram-arrange): what it repairs, when it moves shapes, and that it changes
 * nothing but the layout. draw.io files are those of real agent runs where there is one.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { arrangePage, type ArrangeOptions } from "@pi-outpost/shared/drawio/arrange";
import { patchDrawio, setAttribute } from "@pi-outpost/shared/drawio/patch";
import { arrangeBpmn } from "../src/bpmnArrange.ts";
import { checkBpmn } from "../src/bpmn.ts";
import { createBpmnCheckToolDefinition } from "../src/bpmnTool.ts";
import { createDiagramArrangeToolDefinition } from "../src/diagramArrangeTool.ts";
import { checkDrawio, inflatePage, readDrawio, type DrawioPage } from "../src/drawio.ts";
import { writeEnded, writeStarted } from "../src/pendingWrites.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { textOf, UNUSED_TOOL_CONTEXT } from "./toolContext.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const ADVICE = path.join(FIXTURES, "drawio-advice");
const REPO = path.join(import.meta.dirname, "..", "..");
const fixture = (name: string) => readFileSync(path.join(ADVICE, name), "utf8");

function arrange(xml: string, options?: ArrangeOptions) {
  const pages = readDrawio(xml).map((page) => arrangePage(page, options));
  return { pages, xml: patchDrawio(xml, new Map(pages.map(({ patch }, index) => [index, patch])), inflatePage) };
}
const defects = (xml: string) => checkDrawio(xml).issues.length;
const shapes = (page: DrawioPage) => page.cells.filter(({ vertex, geometry }) => vertex && geometry && !geometry.relative);
/** Everything about a page but where things are and how connectors run. */
const work = (page: DrawioPage) => page.cells.map(({ id, parent, vertex, edge, source, target, label, style, geometry }) => ({ id, parent, vertex, edge, source, target, label, style: vertex ? style : undefined, width: geometry?.width, height: geometry?.height }));

const page = (cells: string, name = "Page") => `<diagram name="${name}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
const box = (id: string, x: number, y: number, extra = "") => `<mxCell id="${id}" value="${id}" style="rounded=1;" vertex="1" parent="1"${extra}><mxGeometry x="${x}" y="${y}" width="120" height="60" as="geometry"/></mxCell>`;
const wire = (id: string, source: string, target: string, style = "") => `<mxCell id="${id}" style="${style}" edge="1" parent="1" source="${source}" target="${target}"><mxGeometry relative="1" as="geometry"/></mxCell>`;
const file = (...pages: string[]) => `<mxfile>${pages.join("")}</mxfile>`;

const HEAD = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const PROCESS = `<bpmn:process id="P">
    <bpmn:startEvent id="S" name="Cart validated"/>
    <bpmn:task id="Pay" name="Take payment"/>
    <bpmn:boundaryEvent id="Late" name="Too late" attachedToRef="Pay"/>
    <bpmn:exclusiveGateway id="G" name="Paid?" default="No"/>
    <bpmn:task id="Ship" name="Ship"/>
    <bpmn:task id="Ask" name="Ask for another card"/>
    <bpmn:exclusiveGateway id="H" name="Retry?"/>
    <bpmn:endEvent id="E1" name="Shipped"/>
    <bpmn:endEvent id="E2" name="Abandoned"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="Pay"/>
    <bpmn:sequenceFlow id="F2" sourceRef="Pay" targetRef="G"/>
    <bpmn:sequenceFlow id="Yes" name="Yes" sourceRef="G" targetRef="Ship"/>
    <bpmn:sequenceFlow id="No" name="No" sourceRef="G" targetRef="Ask"/>
    <bpmn:sequenceFlow id="F3" sourceRef="Ask" targetRef="H"/>
    <bpmn:sequenceFlow id="Loop" name="Yes" sourceRef="H" targetRef="Pay"/>
    <bpmn:sequenceFlow id="Stop" name="No" sourceRef="H" targetRef="E2"/>
    <bpmn:sequenceFlow id="F4" sourceRef="Ship" targetRef="E1"/>
    <bpmn:sequenceFlow id="F5" sourceRef="Late" targetRef="E2"/>
  </bpmn:process>`;
const ONLY_PROCESS = `<?xml version="1.0"?>\n<bpmn:definitions ${HEAD} id="D" targetNamespace="t">\n  ${PROCESS}\n</bpmn:definitions>\n`;

type Box = [x: number, y: number, width: number, height: number];
const bpmn = (process: string, boxes: Record<string, Box>, edges: Record<string, Array<[number, number]>>, { around = "", attributes = "", plane = "P" } = {}) =>
  `<bpmn:definitions ${HEAD} ${attributes} id="D" targetNamespace="t">${around}<bpmn:process id="P">${process}</bpmn:process><bpmndi:BPMNDiagram id="Dia"><bpmndi:BPMNPlane id="Pl" bpmnElement="${plane}">${
    Object.entries(boxes).map(([id, [x, y, width, height]]) => `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${width}" height="${height}"/></bpmndi:BPMNShape>`).join("")
  }${
    Object.entries(edges).map(([id, points]) => `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join("")}</bpmndi:BPMNEdge>`).join("")
  }</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;

const ids = (xml: string, kind: "Shape" | "Edge") => [...xml.matchAll(new RegExp(`<bpmndi:BPMN${kind}\\b[^>]*bpmnElement="([^"]+)"`, "g"))].map((match) => match[1]).sort();
const boundsOf = (xml: string, id: string): Box => {
  const match = new RegExp(`<bpmndi:BPMNShape\\b[^>]*bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"`).exec(xml);
  assert.ok(match, `${id} has a shape`);
  return match.slice(1, 5).map(Number) as Box;
};
const routeOf = (xml: string, id: string) => {
  const edge = new RegExp(`<bpmndi:BPMNEdge\\b[^>]*bpmnElement="${id}"[^>]*>([\\s\\S]*?)</bpmndi:BPMNEdge>`).exec(xml);
  assert.ok(edge, `${id} has an edge`);
  return [...edge[1]!.matchAll(/<di:waypoint x="([^"]+)" y="([^"]+)"/g)].map((match) => [Number(match[1]), Number(match[2])] as [number, number]);
};

/** The shapes an edge's horizontal and vertical stretches go through, ends excepted. */
function crossed(xml: string, edge: string, except: string[]): string[] {
  const route = routeOf(xml, edge);
  return ids(xml, "Shape").filter((id) => !except.includes(id!)).filter((id) => {
    const [x, y, width, height] = boundsOf(xml, id!);
    return route.slice(1).some(([bx, by], at) => {
      const [ax, ay] = route[at]!;
      assert.ok(ax === bx || ay === by, `${edge} runs along the axes`);
      return Math.max(ax, bx) > x && Math.min(ax, bx) < x + width && Math.max(ay, by) > y && Math.min(ay, by) < y + height;
    });
  }) as string[];
}

describe("arranging a draw.io page", () => {
  // openlore: scenario=OnlyTheLayoutChanges spec=diagram-arrange
  test("OnlyTheLayoutChanges: in every real file, cells keep their id, label, style, size and links", () => {
    let changed = 0;
    for (const folder of [ADVICE, path.join(FIXTURES, "drawio")]) {
      for (const name of readdirSync(folder).filter((entry) => entry.endsWith(".drawio"))) {
        const xml = readFileSync(path.join(folder, name), "utf8");
        for (const layout of ["auto", "flow"] as const) {
          const result = arrange(xml, { layout });
          if (result.xml !== xml) changed += 1;
          assert.deepEqual(readDrawio(result.xml).map(work), readDrawio(xml).map(work), `${name} ${layout}`);
          assert.ok(defects(result.xml) <= defects(xml), `${name} ${layout}`);
        }
      }
    }
    assert.ok(changed > 20, `${changed} files were arranged`);
  });

  // openlore: scenario=OnlyTheLayoutChanges spec=diagram-arrange
  test("OnlyTheLayoutChanges: ids reused between pages, wrapped cells, HTML labels and look-alike text survive", () => {
    const clean = page(`${box("a", 0, 0)}${box("b", 300, 0)}${wire("w", "a", "b")}<!-- a "kept" remark -->`, "Clean");
    const piled = page(
      `<UserObject id="a" label="&lt;b&gt;A&lt;/b&gt; style=&quot;x=1&quot;" link="https://example.com/?x=1&amp;y=2"><mxCell style='rounded=1;' vertex="1" parent="1"><mxGeometry x="10" y="10" width="120" height="60" as="geometry"><mxRectangle x="5" y="5" width="50" height="50" as="alternateBounds"/></mxGeometry></mxCell></UserObject>
       ${box("b", 20, 20)}${box("c", 30, 30)}
       <mxCell id="w" value=" y='9' " style="strokeColor=#ff0000;" edge="1" parent="1" source="a" target="b"><mxGeometry x="-0.2" relative="1" as="geometry"><Array as="points"><mxPoint x="1" y="2"/></Array><mxPoint x="3" y="4" as="offset"/></mxGeometry></mxCell>${wire("v", "b", "c")}`,
      "Piled",
    );
    const xml = file(clean, piled);
    const result = arrange(xml);
    assert.deepEqual(result.pages.map(({ stage }) => stage), ["unchanged", "flow"]);
    assert.ok(result.xml.startsWith(`<mxfile>${clean}`), "the page without defects keeps its exact text");
    assert.deepEqual(readDrawio(result.xml).map(work), readDrawio(xml).map(work));
    for (const kept of ['link="https://example.com/?x=1&amp;y=2"', 'as="alternateBounds"', `value=" y='9' "`, "strokeColor=#ff0000", "&lt;b&gt;A&lt;/b&gt;", 'as="offset"']) assert.ok(result.xml.includes(kept), kept);
    assert.equal(defects(result.xml), 0);
  });

  test("setAttribute sets the attribute, never text in another's value, and adds a missing one", () => {
    assert.equal(setAttribute(`<mxCell value=' style="a" ' style="b"/>`, "style", 'c"<'), `<mxCell value=' style="a" ' style="c&quot;&lt;"/>`);
    assert.equal(setAttribute("<mxGeometry />", "x", "5"), '<mxGeometry x="5"/>');
    assert.equal(setAttribute('<mxGeometry relative="1">', "x", "5"), '<mxGeometry relative="1" x="5">');
    assert.equal(setAttribute("<mxGeometry/>", "x", "5"), '<mxGeometry x="5"/>');
  });

  test("setAttribute takes time in proportion to the tag, whatever it holds", () => {
    const size = 400_000;
    const started = performance.now();
    for (const filler of ["!".repeat(size), " ".repeat(size), "! ".repeat(size / 2), "a=".repeat(size / 2), "/".repeat(size)]) {
      const tag = setAttribute(`<mxCell ${filler}>`, "style", "x");
      assert.ok(tag.startsWith("<mxCell") && / style="x"\/?>$/.test(tag.slice(-12)));
    }
    assert.ok(performance.now() - started < 2_000, `${performance.now() - started} ms`);
  });

  test("a compressed page is arranged and written back readable", () => {
    const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(page(`${box("a", 0, 0)}${box("b", 10, 10)}${wire("w", "a", "b")}`))![0];
    const xml = `<mxfile><diagram name="P">${deflateRawSync(encodeURIComponent(model)).toString("base64")}</diagram></mxfile>`;
    const result = arrange(xml);
    assert.equal(result.pages[0]!.stage, "flow");
    assert.deepEqual(readDrawio(result.xml).map(work), readDrawio(xml).map(work));
    assert.equal(defects(result.xml), 0);
  });

  // openlore: scenario=AGoodDiagramIsLeftAlone spec=diagram-arrange
  test("AGoodDiagramIsLeftAlone: a page without defects keeps its text", () => {
    const xml = fixture("luna-vehicule.drawio");
    assert.equal(defects(xml), 0);
    const result = arrange(xml);
    assert.equal(result.xml, xml);
    assert.equal(result.pages[0]!.stage, "unchanged");
  });

  // openlore: scenario=NothingWorseIsWritten spec=diagram-arrange
  test("NothingWorseIsWritten: defects nothing here can cure leave the page as it was, as errors do", () => {
    const outside = file(page(`<mxCell id="c" value="C" style="swimlane;" vertex="1" parent="1"><mxGeometry width="200" height="200" as="geometry"/></mxCell><mxCell id="in" value="in" vertex="1" parent="c"><mxGeometry x="150" y="50" width="120" height="60" as="geometry"/></mxCell>`));
    assert.equal(defects(outside), 1);
    assert.equal(arrange(outside).xml, outside);
    assert.match(arrange(outside).pages[0]!.refused!, /fewer than two shapes are connected/);

    const dangling = file(page(`${box("a", 0, 0)}${box("b", 10, 10)}${wire("w", "a", "gone")}`));
    assert.equal(arrange(dangling, { layout: "flow" }).xml, dangling);
    assert.match(arrange(dangling).pages[0]!.refused!, /errors to fix first/);
  });

  // openlore: scenario=ConnectorsAreRepairedInPlace spec=diagram-arrange
  test("ConnectorsAreRepairedInPlace: shapes stay in their order and almost in place", () => {
    for (const name of ["luna-reseau.drawio", "luna-services.drawio", "luna2-services.drawio", "codestral-commande.drawio"]) {
      const xml = fixture(name);
      assert.ok(defects(xml) > 0, name);
      const result = arrange(xml);
      assert.equal(result.pages[0]!.stage, "connectors", name);
      assert.equal(defects(result.xml), 0, name);
      const [before, now] = [shapes(readDrawio(xml)[0]!), shapes(readDrawio(result.xml)[0]!)];
      before.forEach((shape, at) => {
        const moved = Math.hypot(shape.geometry!.x - now[at]!.geometry!.x, shape.geometry!.y - now[at]!.geometry!.y);
        assert.ok(moved <= 40, `${name} ${shape.id} moved ${moved}`);
      });
    }
  });

  test("a connector drawn inside a container keeps its waypoints relative to it", () => {
    const lane = `<mxCell id="lane" value="Lane" style="swimlane;startSize=20;" vertex="1" parent="1"><mxGeometry x="1000" y="500" width="700" height="300" as="geometry"/></mxCell>`;
    const inside = (id: string, x: number, y: number) => box(id, x, y).replace('parent="1"', 'parent="lane"');
    const crossing = wire("w", "a", "b", "edgeStyle=orthogonalEdgeStyle;exitX=0;exitY=0.5;entryX=1;entryY=0.5;").replace('parent="1"', 'parent="lane"');
    const result = arrange(file(page(`${lane}${inside("a", 40, 60)}${inside("b", 400, 60)}${crossing}`)));
    assert.equal(result.pages[0]!.stage, "connectors");
    assert.equal(defects(result.xml), 0);
    const points = readDrawio(result.xml)[0]!.cells.find(({ id }) => id === "w")!.geometry!.points;
    assert.ok(points.every(({ x, y }) => x <= 700 && y <= 300), JSON.stringify(points));
  });

  // openlore: scenario=AMessIsLaidOutAgain spec=diagram-arrange
  test("AMessIsLaidOutAgain: real piles become flows without a defect", () => {
    for (const name of ["codestral-reseau.drawio", "codestral-services.drawio", "codestral-vehicule.drawio"]) {
      const result = arrange(fixture(name));
      assert.equal(result.pages[0]!.stage, "flow", name);
      assert.equal(defects(result.xml), 0, name);
    }
  });

  // openlore: scenario=AMessIsLaidOutAgain spec=diagram-arrange
  test("AMessIsLaidOutAgain: boxes all written at one place are spread, though the check takes them for badges", () => {
    const xml = file(page(`${["a", "b", "c", "d"].map((id) => box(id, 0, 0)).join("")}${wire("1w", "a", "b")}${wire("2w", "b", "c")}${wire("3w", "b", "d")}${wire("4w", "d", "b")}`));
    const result = arrange(xml);
    assert.equal(result.pages[0]!.stage, "flow");
    const placed = shapes(readDrawio(result.xml)[0]!).map(({ geometry }) => geometry!);
    for (const [at, a] of placed.entries()) {
      for (const b of placed.slice(at + 1)) assert.ok(a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y, "no two boxes meet");
    }
    assert.equal(defects(result.xml), 0);
  });

  // openlore: scenario=TheReadingDirectionIsKept spec=diagram-arrange
  test("TheReadingDirectionIsKept: a flow goes the way the page went, unless told otherwise", () => {
    const going = (dx: number, dy: number) => file(page(`${["a", "b", "c", "d"].map((id, at) => box(id, at * dx, at * dy)).join("")}${wire("1w", "a", "b")}${wire("2w", "b", "c")}${wire("3w", "c", "d")}${wire("4w", "a", "d")}`));
    assert.equal(arrange(going(10, 50), { layout: "flow" }).pages[0]!.direction, "down");
    assert.equal(arrange(going(100, 10), { layout: "flow" }).pages[0]!.direction, "right");
    const told = arrange(going(10, 50), { layout: "flow", direction: "right" });
    assert.equal(told.pages[0]!.direction, "right");
    const placed = new Map(shapes(readDrawio(told.xml)[0]!).map(({ id, geometry }) => [id, geometry!]));
    assert.ok(placed.get("b")!.x >= placed.get("a")!.x + 120 && placed.get("c")!.x >= placed.get("b")!.x + 120);
  });

  // openlore: scenario=UnsupportedStructuresAreNotLaidOut spec=diagram-arrange
  test("UnsupportedStructuresAreNotLaidOut: shapes on a zone that is not their container, or a loose connector end", () => {
    const zone = `<mxCell id="zone" value="Zone" vertex="1" parent="1"><mxGeometry x="-50" y="-50" width="600" height="400" as="geometry"/></mxCell>`;
    const pile = `${box("a", 0, 0)}${box("b", 60, 30)}${wire("w", "a", "b")}`;
    const zoned = arrange(file(page(zone + pile)), { layout: "flow" });
    assert.match(zoned.pages[0]!.refused!, /larger shape that is not their container/);
    const loose = `<mxCell id="l" edge="1" parent="1" source="a"><mxGeometry relative="1" as="geometry"><mxPoint x="900" y="900" as="targetPoint"/></mxGeometry></mxCell>`;
    const free = arrange(file(page(pile + loose)), { layout: "flow" });
    assert.match(free.pages[0]!.refused!, /an end that is on no shape/);
    for (const { pages } of [zoned, free]) assert.notEqual(pages[0]!.stage, "flow");
  });
});

describe("arranging a BPMN process", () => {
  // openlore: scenario=AProcessWithoutADiagramIsDrawn spec=diagram-arrange
  test("AProcessWithoutADiagramIsDrawn: decisions, a loop and a boundary event, either way, crossing no shape", async () => {
    for (const direction of ["right", "down"] as const) {
      const result = await arrangeBpmn(ONLY_PROCESS, { direction });
      assert.equal(result.stage, "flow");
      const report = await checkBpmn(result.xml);
      assert.deepEqual(report.issues, [], direction);
      assert.deepEqual(ids(result.xml, "Shape"), ["Ask", "E1", "E2", "G", "H", "Late", "Pay", "S", "Ship"]);
      assert.deepEqual(ids(result.xml, "Edge"), ["F1", "F2", "F3", "F4", "F5", "Loop", "No", "Stop", "Yes"]);
      const ends: Record<string, string[]> = { F1: ["S", "Pay"], F2: ["Pay", "G"], Yes: ["G", "Ship"], No: ["G", "Ask"], F3: ["Ask", "H"], Loop: ["H", "Pay"], Stop: ["H", "E2"], F4: ["Ship", "E1"], F5: ["Late", "Pay", "E2"] };
      for (const [edge, joined] of Object.entries(ends)) assert.deepEqual(crossed(result.xml, edge, [...joined, "Late"]), [], `${edge} ${direction}`);
      const [lateX, lateY] = boundsOf(result.xml, "Late");
      const [payX, payY, payWidth, payHeight] = boundsOf(result.xml, "Pay");
      assert.ok(lateX > payX && lateX + 36 < payX + payWidth && lateY < payY + payHeight && lateY + 36 > payY + payHeight, "the event sits on the task's edge");
    }
  });

  // openlore: scenario=AProcessWithoutADiagramIsDrawn spec=diagram-arrange
  test("AProcessWithoutADiagramIsDrawn: no defect in processes of any shape, loops on one step and attached events included", async () => {
    let seed = 7;
    const pick = (below: number) => (seed = (seed * 16807) % 2147483647) % below;
    const kinds = ["task", "exclusiveGateway", "intermediateCatchEvent"];
    for (let round = 0; round < 25; round++) {
      const count = 3 + pick(20);
      const steps = Array.from({ length: count }, (_, at) => `<bpmn:${kinds[pick(3)]} id="n${at}" name="Step ${at}"/>`).join("");
      const flows = Array.from({ length: count + pick(count) }, (_, at) => `<bpmn:sequenceFlow id="f${at}" ${pick(2) ? `name="x${at}"` : ""} sourceRef="${pick(8) ? `n${pick(count)}` : "event"}" targetRef="n${pick(count)}"/>`).join("");
      const xml = `<bpmn:definitions ${HEAD} id="D" targetNamespace="t"><bpmn:process id="P"><bpmn:task id="host"/>${steps}<bpmn:boundaryEvent id="event" attachedToRef="host"/><bpmn:sequenceFlow id="again" sourceRef="event" targetRef="host"/>${flows}</bpmn:process></bpmn:definitions>`;
      for (const direction of ["right", "down"] as const) {
        const result = await arrangeBpmn(xml, { direction });
        assert.deepEqual([result.stage, result.after], ["flow", 0], `${direction}: ${xml}`);
      }
    }
  });

  // openlore: scenario=TheProcessIsKeptToTheByte spec=diagram-arrange
  test("TheProcessIsKeptToTheByte: comments, vendor extensions and line endings outside the diagram", async () => {
    const before = `<?xml version="1.0"?>\r\n<bpmn:definitions ${HEAD} xmlns:acme="http://acme.example/x" id="D" targetNamespace="t">\r\n  <!-- <bpmndi:BPMNDiagram> is only named here -->\r\n  <bpmn:process id="P" acme:owner='me &amp; you'>\r\n    <bpmn:task  id="A" name="A &#233;"/><bpmn:task id="B"/>\r\n    <bpmn:extensionElements><acme:note  text="kept"><![CDATA[</bpmndi:BPMNDiagram>]]></acme:note></bpmn:extensionElements>\r\n    <bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/>\r\n  </bpmn:process>\r\n  `;
    const diagram = `<bpmndi:BPMNDiagram id="Dia"><bpmndi:BPMNPlane id="Pl" bpmnElement="P"><bpmndi:BPMNShape id="A_di" bpmnElement="A" acme:shade="blue"><dc:Bounds x="0" y="0" width="120" height="80"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="20" y="20" width="120" height="80"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`;
    const end = "\r\n</bpmn:definitions>\r\n<!-- end -->\r\n";
    const result = await arrangeBpmn(before + diagram + end);
    assert.equal(result.stage, "flow");
    assert.ok(result.xml.startsWith(before), "everything before the diagram");
    assert.ok(result.xml.endsWith(end), "everything after it");
    const written = result.xml.slice(before.length, -end.length);
    assert.match(written, /^<bpmndi:BPMNDiagram id="Dia">[\s\S]*<\/bpmndi:BPMNDiagram>$/);
    assert.ok(written.includes('acme:shade="blue"'), "a vendor's attribute on a shape is kept");
    assert.ok(!/[^\r]\n/.test(written), "in the file's own line endings");
    assert.deepEqual((await checkBpmn(result.xml)).issues, []);
  });

  test("a file without a diagram gains one just before its end, and nothing else", async () => {
    const result = await arrangeBpmn(ONLY_PROCESS);
    const at = result.xml.indexOf("  <bpmndi:BPMNDiagram");
    const end = result.xml.indexOf("</bpmndi:BPMNDiagram>\n") + "</bpmndi:BPMNDiagram>\n".length;
    assert.equal(result.xml.slice(0, at) + result.xml.slice(end), ONLY_PROCESS);
  });

  const TWO = '<bpmn:task id="A"/><bpmn:task id="B"/><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/>';

  // openlore: scenario=ConnectorsAreRepairedInPlace spec=diagram-arrange
  test("ConnectorsAreRepairedInPlace: a detached flow and a missing one are drawn, no shape moves", async () => {
    const boxes: Record<string, Box> = { A: [100, 100, 120, 80], B: [300, 100, 120, 80] };
    const broken: Array<Record<string, Array<[number, number]>>> = [{ F: [[260, 140], [300, 200]] }, {}];
    for (const edges of broken) {
      const result = await arrangeBpmn(bpmn(TWO, boxes, edges));
      assert.equal(result.stage, "connectors");
      assert.deepEqual([boundsOf(result.xml, "A"), boundsOf(result.xml, "B")], [boxes.A, boxes.B]);
      assert.deepEqual(routeOf(result.xml, "F"), [[220, 140], [300, 140]]);
    }
  });

  // openlore: scenario=AGoodDiagramIsLeftAlone spec=diagram-arrange
  test("AGoodDiagramIsLeftAlone: the skill's own example keeps its text", async () => {
    const example = readFileSync(path.join(REPO, "skills", "bpmn", "example.bpmn"), "utf8");
    const result = await arrangeBpmn(example);
    assert.equal(result.xml, example);
    assert.equal(result.stage, "unchanged");
  });

  // openlore: scenario=AMessIsLaidOutAgain spec=diagram-arrange
  test("AMessIsLaidOutAgain: a flow through a shape is a defect, though the check does not see it", async () => {
    const three = `${TWO}<bpmn:task id="C"/><bpmn:sequenceFlow id="G" sourceRef="B" targetRef="C"/><bpmn:sequenceFlow id="H" sourceRef="A" targetRef="C"/>`;
    const through = bpmn(three, { A: [100, 100, 120, 80], B: [300, 100, 120, 80], C: [500, 100, 120, 80] }, { F: [[220, 140], [300, 140]], G: [[420, 140], [500, 140]], H: [[220, 150], [500, 150]] });
    assert.deepEqual((await checkBpmn(through)).issues, []);
    const result = await arrangeBpmn(through);
    assert.equal(result.stage, "flow");
    assert.deepEqual([result.before, result.after], [1, 0]);
    assert.deepEqual(crossed(result.xml, "H", ["A", "C"]), []);
  });

  // openlore: scenario=TheReadingDirectionIsKept spec=diagram-arrange
  test("TheReadingDirectionIsKept: a process drawn downwards is laid out downwards", async () => {
    const result = await arrangeBpmn(bpmn(TWO, { A: [100, 100, 120, 80], B: [110, 150, 120, 80] }, {}));
    assert.deepEqual([result.stage, result.direction], ["flow", "down"]);
    assert.ok(boundsOf(result.xml, "B")[1] >= boundsOf(result.xml, "A")[1] + 80);
    const told = await arrangeBpmn(bpmn(TWO, { A: [100, 100, 120, 80], B: [110, 150, 120, 80] }, {}), { direction: "right" });
    assert.ok(boundsOf(told.xml, "B")[0] >= boundsOf(told.xml, "A")[0] + 120);
  });

  test("what an expanded sub-process shows moves with it, and a loop on one task is drawn", async () => {
    const process = `<bpmn:task id="A"/><bpmn:subProcess id="Sub"><bpmn:task id="In"/></bpmn:subProcess><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="Sub"/><bpmn:sequenceFlow id="Self" sourceRef="A" targetRef="A"/>`;
    const xml = bpmn(process, { A: [100, 100, 120, 80], Sub: [150, 120, 300, 200], In: [200, 180, 120, 80] }, {}).replace('bpmnElement="Sub"', 'bpmnElement="Sub" isExpanded="true"');
    const result = await arrangeBpmn(xml);
    assert.equal(result.stage, "flow");
    const [sub, inner] = [boundsOf(result.xml, "Sub"), boundsOf(result.xml, "In")];
    assert.notDeepEqual(sub, [150, 120, 300, 200]);
    assert.deepEqual([inner[0] - sub[0], inner[1] - sub[1]], [50, 60]);
    assert.ok(routeOf(result.xml, "Self").length >= 4);
    assert.deepEqual((await checkBpmn(result.xml)).issues, []);
  });

  // openlore: scenario=UnsupportedStructuresAreNotLaidOut spec=diagram-arrange
  test("UnsupportedStructuresAreNotLaidOut: pools, lanes and groups keep their shapes, and say so", async () => {
    const boxes: Record<string, Box> = { A: [100, 100, 120, 80], B: [300, 100, 120, 80] };
    const detached = { F: [[260, 140], [300, 200]] as Array<[number, number]> };
    const cases: Array<[RegExp, string]> = [
      [/pools/, bpmn(TWO, { Pool: [50, 50, 500, 200], ...boxes }, detached, { around: '<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="P"/></bpmn:collaboration>', plane: "C" })],
      [/lanes/, bpmn(`<bpmn:laneSet id="LS"><bpmn:lane id="L"><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>${TWO}`, { L: [50, 50, 500, 200], ...boxes }, detached)],
      [/groups/, bpmn(`${TWO}<bpmn:group id="Gr"/>`, { Gr: [50, 50, 500, 200], ...boxes }, detached)],
    ];
    for (const [why, xml] of cases) {
      assert.match((await arrangeBpmn(xml, { layout: "flow" })).refused!, why);
      const repaired = await arrangeBpmn(xml);
      assert.equal(repaired.stage, "connectors", String(why));
      assert.deepEqual([boundsOf(repaired.xml, "A"), boundsOf(repaired.xml, "B")], [boxes.A, boxes.B]);
    }
  });

  // openlore: scenario=NothingWorseIsWritten spec=diagram-arrange
  test("NothingWorseIsWritten: a process with errors of its own is left for the agent to fix", async () => {
    const broken = ONLY_PROCESS.replace('targetRef="Ship"', 'targetRef="Nowhere"');
    const result = await arrangeBpmn(broken, { layout: "flow" });
    assert.equal(result.xml, broken);
    assert.match(result.refused!, /errors in the process itself/);
  });
});

describe("diagram_arrange", () => {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "pi-outpost-arrange-")));
  const root = path.join(base, "project");
  mkdirSync(root);
  after(() => rmSync(base, { recursive: true, force: true }));
  const tool = createDiagramArrangeToolDefinition({ cwd: root, writableRoot: root });
  const run = (target: string, options: ArrangeOptions = {}, id = "call") => tool.execute(id, { path: target, ...options }, undefined, undefined, UNUSED_TOOL_CONTEXT);
  const at = (name: string) => path.join(root, name);
  const PILE = file(page(`${box("a", 0, 0)}${box("b", 30, 20)}${wire("w", "a", "b")}`));

  // openlore: scenario=TheAgentArrangesAndShows spec=diagram-arrange
  test("TheAgentArrangesAndShows: the report says what was done, what remains and how to show it", async () => {
    writeFileSync(at("pile.drawio"), PILE);
    const text = textOf(await run("pile.drawio"));
    assert.match(text, /^`pile\.drawio` was arranged:\n- page "Page": shapes placed again as a flow (?:downwards|to the right) \(\d+ defects? before, 0 now\)\n`pile\.drawio` is a valid draw\.io diagram with no defect found/);
    assert.ok(text.endsWith("write this line in your reply, as text: ![pile](./pile.drawio)"), text);
    assert.equal(defects(readFileSync(at("pile.drawio"), "utf8")), 0);

    writeFileSync(at("sale.bpmn"), ONLY_PROCESS);
    const drawn = textOf(await run("sale.bpmn"));
    assert.match(drawn, /shapes placed again as a flow to the right/);
    assert.match(drawn, /valid BPMN 2\.0 structure and can be drawn: 1 process, 9 flow nodes, 9 sequence flows/);
    assert.match(drawn, /!\[sale\]\(\.\/sale\.bpmn\)$/);
    const elsewhere = createDiagramArrangeToolDefinition({ cwd: root, writableRoot: root, drawnInReply: false });
    assert.ok(!textOf(await elsewhere.execute("c", { path: "sale.bpmn" }, undefined, undefined, UNUSED_TOOL_CONTEXT)).includes("!["));
  });

  // openlore: scenario=AGoodDiagramIsLeftAlone spec=diagram-arrange
  test("AGoodDiagramIsLeftAlone: the file is not written, and the report says so", async () => {
    writeFileSync(at("good.drawio"), fixture("luna-vehicule.drawio"));
    const text = textOf(await run("good.drawio"));
    assert.match(text, /^`good\.drawio` was not changed:\n- page "[^"]*": nothing to arrange/);
    assert.equal(readFileSync(at("good.drawio"), "utf8"), fixture("luna-vehicule.drawio"));
  });

  // openlore: scenario=TheToolStaysInTheWritableZone spec=diagram-arrange
  test("TheToolStaysInTheWritableZone: outside paths, links, other kinds, missing, large and unreadable files", async (t) => {
    const outside = path.join(base, "outside.drawio");
    writeFileSync(outside, PILE);
    await assert.rejects(() => run(outside), /outside the writable zone/);
    await assert.rejects(() => run(path.join("..", "outside.drawio")), /outside the writable zone/);
    const readOnly = createDiagramArrangeToolDefinition({ cwd: root, writableRoot: null });
    writeFileSync(at("ro.drawio"), PILE);
    await assert.rejects(() => readOnly.execute("c", { path: "ro.drawio" }, undefined, undefined, UNUSED_TOOL_CONTEXT), /read-only/);
    assert.equal(readFileSync(at("ro.drawio"), "utf8"), PILE);

    const refused = async (name: string, why: RegExp, from = tool) => {
      const result = await from.execute("c", { path: name }, undefined, undefined, UNUSED_TOOL_CONTEXT);
      assert.equal(result.isError, true, name);
      assert.match(textOf(result), why);
    };
    writeFileSync(at("page.html"), PILE);
    await refused("page.html", /takes a \.drawio or \.bpmn file/);
    await refused("missing.drawio", /No such file/);
    await refused("ro.drawio", /larger than/, createDiagramArrangeToolDefinition({ cwd: root, writableRoot: root, maxBytes: 20 }));
    writeFileSync(at("html.drawio"), "<html/>");
    await refused("html.drawio", /cannot be opened/);
    writeFileSync(at("html.bpmn"), "<html/>");
    await refused("html.bpmn", /cannot be opened/);
    const latin = Buffer.from(PILE.replace('value="a"', 'value="caf\u00e9"'), "latin1");
    writeFileSync(at("latin.drawio"), latin);
    await refused("latin.drawio", /not UTF-8/);
    assert.ok(readFileSync(at("latin.drawio")).equals(latin));

    try {
      symlinkSync(outside, at("link.drawio"));
      symlinkSync(at("page.html"), at("kind.drawio"));
    } catch {
      t.diagnostic("no symbolic links on this machine");
      return;
    }
    await assert.rejects(() => run("link.drawio"), /outside the writable zone/);
    await refused("kind.drawio", /another kind/);
    assert.equal(readFileSync(outside, "utf8"), PILE);
    assert.equal(readFileSync(at("page.html"), "utf8"), PILE);
  });

  // openlore: scenario=TheToolStaysInTheWritableZone spec=diagram-arrange
  test("TheToolStaysInTheWritableZone: a sandbox offers it only where writing is, and holds it to that zone", async () => {
    const writable = at("out");
    mkdirSync(writable);
    writeFileSync(at("above.drawio"), PILE);
    writeFileSync(path.join(writable, "in.drawio"), PILE);
    const sandbox = (allowWrite: boolean) => createSandboxedTools({ root, writableRoot: writable, allowWrite, allowBash: false, readExceptions: [] });
    assert.equal((await sandbox(false)).find(({ name }) => name === "diagram_arrange"), undefined);
    const confined = (await sandbox(true)).find(({ name }) => name === "diagram_arrange")!;
    const call = (target: string) => confined.execute("c", { path: target }, undefined, undefined, UNUSED_TOOL_CONTEXT);
    await assert.rejects(() => call("above.drawio"), /outside the sandbox/);
    assert.equal(readFileSync(at("above.drawio"), "utf8"), PILE);
    assert.match(textOf(await call(path.join("out", "in.drawio"))), /was arranged/);
  });

  // openlore: scenario=AWriteInTheSameMessageLandsFirst spec=diagram-arrange
  test("AWriteInTheSameMessageLandsFirst: it waits for earlier writes, not for itself, and a check waits for it", async () => {
    writeFileSync(at("race.bpmn"), "<html/>");
    writeStarted("write", at("race.bpmn"));
    writeStarted("first", at("race.bpmn"));
    writeStarted("second", at("race.bpmn"));
    const order: string[] = [];
    const started = Date.now();
    const finish = (id: string) => (result: Awaited<ReturnType<typeof run>>) => {
      order.push(id);
      writeEnded(id);
      return result;
    };
    const second = run("race.bpmn", {}, "second").then(finish("second"));
    const first = run("race.bpmn", {}, "first").then(finish("first"));
    const check = createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root] }).execute("check", { path: "race.bpmn" }, undefined, undefined, UNUSED_TOOL_CONTEXT).then(finish("check"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(order, [], "everything waits for the write");
    writeFileSync(at("race.bpmn"), ONLY_PROCESS);
    writeEnded("write");
    assert.match(textOf(await first), /was arranged/);
    assert.match(textOf(await second), /was not changed/);
    assert.match(textOf(await check), /can be drawn/);
    assert.deepEqual(order, ["first", "second", "check"]);
    assert.ok(Date.now() - started < 10_000, "no call waited for itself until the timeout");
  });

  // openlore: scenario=TheAgentArrangesAndShows spec=diagram-arrange
  test("TheAgentArrangesAndShows: both skills put it in the loop", () => {
    for (const name of ["drawio", "bpmn"]) {
      const skill = readFileSync(path.join(REPO, "skills", name, "SKILL.md"), "utf8");
      assert.match(skill, /^3\. Run `diagram_arrange` on/m, name);
      assert.match(skill, /^\d\. Show it in your reply, as a picture of the file/m, name);
    }
  });
});
