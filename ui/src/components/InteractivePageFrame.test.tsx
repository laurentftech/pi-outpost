import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolItem } from "../presentations/types";
import { ThemeContext } from "../theme/ThemeContext";
import { save } from "../util/download";
import { framedPage, PAGE_MESSAGE, pageDocument, usesD3 } from "../util/interactivePage";
import { ExtensionAppContext, type ExtensionAppAccess } from "./ExtensionAppContext";
import { ToolCard } from "./ToolCard";

vi.mock("../util/download", async (original) => ({ ...(await original<typeof import("../util/download")>()), save: vi.fn() }));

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

  /** jsdom draws no frame within a frame: another frame's window stands for the agent's page. */
  function pageWindow(testId = "interactive-page") {
    const frame = screen.getByTestId(testId) as HTMLIFrameElement;
    const inner = document.body.appendChild(document.createElement("iframe")).contentWindow!;
    const heard = vi.spyOn(inner, "postMessage").mockImplementation(() => {});
    Object.defineProperty(frame, "contentWindow", { value: { length: 1, 0: inner }, configurable: true });
    const say = (data: unknown) => act(() => void window.dispatchEvent(new MessageEvent("message", { data, source: inner })));
    return { frame, heard, say };
  }

  // openlore: scenario=ThePageIsAsHighAsItsContent spec=interactive-pages
  it("takes the height the page says, within bounds, and no other value", () => {
    render(card(item()));
    const { frame, say } = pageWindow();
    const height = () => (frame.parentElement as HTMLElement).style.height;
    say({ type: PAGE_MESSAGE.HEIGHT, height: 300 });
    expect(height()).toBe("302px");
    for (const wrong of [null, "text", { type: "other" }, { type: PAGE_MESSAGE.HEIGHT, height: "500" }, { type: PAGE_MESSAGE.HEIGHT, height: Infinity }]) say(wrong);
    expect(height()).toBe("302px");
    say({ type: PAGE_MESSAGE.HEIGHT, height: 5 });
    expect(height()).toBe("62px");
    say({ type: PAGE_MESSAGE.HEIGHT, height: 50_000 });
    expect(height()).toBe("902px");
  });

  // openlore: scenario=AnErrorOfThePageIsShown spec=interactive-pages
  it("shows the page's first error, shortened, and drafts the request for a correction", () => {
    render(card(item()));
    const { say } = pageWindow();
    say({ type: PAGE_MESSAGE.ERROR, message: 12 });
    expect(screen.queryByTestId("interactive-page-error")).toBeNull();
    say({ type: PAGE_MESSAGE.ERROR, message: `first ${"x".repeat(400)}` });
    say({ type: PAGE_MESSAGE.ERROR, message: "second" });
    const shown = screen.getByTestId("interactive-page-error");
    expect(shown.textContent).toContain(`first ${"x".repeat(294)} `);
    expect(shown.textContent).not.toContain("second");
    fireEvent.click(screen.getByRole("button", { name: "ask the agent to correct it" }));
    expect(draft).toHaveBeenCalledWith(`The interactive page "Curve" met this error: first ${"x".repeat(294)}\nPlease correct it.`);
  });

  it("offers no correction where there is no composer to draft it in", () => {
    render(<ToolCard item={item()} />);
    pageWindow().say({ type: PAGE_MESSAGE.ERROR, message: "broken" });
    expect(screen.getByTestId("interactive-page-error").textContent).toContain("broken");
    expect(screen.queryByRole("button", { name: "ask the agent to correct it" })).toBeNull();
  });

  // openlore: scenario=ThePageFollowsTheTheme spec=interactive-pages
  it("tells the page the theme, once loaded and when it changes, without drawing it again", () => {
    const themed = (theme: "light" | "dark") => <ThemeContext.Provider value={theme}>{card(item())}</ThemeContext.Provider>;
    const view = render(themed("light"));
    const { frame, heard } = pageWindow();
    const drawn = frame.getAttribute("srcdoc");
    fireEvent.load(frame);
    expect(heard).toHaveBeenLastCalledWith({ type: PAGE_MESSAGE.THEME, theme: "light" }, "*");
    view.rerender(themed("dark"));
    expect(heard).toHaveBeenLastCalledWith({ type: PAGE_MESSAGE.THEME, theme: "dark" }, "*");
    expect(screen.getByTestId("interactive-page")).toBe(frame);
    expect(frame.getAttribute("srcdoc")).toBe(drawn);
  });

  // openlore: scenario=TheReaderEnlargesAndKeepsThePage spec=interactive-pages
  it("enlarges the page, and closes that view when Escape is pressed in it", () => {
    render(card(item()));
    fireEvent.click(screen.getByRole("button", { name: "⤢ enlarge" }));
    const { say } = pageWindow("interactive-page-large");
    say({ type: PAGE_MESSAGE.ESCAPE });
    expect(screen.queryByTestId("interactive-page-large")).toBeNull();
  });

  describe("kept as a file", () => {
    afterEach(() => vi.unstubAllGlobals());
    const keep = async (title: string, html: string) => {
      render(card(item({ args: { title, html } })));
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "⤓ download .html" })));
    };

    it("names it after its title, and fetches nothing for a page without D3", async () => {
      const fetched = vi.fn();
      vi.stubGlobal("fetch", fetched);
      await keep("Débit : 12 L/min ?", "<p>$x$ kept</p>");
      const [blob, name] = vi.mocked(save).mock.lastCall!;
      expect(name).toBe("Débit-12-L-min.html");
      const text = await (blob as Blob).text();
      expect(text).toContain(" kept");
      expect(text).toContain("<math");
      expect(fetched).not.toHaveBeenCalled();
    });

    it("holds D3 in a page that uses it, and falls back on a name", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("/* d3 itself */")));
      await keep("?!", "<script>d3.select('x')</script>");
      const [blob, name] = vi.mocked(save).mock.lastCall!;
      expect(name).toBe("page.html");
      expect(await (blob as Blob).text()).toContain("<script>/* d3 itself */</script>");
    });

    it("says so when the server does not give D3", async () => {
      vi.mocked(save).mockClear();
      vi.stubGlobal("fetch", vi.fn(async () => new Response("gone", { status: 404 })));
      await keep("Curve", "<script>d3.select('x')</script>");
      expect(screen.getByRole("alert").textContent).toContain("could not be saved");
      expect(save).not.toHaveBeenCalled();
    });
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
