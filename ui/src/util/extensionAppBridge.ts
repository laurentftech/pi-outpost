/**
 * The host side of an extension app: the MCP Apps messages (`ui/*`, JSON-RPC over postMessage)
 * between the page in its frame and the extension that registered it.
 *
 * Only what an app here can use is offered: calling its extension (`tools/call`), proposing text
 * for the composer (`ui/message`), its height and the theme. The page gets no file, no token and
 * no other app; what it may ask for is this switch and nothing else.
 */

const PROTOCOL_VERSION = "2026-01-26";
/** The longest text a page may propose for the composer. */
const MAX_DRAFT_CHARS = 20_000;

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** Scripts and forms, no same-origin: the page reaches neither this document nor its storage. */
export const EXTENSION_APP_SANDBOX = "allow-scripts allow-forms";

/** The page with its policy first, so nothing in it runs before the policy holds. */
export function extensionAppPage(html: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">${html}`;
}

export interface ExtensionAppHost {
  theme: "light" | "dark";
  input: Record<string, unknown>;
  output: string;
  data: Record<string, unknown>;
  call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  draft: (text: string) => void;
  resize: (height: number) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export class ExtensionAppBridge {
  private initialized = false;
  private closed = false;
  /** The newest data sent before the page was listening. */
  private data: Record<string, unknown>;
  private readonly post: (message: Record<string, unknown>) => void;
  private readonly host: ExtensionAppHost;

  constructor(post: (message: Record<string, unknown>) => void, host: ExtensionAppHost) {
    this.post = post;
    this.host = host;
    this.data = host.data;
  }

  close(): void {
    this.closed = true;
  }

  setTheme(theme: "light" | "dark"): void {
    if (this.host.theme === theme) return;
    this.host.theme = theme;
    if (this.initialized) this.notify("ui/notifications/host-context-changed", { theme });
  }

  /** New data from the extension. Before the page listens, only the newest is kept. */
  push(data: Record<string, unknown>): void {
    this.data = data;
    if (this.initialized) this.sendResult();
  }

  async receive(message: unknown): Promise<void> {
    if (this.closed || !isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") return;
    const params = isRecord(message.params) ? message.params : {};
    const id = message.id;
    if (typeof id !== "string" && typeof id !== "number") return this.notified(message.method, params);
    try {
      this.send({ jsonrpc: "2.0", id, result: await this.answer(message.method, params) });
    } catch (error) {
      const code = error instanceof UnknownMethod ? -32601 : -32000;
      this.send({ jsonrpc: "2.0", id, error: { code, message: error instanceof Error ? error.message : String(error) } });
    }
  }

  private notified(method: string, params: Record<string, unknown>): void {
    if (method === "ui/notifications/initialized") {
      if (this.initialized) return;
      this.initialized = true;
      this.notify("ui/notifications/tool-input", { arguments: this.host.input });
      this.sendResult();
    } else if (method === "ui/notifications/size-changed" && typeof params.height === "number" && Number.isFinite(params.height)) {
      this.host.resize(params.height);
    }
  }

  private async answer(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    switch (method) {
      case "ui/initialize":
        return {
          protocolVersion: PROTOCOL_VERSION,
          hostInfo: { name: "pi-outpost", version: "1" },
          hostCapabilities: { serverTools: {}, message: { text: {} } },
          hostContext: { theme: this.host.theme, platform: "web", displayMode: "inline", availableDisplayModes: ["inline"] },
        };
      case "ping":
        return {};
      case "tools/call": {
        if (typeof params.name !== "string") throw new Error("A call needs a name");
        try {
          const result = await this.host.call(params.name, isRecord(params.arguments) ? params.arguments : {});
          return { content: [], structuredContent: isRecord(result) ? result : { result } };
        } catch (error) {
          return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
        }
      }
      case "ui/message": {
        const blocks = Array.isArray(params.content) ? params.content : [];
        const text = blocks.flatMap((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : [])).join("\n").trim();
        if (text === "" || text.length > MAX_DRAFT_CHARS) return { isError: true };
        this.host.draft(text);
        return {};
      }
      default:
        throw new UnknownMethod(`${method} is not available here`);
    }
  }

  private sendResult(): void {
    this.notify("ui/notifications/tool-result", { content: [{ type: "text", text: this.host.output }], structuredContent: this.data });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  private send(message: Record<string, unknown>): void {
    if (!this.closed) this.post(message);
  }
}

class UnknownMethod extends Error {}
