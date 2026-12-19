/**
 * The editor with the real `bpmn-js`, in a jsdom given the few SVG methods the library draws with.
 * What needs a laid-out page — dragging, menus in place, colours — is in `e2e/bpmn-editor.spec.ts`.
 */
import { readFileSync } from "node:fs";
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
  modeling: { moveElements(elements: unknown[], delta: { x: number; y: number }): void };
  elementRegistry: { get(id: string): { waypoints: unknown[]; x: number } };
  selection: { select(element: unknown): void };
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
    createSVGPoint: { configurable: true, value: () => ({ x: 0, y: 0, matrixTransform: () => ({ x: 0, y: 0 }) }) },
    getComputedTextLength: { configurable: true, value: () => 40 },
  });
  vi.stubGlobal("SVGMatrix", class {});
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  for (const name of ["transform", "getBBox", "getCTM", "getScreenCTM", "createSVGMatrix", "createSVGTransform", "createSVGTransformFromMatrix", "createSVGPoint", "getComputedTextLength"]) {
    Reflect.deleteProperty(SVGElement.prototype, name);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(xml = ORDER, container?: HTMLElement) {
  const ref = createRef<BpmnEditorHandle>();
  const onRendered = vi.fn<(failure: string | null) => void>();
  const onChange = vi.fn<(state: TouchUpState) => void>();
  const view = render(
    <ThemeContext.Provider value="light"><BpmnEditor ref={ref} xml={xml} onRendered={onRendered} onChange={onChange} /></ThemeContext.Provider>,
    container ? { container } : undefined,
  );
  await waitFor(() => expect(onRendered).toHaveBeenCalled());
  return { ref, handle: ref.current!, onRendered, view, state: () => onChange.mock.lastCall![0] };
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
    const { xml, commentsLost } = await handle.save();
    expect(commentsLost).toBe(false);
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
    const { xml, commentsLost } = await handle.save();
    expect(commentsLost).toBe(true);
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

  it("says in words what the file refers to and does not hold", async () => {
    const { onRendered } = await open(ORDER.replace('targetRef="End_Reviewed"', 'targetRef="Nowhere"'));
    expect(onRendered.mock.lastCall![0]).toContain("Nowhere");
    expect(onRendered.mock.lastCall![0]).not.toContain("[object");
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
    fireEvent.click(screen.getByRole("button", { name: /Details/ }));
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
