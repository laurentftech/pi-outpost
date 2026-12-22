/**
 * The editor with the real `bpmn-js`, in a jsdom given the few SVG methods the library draws with.
 * What needs a laid-out page — dragging, menus in place, colours — is in `e2e/bpmn-editor.spec.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Modeler from "bpmn-js/lib/Modeler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BpmnEditor, { type BpmnEditorHandle } from "./BpmnEditor";
import type { TouchUpState } from "./touchUp";
import { ThemeContext } from "../theme/ThemeContext";

vi.mock("../util/bpmnStyles", () => ({ adoptBpmnStyles: vi.fn(), bpmnGround: (theme: string) => `ground-${theme}` }));

const EXAMPLE = readFileSync(path.join(import.meta.dirname, "../../../skills/bpmn/example.bpmn"), "utf8").replace(/\r\n/g, "\n");
const ORDER = EXAMPLE
  .replace("<bpmn:process", "<!-- the process -->\n  <bpmn:process")
  .replace(/<di:waypoint x="360" y="178" \/>\s*<di:waypoint x="460" y="178" \/>/, '<di:waypoint x="360" y="178" /><di:waypoint x="400" y="178" /><di:waypoint x="400" y="110" /><di:waypoint x="430" y="110" /><di:waypoint x="430" y="178" /><di:waypoint x="460" y="178" />');

/** The services a test drives in place of the mouse. */
interface Services {
  modeling: { moveElements(elements: unknown[], delta: { x: number; y: number }): void; updateProperties(element: unknown, properties: object): void; removeElements(elements: unknown[]): void };
  moddle: { fromXML(xml: string): Promise<{ warnings: { message: string }[] }> };
  bpmnReplace: { replaceElement(element: unknown, target: { type: string }): { id: string } };
  elementFactory: { createShape(properties: { type: string }): unknown };
  autoPlace: { append(source: unknown, shape: unknown): { id: string } };
  elementRegistry: { get(id: string): { waypoints: unknown[]; x: number }; filter(keep: (element: { type: string; hidden?: boolean }) => boolean): unknown[] };
  selection: { select(element: unknown): void; get(): { id: string }[] };
  directEditing: { activate(element: unknown): void; isActive(): boolean };
  popupMenu: { open(element: unknown, provider: string, position: object, options: object): void; isOpen(): boolean; _ensureVisible(menu: HTMLElement, asked: { x: number; y: number }): { x: number; y: number } };
  searchPad: { isOpen(): boolean };
  hoverFix: { _findTargetGfx(event: Event): Element | null | undefined };
  canvas: { viewbox(): { x: number; scale: number } };
}

const matrix = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: matrix, multiply: matrix, translate: matrix, scale: matrix });
const transform = () => ({ type: 1, matrix: matrix(), setMatrix() {}, setTranslate() {}, setRotate() {}, setScale() {} });

/** Every modeler made, so a test reaches the one the editor holds. */
let made: Modeler[];
const service = <K extends keyof Services>(name: K) => made.at(-1)!.get<Services[K]>(name);

