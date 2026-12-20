import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ToolItem } from "../presentations/types";
import { ExtensionAppContext, type ExtensionAppAccess } from "./ExtensionAppContext";
import { ToolCard } from "./ToolCard";

const item: ToolItem = { kind: "tool", toolCallId: "t1", toolName: "scope", args: {}, output: "plain text", app: { id: "mine", data: {} } };
const access = (overrides: Partial<ExtensionAppAccess> = {}): ExtensionAppAccess => ({
  open: vi.fn(async () => "<p>page</p>"), call: vi.fn(async () => ({})), onData: () => () => {}, draft: vi.fn(), ...overrides,
});
const card = (given: ExtensionAppAccess) => render(<ExtensionAppContext.Provider value={given}><ToolCard item={item} /></ExtensionAppContext.Provider>);

describe("ExtensionAppFrame", () => {
  // openlore: scenario=AnAppNobodyProvidesSaysSo spec=extension-apps
  it("says why there is no page, and shows the tool's text", async () => {
    card(access({ open: async () => { throw new Error('No loaded extension provides the app "mine"'); } }));
    const shown = await screen.findByTestId("extension-app-error");
    expect(shown.textContent).toContain('No loaded extension provides the app "mine"');
    expect(shown.textContent).toContain("plain text");
  });

  it("lets the page reach its own extension only", async () => {
    const given = access();
    card(given);
    const frame = (await screen.findByTestId("extension-app")) as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    const data = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "n", arguments: { x: 1 }, id: "other", toolCallId: "t9" } };
    act(() => void window.dispatchEvent(new MessageEvent("message", { data, source: window })));
    expect(given.call).not.toHaveBeenCalled();
    act(() => void window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow })));
    await waitFor(() => expect(given.call).toHaveBeenCalledTimes(1));
    expect(given.call).toHaveBeenCalledWith("mine", "t1", "n", { x: 1 });
  });

  // openlore: scenario=APageThatLeavesItsFrameIsClosed spec=extension-apps
  it("closes a page that loads a second time, and shows the tool's text", async () => {
    // jsdom loads the page itself: that is the first load, seen on its way down to the frame.
    const loaded = vi.fn();
    document.addEventListener("load", loaded, true);
    const given = access();
    card(given);
    const frame = (await screen.findByTestId("extension-app")) as HTMLIFrameElement;
    await waitFor(() => expect(loaded).toHaveBeenCalledTimes(1));
    document.removeEventListener("load", loaded, true);
    const page = frame.contentWindow;
    expect(screen.queryByTestId("extension-app-error")).toBeNull();
    act(() => void frame.dispatchEvent(new Event("load")));
    expect(screen.getByTestId("extension-app-error").textContent).toMatch(/left its frame[\s\S]*plain text/);
    expect(screen.queryByTestId("extension-app")).toBeNull();
    act(() => void window.dispatchEvent(new MessageEvent("message", { data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "n" } }, source: page })));
    expect(given.call).not.toHaveBeenCalled();
  });

  it("takes the page's height within bounds, and keeps it while the card is folded", async () => {
    card(access());
    const frame = (await screen.findByTestId("extension-app")) as HTMLIFrameElement;
    const resize = async (height: number) => {
      await act(async () => void window.dispatchEvent(new MessageEvent("message", { data: { jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height } }, source: frame.contentWindow })));
      return frame.parentElement!.style.height;
    };
    expect(await resize(300.2)).toBe("301px");
    expect(await resize(0)).toBe("301px");
    expect(await resize(5)).toBe("60px");
    expect(await resize(5000)).toBe("900px");
  });

  it("shows the tool's text where no application lends it an extension", () => {
    render(<ToolCard item={item} />);
    expect(screen.getByText("plain text")).toBeTruthy();
    expect(screen.queryByTestId("extension-app")).toBeNull();
  });

  it("says a failure that is not an Error, and drops a page that arrives after the card is gone", async () => {
    card(access({ open: () => Promise.reject("refused") }));
    expect((await screen.findByTestId("extension-app-error")).textContent).toContain("refused");
    let arrive!: (html: string) => void;
    const { unmount } = card(access({ open: () => new Promise((resolve) => { arrive = resolve; }) }));
    expect(screen.getByText("Loading…")).toBeTruthy();
    unmount();
    await act(async () => arrive("<p>late</p>"));
    expect(screen.queryByTestId("extension-app")).toBeNull();
  });
});
