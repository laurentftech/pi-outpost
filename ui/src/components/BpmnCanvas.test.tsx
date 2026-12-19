import { createRef, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import BpmnCanvas, { type BpmnCanvasHandle } from "./BpmnCanvas";

vi.mock("bpmn-js/lib/NavigatedViewer", () => ({ default: vi.fn() }));
// jsdom has neither adopted stylesheets nor fonts; e2e/bpmn-editor.spec.ts checks them in a browser
vi.mock("../util/bpmnStyles", () => ({ adoptBpmnStyles: vi.fn(), bpmnGround: () => "" }));

const importXML = vi.fn();
const destroy = vi.fn();
const saveSVG = vi.fn();
const zoom = vi.fn();
const resized = vi.fn();
const root = { id: "Process" };
const about = (values: Record<string, unknown>) => ({ $type: "bpmn:UserTask", $instanceOf: () => false, get: (name: string) => values[name] });
const task = { id: "Task", parent: root, x: 0, y: 0, width: 120, height: 80, businessObject: about({ name: "Check", documentation: [about({ text: "REQ-5: checked\nbefore paying" })] }) };
const addMarker = vi.fn();
const removeMarker = vi.fn();
const on = vi.fn<(event: string, listener: (event: object) => void) => void>();
const get = vi.fn((name: string) => {
  if (name === "canvas") return { zoom, resized, findRoot: () => root, getRootElement: () => root, viewbox: () => ({ outer: { width: 800, height: 600 }, scale: 1 }), addMarker, removeMarker };
  if (name === "elementRegistry") return { get: (id: string) => (id === "Task" ? task : undefined) };
  throw new Error(`unexpected service ${name}`);
});

let height = 600;

beforeEach(() => {
  vi.clearAllMocks();
  height = 600;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  importXML.mockResolvedValue({ warnings: [] });
  saveSVG.mockResolvedValue({ svg: "<svg />" });
  vi.mocked(NavigatedViewer).mockImplementation(function MockViewer() {
    return { importXML, destroy, saveSVG, get, on } as unknown as NavigatedViewer;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("BpmnCanvas", () => {
  it("imports the XML, fits the viewport and destroys the viewer on unmount", async () => {
    const onRendered = vi.fn();
    const view = render(<BpmnCanvas xml="<definitions />" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith(null));
    expect(importXML).toHaveBeenCalledWith("<definitions />");
    expect(zoom).toHaveBeenCalledWith("fit-viewport", "auto");
    view.unmount();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("draws a file with parts it could not read, and names them", async () => {
    importXML.mockResolvedValue({ warnings: [{ message: "unresolved reference <Task_1>" }, { message: "unsupported document encoding <ISO-8859-1>, falling back to UTF-8" }] });
    const onRendered = vi.fn();
    const onWarnings = vi.fn();
    render(<BpmnCanvas xml="<definitions />" onRendered={onRendered} onWarnings={onWarnings} />);
    await waitFor(() => expect(onWarnings).toHaveBeenCalledWith(["unresolved reference <Task_1>"]));
    expect(onRendered).toHaveBeenCalledWith(null);
    expect(zoom).toHaveBeenCalled();
  });

  it("ALinkLeadsToAStep: marks the step a link names, moves to the next one, and tells when there is none", async () => {
    const onStep = vi.fn();
    const draw = (step?: string) => <BpmnCanvas xml="<definitions />" step={step} onStep={onStep} onRendered={vi.fn()} />;
    const view = render(draw("Task"));
    await waitFor(() => expect(onStep).toHaveBeenLastCalledWith(false));
    expect(addMarker).toHaveBeenCalledExactlyOnceWith(task, "bpmn-linked");
    view.rerender(draw("Gone"));
    await waitFor(() => expect(onStep).toHaveBeenLastCalledWith(true));
    expect(removeMarker).toHaveBeenCalledExactlyOnceWith(task, "bpmn-linked");
    expect(importXML).toHaveBeenCalledTimes(1);
    view.rerender(draw());
    await waitFor(() => expect(onStep).toHaveBeenLastCalledWith(false));
    expect(addMarker).toHaveBeenCalledTimes(1);
  });

  it("AStepIsReadWithoutATouchUp: shows what the chosen step holds, and lets go of it", async () => {
    function Holder() {
      const [step, setStep] = useState<string>();
      return <BpmnCanvas xml="<definitions />" step={step} onInspect={setStep} onRendered={vi.fn()} />;
    }
    render(<Holder />);
    await waitFor(() => expect(zoom).toHaveBeenCalled());
    const click = (element: object) => act(() => on.mock.calls.find(([event]) => event === "element.click")![1]({ element }));
    expect(screen.queryByTestId("bpmn-inspector")).toBeNull();
    // The name drawn outside a shape stands for it
    click({ id: "Task_label", parent: root, labelTarget: task });
    const panel = screen.getByTestId("bpmn-inspector");
    expect(panel).toHaveTextContent("Check");
    expect(panel).toHaveTextContent("user task");
    expect(panel).toHaveTextContent("REQ-5: checked before paying");
    expect(panel.querySelector("input, textarea")).toBeNull();
    click(root);
    expect(screen.queryByTestId("bpmn-inspector")).toBeNull();
    click(task);
    fireEvent.click(screen.getByRole("button", { name: "Close the details" }));
    expect(screen.queryByTestId("bpmn-inspector")).toBeNull();
  });

  it("refuses an SVG of a diagram that is not drawn", async () => {
    importXML.mockRejectedValue("not even an error");
    const ref = createRef<BpmnCanvasHandle>();
    const onRendered = vi.fn();
    render(<BpmnCanvas ref={ref} xml="broken" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith("not even an error"));
    await expect(ref.current!.saveSVG()).rejects.toThrow("not drawn");
  });

  it("reports an import failure", async () => {
    importXML.mockRejectedValue(new Error("bad XML"));
    const onRendered = vi.fn();
    render(<BpmnCanvas xml="broken" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith("bad XML"));
  });

  it("TheDraftIsDrawnBesideIt: fits a repaired diagram when its hidden canvas regains height", async () => {
    height = 0;
    let resize = () => {};
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    importXML.mockImplementation((xml: string) => xml === "broken" ? Promise.reject(new Error("bad XML")) : Promise.resolve({ warnings: [] }));
    const onRendered = vi.fn();
    const view = render(<BpmnCanvas xml="broken" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith("bad XML"));
    view.rerender(<BpmnCanvas xml="repaired" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith(null));
    expect(zoom).not.toHaveBeenCalled();
    height = 600;
    act(() => resize());
    expect(resized).toHaveBeenCalledTimes(1);
    expect(zoom).toHaveBeenCalledWith("fit-viewport", "auto");
  });

  it("TheDiagramFollowsTheFile: a late import cannot overwrite a newer file", async () => {
    let finishOld!: (result: { warnings: string[] }) => void;
    const old = new Promise<{ warnings: string[] }>((resolve) => { finishOld = resolve; });
    importXML.mockImplementation((xml: string) => xml === "old" ? old : Promise.resolve({ warnings: [] }));
    const onRendered = vi.fn();
    const view = render(<BpmnCanvas xml="old" onRendered={onRendered} />);
    await waitFor(() => expect(importXML).toHaveBeenCalledWith("old"));
    view.rerender(<BpmnCanvas xml="new" onRendered={onRendered} />);
    expect(importXML).toHaveBeenCalledTimes(1);
    expect(onRendered).not.toHaveBeenCalled();
    await act(async () => {
      finishOld({ warnings: ["old warning"] });
      await old;
    });
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith(null));
    expect(importXML.mock.calls.map(([xml]) => xml)).toEqual(["old", "new"]);
    expect(onRendered).toHaveBeenCalledTimes(1);
    expect(onRendered).not.toHaveBeenCalledWith("old warning");
  });

  it("exports the drawn diagram as SVG through its handle", async () => {
    const ref = createRef<BpmnCanvasHandle>();
    const onRendered = vi.fn();
    render(<BpmnCanvas ref={ref} xml="<definitions />" onRendered={onRendered} />);
    await waitFor(() => expect(onRendered).toHaveBeenCalledWith(null));
    await expect(ref.current!.saveSVG()).resolves.toEqual({ svg: "<svg />" });
    expect(saveSVG).toHaveBeenCalledTimes(1);
  });
});