beforeEach(() => {
  made = [];
  const importXML = Modeler.prototype.importXML;
  vi.spyOn(Modeler.prototype, "importXML").mockImplementation(function (this: Modeler, ...args) {
    made.push(this);
    return importXML.apply(this, args);
  });
  const list = { numberOfItems: 0, clear() {}, appendItem: (item: unknown) => item, consolidate: () => null, getItem: transform, createSVGTransformFromMatrix: transform };
  Object.defineProperties(SVGElement.prototype, {
    transform: { configurable: true, get: () => ({ baseVal: list }) },
    getBBox: { configurable: true, value: () => ({ x: 100, y: 100, width: 400, height: 200 }) },
    getCTM: { configurable: true, value: matrix },
    getScreenCTM: { configurable: true, value: matrix },
    createSVGMatrix: { configurable: true, value: matrix },
    createSVGTransform: { configurable: true, value: transform },
    createSVGTransformFromMatrix: { configurable: true, value: transform },
    getTotalLength: { configurable: true, value: () => 100 },
    getPointAtLength: { configurable: true, value: () => ({ x: 0, y: 0 }) },
    createSVGPoint: { configurable: true, value: () => ({ x: 0, y: 0, matrixTransform: () => ({ x: 0, y: 0 }) }) },
    getComputedTextLength: { configurable: true, value: () => 40 },
  });
  vi.stubGlobal("SVGMatrix", class {});
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  for (const name of ["transform", "getBBox", "getCTM", "getScreenCTM", "createSVGMatrix", "createSVGTransform", "createSVGTransformFromMatrix", "createSVGPoint", "getTotalLength", "getPointAtLength", "getComputedTextLength"]) {
    Reflect.deleteProperty(SVGElement.prototype, name);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(xml = ORDER, container?: HTMLElement) {
  const ref = createRef<BpmnEditorHandle>();
  const onRendered = vi.fn<(failure: string | null) => void>();
  const onWarnings = vi.fn<(warnings: string[]) => void>();
  const onChange = vi.fn<(state: TouchUpState) => void>();
  const view = render(
    <ThemeContext.Provider value="light"><BpmnEditor ref={ref} xml={xml} onRendered={onRendered} onWarnings={onWarnings} onChange={onChange} /></ThemeContext.Provider>,
    container ? { container } : undefined,
  );
  await waitFor(() => expect(onRendered).toHaveBeenCalled());
  return { ref, handle: ref.current!, onRendered, onWarnings, view, state: () => onChange.mock.lastCall![0] };
}

const element = (id: string) => service("elementRegistry").get(id);
const move = (id: string, x = 10) => act(() => service("modeling").moveElements([element(id)], { x, y: 0 }));

describe("BpmnEditor", () => {
  it("saves what moved in the file's own text, and is dirty until that save is on disk", async () => {
    const { handle, onRendered, state } = await open();
    expect(onRendered).toHaveBeenLastCalledWith(null);
    expect(state()).toMatchObject({ dirty: false, canUndo: false });
    move("Task_Review");
    expect(state()).toMatchObject({ dirty: true, canUndo: true, canRedo: false });
    const { xml, lost } = await handle.save();
    expect(lost).toBe(false);
    expect(xml).toContain("<!-- the process -->");
    expect(xml).toContain('<dc:Bounds x="250" y="140" width="120" height="80" />');
    expect(state().dirty).toBe(true);
    act(() => handle.markClean());
    expect(state().dirty).toBe(false);
    act(() => handle.undo());
    expect(state()).toMatchObject({ dirty: true, canRedo: true });
    // Another edit in the place of the one saved is not the one saved
    move("Task_Review", 30);
    expect(state().dirty).toBe(true);
    act(() => handle.undo());
    act(() => handle.redo());
    expect(element("Task_Review").x).toBe(270);
  });

  it("writes the file anew, and says its comments are lost, when its text cannot be kept", async () => {
    // A document type declaration is not something the text can be merged around
    const { handle } = await open(ORDER.replace(/(<\?xml[^>]*\?>)/, "$1\n<!DOCTYPE definitions>"));
    move("Task_Review");
    const { xml, lost } = await handle.save();
    expect(lost).toBe(true);
    expect(xml).not.toContain("<!--");
    expect(xml).toContain('x="250" y="140"');
  });

  it("removes bends in one change, and has none left to remove", async () => {
    const { handle, state } = await open();
    expect(state().bends).toBe(4);
    act(() => handle.removeBends());
    expect(element("Flow_Done").waypoints).toHaveLength(2);
    expect(state().bends).toBe(0);
    act(() => handle.undo());
    expect(element("Flow_Done").waypoints).toHaveLength(6);
    // Only those of the selected arrow
    act(() => service("selection").select(element("Flow_Review")));
    expect(state().bends).toBe(0);
  });

  it("starts an empty file from a start event", async () => {
    const { handle, state } = await open(" \n");
    expect(element("StartEvent_1")).toBeDefined();
    expect(state().dirty).toBe(false);
    expect((await handle.save()).xml).toContain('<bpmn:startEvent id="StartEvent_1" />');
    expect((await handle.saveSVG()).svg).toContain("<svg");
  });

  it("says why a file cannot be drawn, and then has nothing to save or cancel", async () => {
    const { handle, onRendered } = await open("<html/>");
    expect(onRendered.mock.lastCall![0]).toMatch(/parse|definitions/i);
    await expect(handle.save()).rejects.toThrow("not drawn");
    expect(handle.cancelGesture()).toBe(false);
    act(() => { handle.markClean(); handle.removeBends(); });
  });

  it("ALinkedStepIsSelectedInATouchUp: the step a link led to is the one to edit", async () => {
    const onStep = vi.fn();
    for (const [step, missing] of [["Task_Review", false], ["Task_Gone", true]] as const) {
      const onRendered = vi.fn();
      const view = render(<BpmnEditor xml={ORDER} step={step} onStep={onStep} onRendered={onRendered} onChange={vi.fn()} />);
      await waitFor(() => expect(onRendered).toHaveBeenCalledWith(null));
      expect(onStep).toHaveBeenLastCalledWith(missing);
      expect(service("selection").get().map(({ id }) => id)).toEqual(missing ? [] : ["Task_Review"]);
      view.unmount();
    }
  });

  it("UnreadPartsAreSaidAndKept: edits a file that refers to something it does not hold, and keeps that reference", async () => {
    const withUnknown = ORDER.replace('<bpmn:task id="Task_Review"', '<bpmn:receiveTask id="Task_Wait" messageRef="Nowhere" />\n    <bpmn:task id="Task_Review"');
    const { handle, onRendered, onWarnings } = await open(withUnknown);
    expect(onWarnings).toHaveBeenLastCalledWith([expect.stringContaining("Nowhere")]);
    expect(onRendered).toHaveBeenLastCalledWith(null);
    move("Task_Review");
    expect((await handle.save()).xml).toContain('<bpmn:receiveTask id="Task_Wait" messageRef="Nowhere" />');
  });

  it("says when a save drops what could not be read", async () => {
    const { handle } = await open(ORDER
      .replace('<bpmn:task id="Task_Review"', '<bpmn:receiveTask id="Task_Wait" messageRef="Nowhere" />\n    <bpmn:task id="Task_Review"')
      .replace(/(<\?xml[^>]*\?>)/, "$1\n<!DOCTYPE definitions>"));
    move("Task_Review");
    expect((await handle.save()).lost).toBe(true);
  });

  it("writes a field of the details when it is left, and counts it as unsaved before that", async () => {
    const { handle, state } = await open(ORDER.replace(' name="Order received"', ""));
    act(() => service("selection").select(element("Task_Review")));
    fireEvent.click(screen.getByRole("button", { name: /Details · task/ }));
    const field = screen.getByLabelText("Documentation");
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "By the buyer" } });
    expect(state()).toMatchObject({ dirty: true, canUndo: false });
    let xml = "";
    await act(async () => { xml = (await handle.save()).xml; });
    expect(xml).toContain("<bpmn:documentation>By the buyer</bpmn:documentation>");
    act(() => handle.undo());
    expect(screen.getByLabelText("Documentation")).toHaveValue("");
    // Several shapes have no details in common
    act(() => service("selection").select([element("Task_Review"), element("Start_Order")]));
    expect(screen.queryByTestId("bpmn-details")).toBeNull();
    act(() => service("selection").select(null));
    const name = screen.getByLabelText("Process name");
    act(() => name.focus());
    fireEvent.change(name, { target: { value: "Review" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect((await handle.save()).xml).toContain('<bpmn:process id="Process_Order" name="Review"');
  });

  it("ends one thing at a time: a field, a menu, the search, a name being typed", async () => {
    const { handle } = await open();
    expect(handle.cancelGesture()).toBe(false);
    // Drawn is said just before the details are: they come with the next render.
    fireEvent.click(await screen.findByRole("button", { name: /Details/ }));
    act(() => screen.getByLabelText("Documentation").focus());
    act(() => expect(handle.cancelGesture()).toBe(true));
    expect(screen.getByLabelText("Documentation")).not.toHaveFocus();

    act(() => service("popupMenu").open(element("Task_Review"), "bpmn-replace", { x: 10, y: 10 }, {}));
    act(() => expect(handle.cancelGesture()).toBe(true));
    expect(service("popupMenu").isOpen()).toBe(false);

    act(() => service("directEditing").activate(element("Task_Review")));
    act(() => expect(handle.cancelGesture()).toBe(true));
    expect(service("directEditing").isActive()).toBe(false);

    fireEvent.keyDown(document.body, { key: "f", ctrlKey: true });
    expect(service("searchPad").isOpen()).toBe(true);
    act(() => expect(handle.cancelGesture()).toBe(true));
    expect(service("searchPad").isOpen()).toBe(false);
    expect(handle.cancelGesture()).toBe(false);
  });

  it("leaves Ctrl+F to a field elsewhere, and to everyone once it is gone", async () => {
    const { view } = await open();
    const composer = document.body.appendChild(document.createElement("textarea"));
    expect(fireEvent.keyDown(composer, { key: "f", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "f" })).toBe(true);
    expect(service("searchPad").isOpen()).toBe(false);
    composer.remove();
    view.unmount();
    expect(fireEvent.keyDown(document.body, { key: "f", ctrlKey: true })).toBe(true);
  });

  it("keeps a menu over the drawing", async () => {
    await open();
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    const menu = document.createElement("div");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this === menu ? rect(0, 0, 300, 370) : rect(200, 100, 600, 400);
    });
    const place = (x: number, y: number) => service("popupMenu")._ensureVisible(menu, { x, y });
    expect(place(300, 110)).toEqual({ x: 300, y: 110 });
    expect(place(700, 480)).toEqual({ x: 492, y: 122 });
    expect(place(0, 0)).toEqual({ x: 208, y: 108 });
    expect(menu.style.maxHeight).toBe("384px");
  });

  it("finds what is under the pointer inside a shadow root, and keeps a menu clicked in open", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = host.attachShadow({ mode: "open" });
    const { view } = await open(ORDER, root.appendChild(document.createElement("div")));
    const shape = root.querySelector(".djs-element")!;
    root.elementFromPoint = () => shape.firstElementChild;
    expect(service("hoverFix")._findTargetGfx(new MouseEvent("mousemove"))).toBe(shape);
    expect(service("hoverFix")._findTargetGfx(new Event("touchmove"))).toBeUndefined();

    act(() => service("popupMenu").open(element("Task_Review"), "bpmn-replace", { x: 10, y: 10 }, {}));
    // The menu listens to clicks once it has been painted
    const listening = vi.spyOn(document.body, "addEventListener");
    await waitFor(() => expect(listening).toHaveBeenCalledWith("click", expect.any(Function), true));
    const title = root.querySelector(".djs-popup input, .djs-popup")!;
    act(() => { title.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })); });
    expect(service("popupMenu").isOpen()).toBe(true);
    act(() => { document.body.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(service("popupMenu").isOpen()).toBe(false);
    view.unmount();
    host.remove();
  });
});

