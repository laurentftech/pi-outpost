import { readFileSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BpmnBlock } from "./BpmnBlock";
import { DrawioFilesContext, type DrawioFiles } from "./drawioFiles";
import { FileIoError, type FileIo } from "../fileIo";
import { ThemeContext } from "../theme/ThemeContext";

vi.mock("./BpmnCanvas", async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import("react");
  return {
    default: forwardRef<{ saveSVG(): Promise<{ svg: string }> }, { xml: string; step?: string; onStep?: (missing: boolean) => void; onRendered: (failure: string | null) => void; onWarnings?: (warnings: string[]) => void; className?: string }>(function MockCanvas({ xml, step, onStep, onRendered, onWarnings, className }, ref) {
      useImperativeHandle(ref, () => ({ saveSVG: async () => ({ svg: `<svg>${xml}</svg>` }) }), [xml]);
      useEffect(() => { onRendered(xml === "broken" ? "bad XML" : null); onWarnings?.(xml === "partly" ? ["a", "b", "c", "d"] : []); onStep?.(step !== undefined && !xml.includes(`id="${step}"`)); }, [xml, step, onStep, onRendered, onWarnings]);
      return <div data-testid="bpmn-canvas-mock" data-xml={xml} data-step={step} className={className} />;
    }),
  };
});

const editor = vi.hoisted(() => ({
  report: (_state: { dirty: boolean; canUndo: boolean; canRedo: boolean; bends?: number }) => {},
  gesture: false,
  lost: false,
  calls: [] as string[],
}));

vi.mock("./BpmnEditor", async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import("react");
  return {
    default: forwardRef<unknown, { xml: string; onRendered: (failure: string | null) => void; onChange: typeof editor.report }>(function MockEditor({ xml, onRendered, onChange }, ref) {
      editor.report = onChange;
      useImperativeHandle(ref, () => ({
        save: async () => ({ xml: `${xml}<!-- touched -->`, lost: editor.lost }),
        markClean: () => onChange({ dirty: false, canUndo: true, canRedo: false, bends: 0 }),
        undo: () => editor.calls.push("undo"),
        redo: () => editor.calls.push("redo"),
        removeBends: () => editor.calls.push("bends"),
        cancelGesture: () => { const had = editor.gesture; editor.gesture = false; return had; },
        saveSVG: async () => ({ svg: "<svg/>" }),
      }), [onChange, xml]);
      useEffect(() => onRendered(null), [onRendered]);
      return <div data-testid="bpmn-editor-mock" data-xml={xml} />;
    }),
  };
});

const PATH = "docs/order.bpmn";
const VALID = readFileSync(path.join(import.meta.dirname, "../../../skills/bpmn/example.bpmn"), "utf8");

function fakeFileIo(content = VALID) {
  return {
    read: vi.fn<FileIo["read"]>().mockResolvedValue({ content, mtimeMs: 1000 }),
    write: vi.fn<FileIo["write"]>().mockResolvedValue({ mtimeMs: 1001 }),
    onChanged: vi.fn<FileIo["onChanged"]>(() => () => {}),
  };
}

function mount(element: React.ReactNode, files: Partial<DrawioFiles> = {}) {
  return render(
    <ThemeContext.Provider value="light">
      <DrawioFilesContext.Provider value={{ serverUrl: "", ...files }}>{element}</DrawioFilesContext.Provider>
    </ThemeContext.Provider>,
  );
}

