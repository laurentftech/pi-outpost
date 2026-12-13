import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ToolCard } from "./ToolCard";
import type { ChatItem } from "@pi-outpost/shared";

vi.mock("react-markdown", () => ({
  default: ({ children }: any) => <div data-testid="markdown">{children}</div>,
}));

vi.mock("rehype-katex", () => ({ default: () => ({}) }));
vi.mock("remark-gfm", () => ({ default: () => ({}) }));
vi.mock("remark-math", () => ({ default: () => ({}) }));

vi.mock("../util/diff", () => ({
  diffLines: vi.fn(() => [
    { type: "del" as const, text: "old line" },
    { type: "add" as const, text: "new line" },
  ]),
}));

vi.mock("./DiffBlocks", () => ({
  DiffBlock: ({ lines }: any) => <div data-testid="diff-block">{lines.length} lines</div>,
  SplitDiffBlock: ({ lines }: any) => <div data-testid="split-diff-block">{lines.length} diff lines</div>,
}));

vi.mock("./RenderedHtml", () => ({
  RenderedHtml: ({ html }: any) => <div data-testid="rendered-html">{html}</div>,
}));

vi.mock("../util/toolOutput", () => ({
  getFormattedToolOutput: vi.fn((output) => {
    if (typeof output === "string" && output.includes("__pi_render")) {
      return "formatted output";
    }
    return undefined;
  }),
}));

type ToolItem = Extract<ChatItem, { kind: "tool" }>;
const TOOL_DEFAULTS = { toolCallId: "call-1", args: {}, output: "" } satisfies Pick<ToolItem, "toolCallId" | "args" | "output">;

/** The ToolCard root is always container.children[0] (testing-library wraps output in a div). */
function cardRoot(container: HTMLElement): HTMLElement {
  return container.children[0] as HTMLElement;
}