/**
 * What other tools write and the editor does not: a namespace under two prefixes, no marker on a
 * gateway, no diagram for a collapsed sub-process, an extension, steps in an order of their own.
 */
const FOREIGN = `<?xml version="1.0" encoding="ISO-8859-1" standalone="yes"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
             xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:v="http://example.org/vendor" id="D" targetNamespace="t">
   <process id="P">
      <task completionQuantity="1" id="A" name="First">
         <extensionElements>
            <v:meta key="colour" value="a &gt; b"></v:meta>
         </extensionElements>
         <outgoing>F1</outgoing>
      </task>
      <exclusiveGateway id="G"><incoming>F1</incoming><outgoing>F2</outgoing></exclusiveGateway>
      <task id="B" name="Second"><extensionElements><v:meta key="b"/></extensionElements><incoming>F2</incoming></task>
      <subProcess id="S" name="Closed"><task id="Inside"/></subProcess>
      <task id="C" name="Third"/>
      <sequenceFlow id="F1" sourceRef="A" targetRef="G"/>
      <sequenceFlow id="F2" sourceRef="G" targetRef="B"/>
   </process>
   <bpmndi:BPMNDiagram id="Dia">
      <bpmndi:BPMNPlane id="Pl" bpmnElement="P">
         <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="100.0" y="100.0" width="100.0" height="80.0"/></bpmndi:BPMNShape>
         <bpmndi:BPMNShape id="G_di" bpmnElement="G"><dc:Bounds x="260.0" y="115.0" width="50.0" height="50.0"/></bpmndi:BPMNShape>
         <bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="370.0" y="100.0" width="100.0" height="80.0"/></bpmndi:BPMNShape>
         <bpmndi:BPMNShape id="S_di" bpmnElement="S" isExpanded="false"><dc:Bounds x="100.0" y="260.0" width="100.0" height="80.0"/></bpmndi:BPMNShape>
         <bpmndi:BPMNShape id="C_di" bpmnElement="C"><dc:Bounds x="370.0" y="260.0" width="100.0" height="80.0"/></bpmndi:BPMNShape>
         <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="200.0" y="140.0"/><di:waypoint x="260.0" y="140.0"/></bpmndi:BPMNEdge>
         <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="310.0" y="140.0"/><di:waypoint x="370.0" y="140.0"/></bpmndi:BPMNEdge>
      </bpmndi:BPMNPlane>
   </bpmndi:BPMNDiagram>
</definitions>
`;