let downloads: { name: string; text: Promise<string> }[];
beforeEach(() => {
  downloads = [];
  let blob: Blob | null = null;
  vi.spyOn(URL, "createObjectURL").mockImplementation((value) => { blob = value as Blob; return "blob:x"; });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, text: blob!.text() });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("BpmnBlock", () => {
  it("AReferencedDiagramIsDrawnInTheReply: reads and draws the workspace file", async () => {
    const fileIo = fakeFileIo();
    mount(<BpmnBlock path={PATH} variant="reply" />, { fileIo });
    const canvas = await screen.findByTestId("bpmn-canvas-mock");
    expect(fileIo.read).toHaveBeenCalledWith(PATH);
    expect(canvas).toHaveAttribute("data-xml", VALID);
    expect(screen.getByTestId("bpmn-block-reply")).toBeInTheDocument();
  });

  it("AMissingDiagramSaysSo: names the file and the read failure", async () => {
    const fileIo = fakeFileIo();
    fileIo.read.mockRejectedValue(new Error("not found"));
    mount(<BpmnBlock path={PATH} variant="reply" />, { fileIo });
    const alert = await screen.findByTestId("bpmn-block-missing");
    expect(alert).toHaveTextContent(PATH);
    expect(alert).toHaveTextContent("not found");
    expect(document.querySelector("img")).toBeNull();
  });

  it("AnUnreadableDiagramSaysWhy: shows the import reason and the source fallback", async () => {
    mount(<BpmnBlock path={PATH} xml="broken" variant="viewer" fallback={<div>XML SOURCE</div>} />, { fileIo: fakeFileIo() });
    const alert = await screen.findByTestId("bpmn-failure");
    expect(alert).toHaveTextContent("bad XML");
    expect(screen.getByText("XML SOURCE")).toBeInTheDocument();
  });

  it("UnreadPartsAreSaidAndKept: draws the rest and names what could not be read", async () => {
    mount(<BpmnBlock path={PATH} xml="partly" variant="viewer" />, { fileIo: fakeFileIo() });
    expect(await screen.findByTestId("bpmn-unread")).toHaveTextContent("Drawn without what could not be read: a; b; c and 1 more");
    expect(screen.getByTestId("bpmn-canvas-mock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "✎ touch up" })).toBeInTheDocument();
  });

  it("ALinkToAMissingStepIsSaid: names the step the diagram no longer has", async () => {
    const view = mount(<BpmnBlock path={PATH} xml={VALID} step={{ id: "Task_Gone" }} variant="viewer" />, { fileIo: fakeFileIo() });
    expect(await screen.findByTestId("bpmn-unread")).toHaveTextContent("Task_Gone, that this diagram no longer has");
    view.unmount();
    mount(<BpmnBlock path={PATH} xml={VALID} step={{ id: "Task_Review" }} variant="viewer" />, { fileIo: fakeFileIo() });
    await waitFor(() => expect(screen.getByTestId("bpmn-canvas-mock")).toHaveAttribute("data-step", "Task_Review"));
    expect(screen.queryByTestId("bpmn-unread")).toBeNull();
  });

  it("AMisreadFileIsNotTouchedUp: characters lost in reading would be lost in the file", async () => {
    mount(<BpmnBlock path={PATH} xml={VALID.replace("Review order", "V\uFFFDrifier")} variant="viewer" />, { fileIo: fakeFileIo() });
    expect(await screen.findByTestId("bpmn-unread")).toHaveTextContent("not UTF-8");
    expect(screen.queryByRole("button", { name: "✎ touch up" })).toBeNull();
  });

  it("DiagramControlsAreAvailable: enlarges and downloads SVG and the original BPMN", async () => {
    mount(<BpmnBlock path={PATH} xml={VALID} variant="viewer" />, { fileIo: fakeFileIo() });
    await screen.findByTestId("bpmn-canvas-mock");
    fireEvent.click(screen.getByRole("button", { name: "Show BPMN diagram at full size" }));
    const dialog = screen.getByTestId("bpmn-enlarged");
    expect(dialog).toHaveAttribute("role", "dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "⤓ download SVG" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "⤓ download .bpmn" }));
    await waitFor(() => expect(downloads).toHaveLength(2));
    expect(downloads.map((download) => download.name).sort()).toEqual(["order.bpmn", "order.svg"]);
    await expect(downloads.find((download) => download.name === "order.svg")!.text).resolves.toContain(VALID);
    await expect(downloads.find((download) => download.name === "order.bpmn")!.text).resolves.toBe(VALID);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("bpmn-enlarged")).toBeNull();
  });

  it("opens the file from a reply", async () => {
    const onOpenFile = vi.fn();
    mount(<BpmnBlock path={PATH} variant="reply" />, { fileIo: fakeFileIo(), onOpenFile });
    fireEvent.click(await screen.findByRole("button", { name: "↗ open" }));
    expect(onOpenFile).toHaveBeenCalledWith(PATH);
  });
});

describe("BPMN touch-up", () => {
  const DIRTY = { dirty: true, canUndo: true, canRedo: false, bends: 2 };

  async function touchUp(io = fakeFileIo(), onDirty?: (dirty: boolean) => void) {
    const view = mount(<BpmnBlock path={PATH} xml={VALID} variant="viewer" onTouchUpDirtyChange={onDirty} />, { fileIo: io });
    await screen.findByTestId("bpmn-canvas-mock");
    fireEvent.click(screen.getByRole("button", { name: "✎ touch up" }));
    await screen.findByTestId("bpmn-editor-mock");
    return { io, view };
  }
  const button = (name: string) => screen.getByRole("button", { name });

  beforeEach(() => {
    editor.gesture = false;
    editor.lost = false;
    editor.calls = [];
  });

  it("BpmnTouchUpBarIsTheDrawioOne: same controls, same order, and each reaches the editor", async () => {
    await touchUp();
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["✓ save", "↶ undo", "↷ redo", "remove bends", "done"]);
    for (const name of ["✓ save", "↶ undo", "↷ redo", "remove bends"]) expect(button(name)).toBeDisabled();
    act(() => editor.report({ ...DIRTY, canRedo: true }));
    expect(screen.getByTestId("bpmn-touchup-status")).toHaveTextContent("● unsaved");
    for (const name of ["↶ undo", "↷ redo", "remove bends"]) fireEvent.click(button(name));
    expect(editor.calls).toEqual(["undo", "redo", "bends"]);
  });

  it("saves against the time the touch-up began, then carries on without starting again", async () => {
    const dirty = vi.fn();
    const { io } = await touchUp(fakeFileIo(), dirty);
    act(() => editor.report(DIRTY));
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(button("✓ save"));
    await waitFor(() => expect(screen.getByTestId("bpmn-touchup-status")).toHaveTextContent("touching up"));
    expect(io.write).toHaveBeenCalledWith(PATH, `${VALID}<!-- touched -->`, 1000);
    // Reported by an effect, which may run after the status is drawn.
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(false));
    // The holder still shows the older text: not a change made elsewhere, so nothing is read again
    expect(io.read).toHaveBeenCalledTimes(1);
    act(() => editor.report(DIRTY));
    fireEvent.click(button("✓ save"));
    await waitFor(() => expect(io.write).toHaveBeenCalledTimes(2));
    expect(io.write.mock.calls[1]![2]).toBe(1001);
  });

  it("BpmnFileChangedOnDiskIsNotOverwritten: a conflict is said and the touch-ups stay", async () => {
    const io = fakeFileIo();
    io.write.mockRejectedValue(new FileIoError("changed", "conflict"));
    await touchUp(io);
    act(() => editor.report(DIRTY));
    fireEvent.click(button("✓ save"));
    expect(await screen.findByTestId("bpmn-touchup-problem")).toHaveTextContent("was not saved");
    expect(screen.getByTestId("bpmn-touchup-status")).toHaveTextContent("● unsaved");
  });

  it("UnsavedBpmnTouchUpIsNotLostSilently: done and Escape ask, and refusing keeps the touch-up", async () => {
    await touchUp();
    act(() => editor.report(DIRTY));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(button("done"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("bpmn-editor-mock")).toBeInTheDocument();
    confirm.mockReturnValue(true);
    fireEvent.click(button("done"));
    expect(screen.queryByTestId("bpmn-editor-mock")).toBeNull();
    confirm.mockRestore();
  });

  it("BpmnEscapeCancelsTheGestureFirst: the first Escape is the gesture's, the next leaves", async () => {
    await touchUp();
    editor.gesture = true;
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("bpmn-editor-mock")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("bpmn-editor-mock")).toBeNull();
  });

  it("LostCommentsAreSaid: says so when a save could not keep the file's comments", async () => {
    await touchUp();
    editor.lost = true;
    act(() => editor.report(DIRTY));
    fireEvent.click(button("✓ save"));
    expect(await screen.findByRole("status")).toHaveTextContent("could not be kept");
    editor.lost = false;
    act(() => editor.report(DIRTY));
    fireEvent.click(button("✓ save"));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("AnEmptyBpmnFileStartsADiagram: says there is none, draws nothing, and offers the touch-up", async () => {
    mount(<BpmnBlock path={PATH} xml="" variant="viewer" />, { fileIo: fakeFileIo("") });
    expect(screen.getByTestId("bpmn-blank")).toHaveTextContent("no diagram yet");
    expect(screen.queryByTestId("bpmn-canvas-mock")).toBeNull();
    expect(button("⤓ download SVG")).toBeDisabled();
    fireEvent.click(button("✎ touch up"));
    expect(await screen.findByTestId("bpmn-editor-mock")).toHaveAttribute("data-xml", "");
  });

  it("starts again on a file saved elsewhere while nothing is unsaved", async () => {
    const io = fakeFileIo();
    const { view } = await touchUp(io);
    const newer = VALID.replace("Review order", "Newer");
    io.read.mockResolvedValue({ content: newer, mtimeMs: 2000 });
    view.rerender(
      <ThemeContext.Provider value="light">
        <DrawioFilesContext.Provider value={{ serverUrl: "", fileIo: io }}><BpmnBlock path={PATH} xml={newer} variant="viewer" /></DrawioFilesContext.Provider>
      </ThemeContext.Provider>,
    );
    await waitFor(() => expect(screen.getByTestId("bpmn-editor-mock").getAttribute("data-xml")).toBe(newer));
  });

  it("is not offered in a reply's small block, on a draft, or where files cannot be written", async () => {
    for (const [element, files] of [
      [<BpmnBlock key="r" path={PATH} variant="reply" />, { fileIo: fakeFileIo() }],
      [<BpmnBlock key="d" path={PATH} xml={VALID} variant="viewer" draft />, { fileIo: fakeFileIo() }],
      [<BpmnBlock key="n" path={PATH} xml={VALID} variant="viewer" />, {}],
    ] as const) {
      const view = mount(element, files);
      await screen.findByTestId("bpmn-canvas-mock");
      expect(screen.queryByRole("button", { name: "✎ touch up" })).toBeNull();
      view.unmount();
    }
  });
});