describe("ToolCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders a command's terminal colours instead of printing their escapes", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      args: { command: "npm run build 2>&1 | tail -4" },
      output: "\u001b[2m../\u001b[22m\u001b[36magent-sources.js\u001b[39m\n\u001b[32m✓ built in 264ms\u001b[39m <b>x</b>",
    };
    const { container } = render(<ToolCard item={item} />);
    fireEvent.click(screen.getByRole("button"));
    const pre = cardRoot(container).querySelector("pre")!;
    expect(pre.textContent).toBe("../agent-sources.js\n✓ built in 264ms <b>x</b>");
    expect(pre.textContent).not.toContain("\u001b");
    // Styled, not merely stripped.
    const built = [...pre.querySelectorAll("span")].find((span) => span.textContent?.startsWith("✓"))!;
    expect(built.style.color).not.toBe("");
    const dim = [...pre.querySelectorAll("span")].find((span) => span.textContent === "../")!;
    expect(dim.style.opacity).toBe("0.7");
    // Output stays inert: markup in it is text, never an element.
    expect(pre.querySelector("b")).toBeNull();
  });

  it("renders running tool with amber dot", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "bash",
      running: true,
      isError: false,
      args: { command: "ls -la" },
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    const statusDot = button?.querySelector("span");
    expect(statusDot).toHaveClass("animate-pulse");
    expect(statusDot).toHaveClass("bg-amber-400");
  });

  it("renders error tool with red dot", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: true,
      args: { command: "invalid-command" },
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    const statusDot = button?.querySelector("span");
    expect(statusDot).toHaveClass("bg-red-500");
    expect(statusDot).not.toHaveClass("animate-pulse");
  });

  it("renders completed tool with emerald dot", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      args: { command: "echo hello" },
      output: "hello\n",
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    const statusDot = button?.querySelector("span");
    expect(statusDot).toHaveClass("bg-emerald-500");
    expect(statusDot).not.toHaveClass("animate-pulse");
  });

  it("renders tool with callHtml in header", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      args: {},
      output: "",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      callHtml: "<div>Custom HTML</div>",
    };

    render(<ToolCard item={item} />);

    const renderedHtml = screen.getAllByTestId("rendered-html")[0];
    expect(renderedHtml).toBeInTheDocument();
    expect(renderedHtml).toHaveTextContent("<div>Custom HTML</div>");
  });

  it("renders tool with command summary in args", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      args: { command: "npm install" },
    };

    const { container } = render(<ToolCard item={item} />);

    expect(cardRoot(container).querySelector("span[class*='font-mono']")?.textContent).toBe("bash");
    expect(cardRoot(container).querySelector("span[class*='text-xs']")?.textContent).toBe("npm install");
  });

  it("renders tool with formatted output in collapsed state", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      args: { command: "echo test" },
      output: "__pi_render: formatted output",
    };

    render(<ToolCard item={item} />);

    const markdownElements = screen.getAllByTestId("markdown");
    expect(markdownElements.length).toBeGreaterThan(0);
    expect(markdownElements[0]).toHaveTextContent("formatted output");
  });

  it("renders edit tool with before/after pairs", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "edit",
      running: false,
      isError: false,
      args: {
        edits: [
          { oldText: "old content", newText: "new content" },
        ],
      },
    };

    render(<ToolCard item={item} />);

    const splitDiffBlocks = screen.getAllByTestId("split-diff-block");
    expect(splitDiffBlocks.length).toBeGreaterThan(0);
  });

  it("renders write tool with new content", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "write",
      running: false,
      isError: false,
      args: {
        content: "new file content\nline 2\n",
      },
    };

    render(<ToolCard item={item} />);

    const diffBlocks = screen.getAllByTestId("diff-block");
    expect(diffBlocks.length).toBeGreaterThan(0);
  });

  it.each([
    ["write", { path: "/outside/a.txt", content: "hello" }],
    ["edit", { path: "/outside/a.txt", edits: [{ oldText: "bye", newText: "hello" }] }],
  ])("ARefusedChangeGivesItsReason: %s says why first, then what was asked for", (toolName, args) => {
    const call: ToolItem = { ...TOOL_DEFAULTS, kind: "tool", toolCallId: "call-1", toolName, args, output: "", running: true, isError: false };
    const { container, rerender } = render(<ToolCard item={call} />);
    const said = () => container.textContent!;
    expect(said()).not.toContain("What the call asked for");
    const reason = "Access denied: outside the sandbox";
    rerender(<ToolCard item={{ ...call, running: false, isError: true, output: reason }} />);
    expect(said()).toContain(reason);
    expect(said().indexOf(reason)).toBeLessThan(said().indexOf("What the call asked for:"));
    const change = container.querySelector("[data-testid$='diff-block']")!;
    expect(screen.getByText("What the call asked for:").compareDocumentPosition(change)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByRole("button", { name: "raw output" })).toBeNull();
    // Made, it is the change alone, with its output on demand.
    rerender(<ToolCard item={{ ...call, running: false, output: "Wrote 5 bytes" }} />);
    expect(said()).not.toContain("What the call asked for");
    expect(screen.getByRole("button", { name: "raw output" })).toBeInTheDocument();
  });

  it("renders tool with outputHtml in expanded content", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      args: {},
      output: "",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      callHtml: "<div>Call HTML</div>",
      outputHtml: "<div>Rendered HTML output</div>",
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    if (button) fireEvent.click(button);

    const renderedHtmlElements = screen.getAllByTestId("rendered-html");
    expect(renderedHtmlElements.length).toBeGreaterThan(1);
    expect(renderedHtmlElements[1]).toHaveTextContent("<div>Rendered HTML output</div>");
  });

  it("renders tool with plain text output", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      args: {},
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      output: "plain text output\nline 2\n",
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    if (button) fireEvent.click(button);

    const preElement = cardRoot(container).querySelector("pre");
    expect(preElement?.textContent).toContain("plain text output");
    expect(preElement?.textContent).toContain("line 2");
  });

  it("renders tool with no output", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      args: { command: "echo" },
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    if (button) fireEvent.click(button);

    expect(cardRoot(container)).toHaveTextContent("(no output)");
  });

  it("toggles expand/collapse state", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      args: {},
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      output: "test output",
    };

    const { container } = render(<ToolCard item={item} />);
    const root = cardRoot(container);

    expect(root.children.length).toBe(1);
    expect(root.children[0].querySelector("button")).not.toBeNull();

    const button = root.querySelector("button");
    if (button) fireEvent.click(button);

    expect(root.children.length).toBe(2);
    expect(root.children[1]).toHaveTextContent("test output");

    if (button) fireEvent.click(button);

    expect(root.children.length).toBe(1);
  });

  it("starts expanded for edit/write tools", () => {
    const editItem: ToolItem = {
      ...TOOL_DEFAULTS,
      kind: "tool",
      toolName: "edit",
      running: false,
      isError: false,
      args: {
        edits: [{ oldText: "old", newText: "new" }],
      },
    };

    const writeItem: ToolItem = {
      ...TOOL_DEFAULTS,
      kind: "tool",
      toolName: "write",
      running: false,
      isError: false,
      args: {
        content: "new content",
      },
    };

    const editRoot = cardRoot(render(<ToolCard item={editItem} />).container);
    const writeRoot = cardRoot(render(<ToolCard item={writeItem} />).container);

    expect(editRoot.children.length).toBe(2);
    expect(writeRoot.children.length).toBe(2);
  });

  it("starts collapsed for non-edit/write tools", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      args: {},
      kind: "tool",
      toolName: "bash",
      running: false,
      isError: false,
      output: "test output",
    };

    const root = cardRoot(render(<ToolCard item={item} />).container);

    expect(root.children.length).toBe(1);
    expect(root.children[0].querySelector("button")).not.toBeNull();
  });

  it("shows running message when tool is running with no output", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS,
      toolCallId: "call-1",
      output: "",
      kind: "tool",
      toolName: "bash",
      running: true,
      isError: false,
      args: { command: "long-running-command" },
    };

    const { container } = render(<ToolCard item={item} />);

    const button = cardRoot(container).querySelector("button");
    if (button) fireEvent.click(button);

    expect(cardRoot(container)).toHaveTextContent("running…");
  });

  describe("completion progress bar", () => {
    const running = (extra: Partial<ToolItem> = {}): ToolItem => ({
      toolCallId: "call-1",
      kind: "tool",
      toolName: "crawl",
      running: true,
      isError: false,
      args: {},
      output: "",
      ...extra,
    });

    it("shows no bar while running before a fraction has arrived", () => {
      const { container } = render(<ToolCard item={running()} />);
      expect(cardRoot(container).querySelector("progress")).toBeNull();
    });

    it("shows a determinate bar at the reported fraction", () => {
      const { container } = render(<ToolCard item={running({ progress: 0.25 })} />);
      const bar = cardRoot(container).querySelector("progress");
      expect(bar).not.toBeNull();
      expect(bar).toHaveAttribute("max", "1");
      expect(bar?.value).toBeCloseTo(0.25);
    });

    it("keeps the last fraction the item carries", () => {
      // useAgent only writes progress when an update carries one; the card just
      // renders whatever value the item holds.
      const { container, rerender } = render(<ToolCard item={running({ progress: 0.25 })} />);
      rerender(<ToolCard item={running({ progress: 0.25, output: "more text" })} />);
      expect(cardRoot(container).querySelector("progress")?.value).toBeCloseTo(0.25);
    });

    it("removes the bar once the tool has ended, even with a fraction left on the item", () => {
      const ended = (isError: boolean): ToolItem => running({ running: false, isError, progress: 0.9, output: "done" });
      const ok = render(<ToolCard item={ended(false)} />);
      expect(cardRoot(ok.container).querySelector("progress")).toBeNull();
      const failed = render(<ToolCard item={ended(true)} />);
      expect(cardRoot(failed.container).querySelector("progress")).toBeNull();
    });

    it("shows the bar independently of a specialized presentation", () => {
      // A running edit tool selects the diff presentation; the bar is still chrome.
      const item = running({
        toolName: "edit",
        progress: 0.6,
        args: { edits: [{ oldText: "old", newText: "new" }] },
      });
      const { container } = render(<ToolCard item={item} />);
      expect(cardRoot(container).querySelector("progress")?.value).toBeCloseTo(0.6);
    });
  });

  it("keeps a long command whole and scrollable sideways instead of truncating it", () => {
    const command = `find . -name '*.ts' | xargs grep -n '${"a".repeat(200)}' | sort | uniq -c`;
    const item: ToolItem = { ...TOOL_DEFAULTS, kind: "tool", toolName: "bash", running: false, isError: false, args: { command } };
    render(<ToolCard item={item} />);
    const summary = screen.getByText(command);
    expect(summary.textContent).toBe(command);
    expect(summary).not.toHaveClass("truncate");
    expect(summary).toHaveClass("overflow-x-auto", "whitespace-nowrap", "min-w-0", "[scrollbar-width:none]");
    // Outside the toggle button: Chrome drops a click on a scroller inside a <button>.
    expect(summary.closest("button")).toBeNull();
  });

  it("folds on a click in the call line, but not when the press dragged to select", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS, kind: "tool", toolName: "bash", running: false, isError: false, args: { command: "ls -la" }, output: "out" };
    const { container } = render(<ToolCard item={item} />);
    const root = cardRoot(container);
    const line = screen.getByText("ls -la");
    fireEvent.mouseDown(line, { clientX: 10, clientY: 5 });
    fireEvent.click(line, { clientX: 10, clientY: 5, detail: 1 });
    expect(root.children.length).toBe(2);
    fireEvent.mouseDown(line, { clientX: 10, clientY: 5 });
    fireEvent.click(line, { clientX: 120, clientY: 5, detail: 1 });
    expect(root.children.length).toBe(2);
  });

  it("toggles from the keyboard through the button", () => {
    const item: ToolItem = { ...TOOL_DEFAULTS, kind: "tool", toolName: "bash", running: false, isError: false, args: { command: "ls" }, output: "out" };
    const { container } = render(<ToolCard item={item} />);
    const button = screen.getByRole("button", { name: /bash/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button, { detail: 0 });
    expect(cardRoot(container).children.length).toBe(2);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});

describe("ToolCard: pictures the tool returned", () => {
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  it("shows them while the card is folded, and says how many were left out", () => {
    render(
      <ToolCard
        item={{
          ...TOOL_DEFAULTS,
          kind: "tool",
          toolName: "mcp__everything__get_tiny_image",
          output: "Here's the image you requested:\n[image]",
          images: [{ data: PNG, mimeType: "image/png" }],
          imagesOmitted: 2,
        }}
      />,
    );
    expect(screen.getByRole("button", { name: /get_tiny_image/ })).toHaveAttribute("aria-expanded", "false");
    const picture = screen.getByRole("img", { name: "mcp__everything__get_tiny_image image 1" });
    expect(picture).toHaveAttribute("src", `data:image/png;base64,${PNG}`);
    expect(screen.getByText(/2 more images not shown here/)).toBeInTheDocument();
  });

  it("adds nothing to a card without pictures", () => {
    const { container } = render(<ToolCard item={{ ...TOOL_DEFAULTS, kind: "tool", toolName: "read", output: "text" }} />);
    expect(container.querySelector("[data-tool-images]")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
