/** The host side of an extension app, spoken to by the MCP Apps SDK's own client. */
import { App } from "@modelcontextprotocol/ext-apps";
import { describe, expect, it, vi } from "vitest";
import { ExtensionAppBridge, extensionAppPage, type ExtensionAppHost } from "./extensionAppBridge";

async function connected(overrides: Partial<ExtensionAppHost> = {}) {
  const host: ExtensionAppHost = {
    theme: "light", input: { q: "x" }, output: "text", data: { n: 1 },
    call: vi.fn(async (name: string) => ({ called: name })), draft: vi.fn(), resize: vi.fn(), ...overrides,
  };
  const transport = {
    onmessage: undefined as ((message: never) => void) | undefined,
    start: async () => {},
    close: async () => {},
    send: async (message: unknown) => { queueMicrotask(() => void bridge.receive(structuredClone(message))); },
  };
  const bridge = new ExtensionAppBridge((message) => queueMicrotask(() => transport.onmessage?.(structuredClone(message) as never)), host);
  const app = new App({ name: "t", version: "1" }, {}, { autoResize: false });
  const results: unknown[] = [];
  app.ontoolresult = (result) => { results.push(result.structuredContent); };
  await app.connect(transport as never);
  await vi.waitFor(() => expect(results).toHaveLength(1));
  return { app, bridge, host, results };
}

/** A bridge spoken to message by message, as a page that does not use the SDK would. */
function raw(overrides: Partial<ExtensionAppHost> = {}) {
  const host: ExtensionAppHost = { theme: "light", input: {}, output: "text", data: { n: 1 }, call: vi.fn(async () => ({})), draft: vi.fn(), resize: vi.fn(), ...overrides };
  const posted: Record<string, unknown>[] = [];
  return { bare: new ExtensionAppBridge((message) => void posted.push(message), host), host, posted };
}