/** The reference models of the BPMN MIWG: their README says where they come from. */
const MIWG = path.join(import.meta.dirname, "../../../server/test/fixtures/bpmn-miwg");
const FILES: [name: string, text: string][] = [
  ["a file with their habits", FOREIGN],
  ...readdirSync(MIWG).filter((name) => name.endsWith(".bpmn")).map((name): [string, string] => [name, readFileSync(path.join(MIWG, name), "utf8")]),
];

// openlore: scenario=DiagramsOfOtherToolsAreEdited spec=bpmn-diagrams
describe("DiagramsOfOtherToolsAreEdited", () => {
  it("has every reference model", () => expect(FILES).toHaveLength(23));

  it.each(FILES)("%s: a shape moved changes its drawing alone", async (_name, original) => {
    const { handle, onRendered } = await open(original);
    expect(onRendered).toHaveBeenLastCalledWith(null);
    const shape = service("elementRegistry").filter(({ type, hidden }) => /Task$/.test(type) && !hidden)[0]!;
    act(() => service("modeling").moveElements([shape], { x: 0, y: 10 }));
    const { xml, lost } = await handle.save();
    expect(lost).toBe(false);
    expect(xml).not.toBe(original);
    const model = (text: string) => text.slice(0, text.search(/<(\w+:)?BPMNDiagram\b/));
    expect(model(xml)).toBe(model(original));
    const lines = (text: string) => text.split("\n");
    for (const [from, to] of [[original, xml], [xml, original]] as const) {
      const held = new Set(lines(to));
      for (const line of lines(from).filter((each) => !held.has(each))) expect(line).toMatch(/Bounds|waypoint|BPMNLabel/);
    }
  }, 30_000);

  it.each(FILES)("%s: steps renamed, changed, added and deleted leave the rest of the file", async (_name, original) => {
    const { handle, view } = await open(original);
    const tasks = () => service("elementRegistry").filter(({ type, hidden }) => /Task$/.test(type) && !hidden) as { id: string }[];
    const [first, second, third] = tasks();
    act(() => {
      service("modeling").updateProperties(first, { name: "Vérifié & signé" });
      const added = service("autoPlace").append(first, service("elementFactory").createShape({ type: "bpmn:UserTask" }));
      service("modeling").updateProperties(added, { name: "Added" });
      if (second) service("bpmnReplace").replaceElement(second, { type: "bpmn:ScriptTask" });
      if (third) service("modeling").removeElements([third]);
    });
    const { xml, lost } = await handle.save();
    expect(lost).toBe(false);
    expect(xml).toContain('name="Vérifié &amp; signé"');
    // In the file's own text, where everything still there keeps its extensions
    expect(xml.slice(0, 300)).toBe(original.replace("ISO-8859-1", "UTF-8").slice(0, 300));
    const extensions = (text: string) => new Map([...new DOMParser().parseFromString(text, "application/xml").querySelectorAll("[id]")]
      .map((each) => [each.id, [...each.children].find(({ localName }) => localName === "extensionElements")?.outerHTML]));
    const kept = extensions(xml);
    // A step whose type changed is written anew, laid out the editor's way
    const changed = new Set([...new DOMParser().parseFromString(original, "application/xml").querySelectorAll(`[id="${second?.id}"] [id]`)].map(({ id }) => id));
    const unspaced = (text: string | undefined) => text?.replace(/>\s+</g, "><");
    for (const [id, held] of extensions(original)) {
      if (held !== undefined && kept.has(id) && id !== second?.id) {
        if (changed.has(id)) expect(unspaced(kept.get(id)), id).toBe(unspaced(held));
        else expect(kept.get(id), id).toBe(held);
      }
    }
    view.unmount();
    const again = await open(xml);
    expect(again.onRendered).toHaveBeenLastCalledWith(null);
    const named = service("elementRegistry").filter((each) => (each as unknown as { businessObject?: { name?: string } }).businessObject?.name === "Added");
    expect(named).toHaveLength(1);
    expect(service("elementRegistry").get(first!.id)).toBeDefined();
    if (third) expect(service("elementRegistry").get(third.id)).toBeUndefined();
  }, 30_000);
});

