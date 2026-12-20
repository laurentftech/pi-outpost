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
