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
});
