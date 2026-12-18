import { readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BpmnBlock } from "./BpmnBlock";
import { DrawioFilesContext, type DrawioFiles } from "./drawioFiles";
import type { FileIo } from "../fileIo";
import { ThemeContext } from "../theme/ThemeContext";

vi.mock("./BpmnCanvas", async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import("react");
  return {
    default: forwardRef<{ saveSVG(): Promise<{ svg: string }> }, { xml: string; onRendered: (failure: string | null) => void; className?: string }>(function MockCanvas({ xml, onRendered, className }, ref) {
      useImperativeHandle(ref, () => ({ saveSVG: async () => ({ svg: `<svg>${xml}</svg>` }) }), [xml]);
      useEffect(() => onRendered(xml === "broken" ? "bad XML" : null), [xml, onRendered]);
      return <div data-testid="bpmn-canvas-mock" data-xml={xml} className={className} />;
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
