import { readFileSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileViewer, isBpmn } from "./FileViewer";
import type { OpenFile } from "../useAgent";
import { typeInEditor } from "./codeEditorTesting";

vi.mock("./BpmnBlock", () => ({
  BpmnBlock: ({ path, xml, variant }: { path: string; xml?: string; variant: string }) => (
    <div data-testid="bpmn-block-mock" data-path={path} data-variant={variant} data-xml={xml} />
  ),
}));

const VALID = readFileSync(path.join(import.meta.dirname, "../../../skills/bpmn/example.bpmn"), "utf8");
type Props = React.ComponentProps<typeof FileViewer>;

function loaded(content: string, mtimeMs = 1000, path = "docs/order.bpmn"): OpenFile {
  return { status: "loaded", path, content, size: content.length, mtimeMs };
}

function open(file: OpenFile, overrides: Partial<Props> = {}) {
  const props: Props = {
    file,
    isStreaming: false,
    gitDiff: null,
    inRepository: false,
    onDirtyChange: vi.fn(),
    onFetchGitDiff: vi.fn(),
    onClearGitDiff: vi.fn(),
    onOpenGitHistory: vi.fn(),
    onClose: vi.fn(),
    onReload: vi.fn(),
    onSave: vi.fn(),
    onImageLoad: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<FileViewer {...props} />) };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a BPMN file in the viewer", () => {
  it("is recognised only by the .bpmn extension", () => {
    expect(isBpmn("a/order.bpmn")).toBe(true);
    expect(isBpmn("A/Order.BPMN")).toBe(true);
    expect(isBpmn("order.bpmn.svg")).toBe(false);
    expect(isBpmn("bpmn.md")).toBe(false);
  });

  it("ABpmnFileIsDrawn: opens drawn with rendered, split and source modes", () => {
    open(loaded(VALID));
    expect(screen.getByTestId("file-bpmn")).toBeInTheDocument();
    expect(screen.getByTestId("bpmn-block-mock")).toHaveAttribute("data-xml", VALID);
    const modes = screen.getByRole("group", { name: "How to show this document" });
    expect(modes).toHaveTextContent("rendered");
    expect(modes).toHaveTextContent("split");
    expect(modes).toHaveTextContent("source");
    expect(screen.queryByRole("button", { name: /Word/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /source/ }));
    expect(screen.queryByTestId("file-bpmn")).not.toBeInTheDocument();
    expect(document.body).toHaveTextContent("bpmn:definitions");
  });

  it("TheDiagramFollowsTheFile: a saved version replaces the XML in the same block", () => {
    const changed = VALID.replace("Review order", "Changed task");
    const { props, rerender } = open(loaded(VALID));
    const block = screen.getByTestId("bpmn-block-mock");
    rerender(<FileViewer {...props} file={loaded(changed, 2000)} />);
    expect(screen.getByTestId("bpmn-block-mock")).toBe(block);
    expect(block).toHaveAttribute("data-xml", changed);
  });

  it("TheDraftIsDrawnBesideIt: split mode draws the editor draft after the debounce", () => {
    open(loaded(VALID));
    fireEvent.click(screen.getByRole("button", { name: /split/ }));
    expect(screen.getByTestId("file-split")).toBeInTheDocument();
    const changed = VALID.replace("Review order", "Draft task");
    typeInEditor(changed);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByTestId("bpmn-block-mock")).toHaveAttribute("data-xml", changed);
  });
});
