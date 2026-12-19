import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const load = vi.fn<() => Promise<void>>();
const added: string[] = [];

beforeEach(() => {
  // The module keeps one sheet and one font for the page: each test starts from none
  vi.resetModules();
  added.length = 0;
  load.mockResolvedValue();
  vi.stubGlobal("FontFace", class { load = load; family: string; constructor(family: string) { this.family = family; } });
  vi.stubGlobal("CSSStyleSheet", class { text = ""; replaceSync(text: string) { this.text = text; } });
  Object.defineProperty(document, "fonts", { configurable: true, value: { add: ({ family }: { family: string }) => added.push(family) } });
  Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, writable: true, value: [] });
});

afterEach(() => {
  Reflect.deleteProperty(document, "fonts");
  Reflect.deleteProperty(document, "adoptedStyleSheets");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("bpmnStyles", () => {
  it("styles the document and a shadow root once each, with one font for the page", async () => {
    const { adoptBpmnStyles } = await import("./bpmnStyles");
    const host = document.body.appendChild(document.createElement("div"));
    const root = host.attachShadow({ mode: "open" }) as ShadowRoot;
    Object.defineProperty(root, "adoptedStyleSheets", { writable: true, value: ["the widget's"] });
    const inside = root.appendChild(document.createElement("div"));
    for (const element of [host, host, inside, inside]) adoptBpmnStyles(element);
    expect(document.adoptedStyleSheets).toHaveLength(1);
    // The widget's own sheet stays
    expect(root.adoptedStyleSheets).toEqual(["the widget's", document.adoptedStyleSheets[0]]);
    expect((document.adoptedStyleSheets[0] as unknown as { text: string }).text).toContain(".bpmn-dark");
    expect(added).toEqual(["bpmn"]);
    host.remove();
  });

  it("reports a font that does not load, and draws without it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    load.mockRejectedValue(new Error("refused"));
    const { adoptBpmnStyles } = await import("./bpmnStyles");
    adoptBpmnStyles(document.body);
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining("icons"), expect.any(Error)));
    expect(document.adoptedStyleSheets).toHaveLength(1);
  });

  it("turns the drawing in the dark theme only", async () => {
    const { bpmnGround } = await import("./bpmnStyles");
    expect(bpmnGround("dark")).toContain("bpmn-dark");
    expect(bpmnGround("light")).not.toContain("dark");
  });
});
