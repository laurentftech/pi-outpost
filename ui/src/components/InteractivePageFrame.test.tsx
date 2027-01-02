import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ToolItem } from "../presentations/types";
import { framedPage, PAGE_MESSAGE, pageDocument, usesD3 } from "../util/interactivePage";
import { ExtensionAppContext, type ExtensionAppAccess } from "./ExtensionAppContext";
import { ToolCard } from "./ToolCard";

const item = (over: Partial<ToolItem> = {}): ToolItem => ({ kind: "tool", toolCallId: "t1", toolName: "present_page", args: { title: "Curve", html: "<p>one & two</p>" }, output: "shown", ...over });

describe("the document of an interactive page", () => {
  const framed = framedPage({ title: 'A "title" <b>', html: '<p class="x">1 < 2 &amp; 3</p></iframe><script>"</script>', theme: "dark" }, "http://h/vendor/d3/d3.min.js");

  // openlore: scenario=ThePageReachesNothing spec=interactive-pages
  it("carries its policy first, in both frames, and keeps the page inside the inner one", () => {
    const outer = new DOMParser().parseFromString(framed, "text/html");
    expect(outer.querySelector("script")).toBeNull();
    const frames = outer.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0]!.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(frames[0]!.title).toBe('A "title" <b>');
    const inner = new DOMParser().parseFromString(frames[0]!.getAttribute("srcdoc")!, "text/html");
    for (const page of [outer, inner]) {
      const policy = page.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')!;
      for (const rule of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "script-src 'unsafe-inline' http://h/vendor/d3/d3.min.js"]) expect(policy.content.split("; ")).toContain(rule);
      expect(policy.compareDocumentPosition(page.querySelector("style")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(inner.documentElement.dataset.theme).toBe("dark");
    expect(inner.querySelector("#page p.x")!.textContent).toBe("1 < 2 & 3");
  });

  it("loads D3 only for a page that uses it, and a kept page holds it", () => {
    expect(usesD3("<script>d3.select('x')</script>")).toBe(true);
    expect(usesD3("<p>id3 tags</p>")).toBe(false);
    const kept = pageDocument({ title: "T", html: "<p>x</p>", theme: "light" }, { source: 'var d3 = "</script>";' });
    expect(kept).toContain('var d3 = "<\\/script>";');
    expect(kept).not.toMatch(/<script src/);
  });
});

describe("the card of an interactive page", () => {
  const draft = vi.fn();
  const card = (tool: ToolItem) => <ExtensionAppContext.Provider value={{ draft } as unknown as ExtensionAppAccess}><ToolCard item={tool} /></ExtensionAppContext.Provider>;

  // openlore: scenario=APageThatCannotWorkIsRefused spec=interactive-pages
  it("draws nothing while the call runs, nor when it was refused", () => {
    const view = render(card(item({ running: true, output: "" })));
    expect(screen.getByText("Preparing “Curve”…")).toBeTruthy();
    expect(screen.queryByTestId("interactive-page")).toBeNull();
    view.rerender(card(item({ isError: true, output: "The page was not shown" })));
    expect(screen.queryByTestId("interactive-page")).toBeNull();
    expect(screen.getByText(/The page was not shown/)).toBeTruthy();
    view.rerender(card(item()));
    expect(screen.getByTestId("interactive-page").getAttribute("sandbox")).toBe("allow-scripts allow-forms");
  });

  it("listens to its own page only", () => {
    render(card(item()));
    const frame = screen.getByTestId("interactive-page") as HTMLIFrameElement;
    const say = (source: Window | null, data: unknown) => act(() => void window.dispatchEvent(new MessageEvent("message", { data, source })));
    say(window, { type: PAGE_MESSAGE.ERROR, message: "not mine" });
    say(frame.contentWindow, { type: PAGE_MESSAGE.ERROR, message: "the outer frame has no script" });
    say(null, { type: PAGE_MESSAGE.ERROR, message: "nobody" });
    expect(screen.queryByTestId("interactive-page-error")).toBeNull();
  });

  // openlore: scenario=TheSourceStaysReachable spec=interactive-pages
  it("shows its source on request", () => {
    render(card(item()));
    fireEvent.click(screen.getByRole("button", { name: "source" }));
    expect(screen.getByText("<p>one & two</p>")).toBeTruthy();
  });

  it("leaves a call of another shape to the plain card", () => {
    render(card(item({ args: {}, output: "x" })));
    expect(screen.queryByTestId("interactive-page-card")).toBeNull();
  });
});