describe("ExtensionAppBridge", () => {
  // openlore: scenario=AnMcpAppsPageConnects spec=extension-apps
  it("opens with the SDK's client: theme, then the result's data", async () => {
    const { app, results } = await connected();
    expect(app.getHostContext()?.theme).toBe("light");
    expect(results).toEqual([{ n: 1 }]);
  });

  it("carries a call to the extension and its answer, or its failure, back", async () => {
    const { app, host } = await connected();
    const answer = await app.callServerTool({ name: "neighbours", arguments: { id: "a" } });
    expect(host.call).toHaveBeenCalledWith("neighbours", { id: "a" });
    expect(answer.structuredContent).toEqual({ called: "neighbours" });

    const failing = await connected({ call: async () => { throw new Error("no such node"); } });
    const refused = await failing.app.callServerTool({ name: "n", arguments: {} });
    expect(refused).toMatchObject({ isError: true, content: [{ type: "text", text: "no such node" }] });
  });

  it("gives the page what the extension pushes", async () => {
    const { bridge, results } = await connected();
    bridge.push({ n: 2 });
    await vi.waitFor(() => expect(results).toEqual([{ n: 1 }, { n: 2 }]));
  });

  // openlore: scenario=AMethodNotOfferedIsRefused spec=extension-apps
  it("puts a message in the draft, and refuses what is not offered", async () => {
    const { app, host } = await connected();
    await app.sendMessage({ role: "user", content: [{ type: "text", text: "Documents: a" }] });
    expect(host.draft).toHaveBeenCalledWith("Documents: a");
    const posted: Record<string, unknown>[] = [];
    const bare = new ExtensionAppBridge((message) => posted.push(message), host);
    await bare.receive({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "file:///etc" } });
    expect(posted).toMatchObject([{ id: 1, error: { code: -32601 } }]);
  });

  it("tells the page when the reader switches theme, once, and not before it listens", async () => {
    const { app, bridge } = await connected();
    const themes: unknown[] = [];
    app.onhostcontextchanged = (context) => void themes.push(context.theme);
    bridge.setTheme("light");
    bridge.setTheme("dark");
    await vi.waitFor(() => expect(themes).toEqual(["dark"]));

    const { bare, posted } = raw();
    bare.setTheme("dark");
    expect(posted).toEqual([]);
    await bare.receive({ jsonrpc: "2.0", id: 1, method: "ui/initialize" });
    expect(posted).toMatchObject([{ id: 1, result: { hostContext: { theme: "dark" } } }]);
  });

  it("gives a page that was slow to listen only the newest data", async () => {
    const { bare, posted } = raw();
    bare.push({ n: 2 });
    bare.push({ n: 3 });
    expect(posted).toEqual([]);
    const listening = { jsonrpc: "2.0", method: "ui/notifications/initialized" };
    await bare.receive(listening);
    await bare.receive(listening);
    expect(posted.map((message) => message.method)).toEqual(["ui/notifications/tool-input", "ui/notifications/tool-result"]);
    expect(posted[1]).toMatchObject({ params: { structuredContent: { n: 3 } } });
  });

  it("passes the page's height on, and no height that is not a number", async () => {
    const { bare, host } = raw();
    for (const params of [{ height: 300 }, { height: "300" }, { height: Number.NaN }, {}, undefined]) {
      await bare.receive({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params });
    }
    expect(vi.mocked(host.resize).mock.calls).toEqual([[300]]);
  });

  it("ignores what is not a message of the protocol", async () => {
    const { bare, host, posted } = raw();
    for (const message of [null, "tools/call", [], { id: 1, method: "ping" }, { jsonrpc: "2.0", id: 1 }, { jsonrpc: "2.0", method: "tools/call", params: { name: "n" } }]) {
      await bare.receive(message);
    }
    expect(posted).toEqual([]);
    expect(host.call).not.toHaveBeenCalled();
  });

  it("refuses a call without a name, and wraps an answer that is not an object", async () => {
    const { bare, host, posted } = raw({ call: vi.fn(async () => [1, 2]) });
    await bare.receive({ jsonrpc: "2.0", id: "a", method: "tools/call", params: {} });
    await bare.receive({ jsonrpc: "2.0", id: "b", method: "tools/call", params: { name: "n", arguments: "x" } });
    await bare.receive({ jsonrpc: "2.0", id: "c", method: "ping" });
    expect(posted).toMatchObject([
      { id: "a", error: { code: -32000, message: "A call needs a name" } },
      { id: "b", result: { structuredContent: { result: [1, 2] } } },
      { id: "c", result: {} },
    ]);
    expect(vi.mocked(host.call).mock.calls).toEqual([["n", {}]]);
  });

  it("puts nothing in the draft for a message with no text, or far too much", async () => {
    const { bare, host, posted } = raw();
    for (const content of [undefined, [], [{ type: "image", data: "x" }], [{ type: "text", text: "  " }], [{ type: "text", text: "x".repeat(20_001) }]]) {
      await bare.receive({ jsonrpc: "2.0", id: 1, method: "ui/message", params: { content } });
    }
    expect(posted).toHaveLength(5);
    expect(posted.every((message) => (message.result as { isError?: boolean }).isError === true)).toBe(true);
    expect(host.draft).not.toHaveBeenCalled();
  });

  it("answers nothing once closed", async () => {
    const { bridge, host } = await connected();
    bridge.close();
    await bridge.receive({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "n" } });
    expect(host.call).not.toHaveBeenCalled();
  });
});

it("puts the policy before anything of the page", () => {
  const document = new DOMParser().parseFromString(extensionAppPage("<!doctype html><html><head><script>1</script></head></html>"), "text/html");
  const policy = document.querySelector("meta[http-equiv]")!;
  expect(policy.getAttribute("content")).toContain("connect-src 'none'");
  expect(policy.compareDocumentPosition(document.querySelector("script")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