/** A step with an input and an output, each tied to a drawn data object. */
const WITH_DATA = FOREIGN
  .replace('<v:meta key="b"/></extensionElements><incoming>F2</incoming></task>', `<v:meta key="b"/></extensionElements><incoming>F2</incoming>
         <ioSpecification id="Io"><dataInput id="In" name="form"/><dataOutput id="Out"/><inputSet id="Is"><dataInputRefs>In</dataInputRefs></inputSet><outputSet id="Os"><dataOutputRefs>Out</dataOutputRefs></outputSet></ioSpecification>
         <dataInputAssociation id="Reads"><sourceRef>Ref</sourceRef><targetRef>In</targetRef></dataInputAssociation>
         <dataOutputAssociation id="Writes"><sourceRef>Out</sourceRef><targetRef>Ref</targetRef></dataOutputAssociation>
      </task>
      <dataObject id="Data"/><dataObjectReference id="Ref" dataObjectRef="Data"/>`)
  .replace('<bpmndi:BPMNEdge id="F1_di"', `<bpmndi:BPMNShape id="Ref_di" bpmnElement="Ref"><dc:Bounds x="600" y="100" width="36" height="50"/></bpmndi:BPMNShape>
         <bpmndi:BPMNEdge id="Reads_di" bpmnElement="Reads"><di:waypoint x="600" y="110"/><di:waypoint x="470" y="110"/></bpmndi:BPMNEdge>
         <bpmndi:BPMNEdge id="Writes_di" bpmnElement="Writes"><di:waypoint x="470" y="130"/><di:waypoint x="600" y="130"/></bpmndi:BPMNEdge>
         <bpmndi:BPMNEdge id="F1_di"`);

// openlore: scenario=AStepKeepsItsDataWhenItsTypeChanges spec=bpmn-diagrams
describe("AStepKeepsItsDataWhenItsTypeChanges", () => {
  const unread = async (xml: string) => (await service("moddle").fromXML(xml)).warnings.map(({ message }) => message);
  const retype = (id: string, type: string) => act(() => void service("bpmnReplace").replaceElement(element(id), { type }));

  it("its inputs and outputs keep their ids, and undoing gives the file back", async () => {
    const { handle } = await open(WITH_DATA);
    const untouched = (await handle.save()).xml;
    retype("B", "bpmn:ScriptTask");
    const { xml, lost } = await handle.save();
    expect(lost).toBe(false);
    expect(xml).toContain('<scriptTask id="B"');
    const step = new DOMParser().parseFromString(xml, "application/xml").getElementById("B")!;
    const text = (parent: string, name: string) => step.querySelector(`${parent} > ${name}`)?.textContent;
    expect([...step.querySelectorAll("ioSpecification > *")].map(({ id }) => id)).toEqual(["In", "Out", "Is", "Os"]);
    expect(text("inputSet", "dataInputRefs")).toBe("In");
    expect(text("outputSet", "dataOutputRefs")).toBe("Out");
    expect(text("dataInputAssociation", "targetRef")).toBe("In");
    expect(text("dataOutputAssociation", "sourceRef")).toBe("Out");
    expect(xml).not.toContain("placeholder");
    act(() => handle.undo());
    expect((await handle.save()).xml).toBe(untouched);
  });

  it("gives a step that had none an input, as the library does", async () => {
    const { handle } = await open(WITH_DATA.replace("<targetRef>In</targetRef>", ""));
    retype("B", "bpmn:UserTask");
    expect((await handle.save()).xml).toContain('name="__targetRef_placeholder"');
  });

  it.each(FILES)("%s: no step loses what it refers to", async (_name, original) => {
    const steps = /^bpmn:(\w*Task|CallActivity)$/;
    const { handle } = await open(original);
    const known = new Set(await unread(original));
    const ids = (service("elementRegistry").filter(({ type, hidden }) => steps.test(type) && !hidden) as { id: string; type: string }[]).map(({ id, type }) => ({ id, type }));
    for (const { id, type } of ids) retype(id, type === "bpmn:ScriptTask" ? "bpmn:UserTask" : "bpmn:ScriptTask");
    const { xml, lost } = await handle.save();
    expect(lost).toBe(false);
    expect((await unread(xml)).filter((message) => !known.has(message))).toEqual([]);
  }, 30_000);
});

// openlore: scenario=AProcessBesideAPoolIsEdited spec=bpmn-diagrams
it("AProcessBesideAPoolIsEdited: a step of a process that has no pool changes type and gets a successor", async () => {
  const { handle } = await open(FILES.find(([name]) => name === "A.4.0.bpmn")![1]);
  const id = "_1c347d0d-750b-4c09-980d-6877caae409b";
  let added = { id: "" };
  act(() => {
    service("bpmnReplace").replaceElement(element(id), { type: "bpmn:UserTask" });
    added = service("autoPlace").append(element(id), service("elementFactory").createShape({ type: "bpmn:UserTask" }));
  });
  const { xml, lost } = await handle.save();
  expect(lost).toBe(false);
  const file = new DOMParser().parseFromString(xml, "application/xml");
  for (const step of [id, added.id]) {
    expect(file.getElementById(step)!.localName).toBe("userTask");
    expect(file.getElementById(step)!.parentElement!.id).toBe("WFP-6-2");
  }
  const arrow = file.querySelector(`sequenceFlow[sourceRef="${id}"][targetRef="${added.id}"]`)!;
  expect(arrow.parentElement!.id).toBe("WFP-6-2");
});
