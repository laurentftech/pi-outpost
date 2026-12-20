/**
 * Extension apps: an interactive page an extension draws in the conversation.
 *
 * The extension registers the page and its handler while it loads, over pi's shared event bus,
 * so it needs no import from pi-outpost and does nothing in the pi terminal (nobody answers the
 * event). A tool result then only *names* a registered app and carries its data: what a tool
 * returns is never the code that runs.
 */

/** Emitted on `pi.events` with an `ExtensionAppRegistration`; `result` is filled in synchronously. */
export const EXTENSION_APP_REGISTER_EVENT = "pi-outpost:app-register:v1";
/** The key of a tool result's `details` that names an app: `{ id, data }`. */
export const EXTENSION_APP_DETAILS_KEY = "outpostApp";

export const EXTENSION_APP_CALL_TIMEOUT_MS = 60_000;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_DATA_BYTES = 2 * 1024 * 1024;
const APP_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export interface ExtensionAppCall {
  /** The name and arguments the page gave: the extension's own vocabulary. */
  name: string;
  args: Record<string, unknown>;
  /** The tool call whose card the page is drawn in. */
  toolCallId: string;
  /** Aborted when the call has taken too long. */
  signal: AbortSignal;
}

export interface ExtensionAppHandle {
  /** Send new data to the app's open pages: every one, or the one drawn for `toolCallId`. */
  push(data: Record<string, unknown>, toolCallId?: string): void;
}

export interface ExtensionAppRegistration {
  id: string;
  /** The whole page, or a function that returns it each time one opens. */
  html: string | (() => string | Promise<string>);
  onCall?: (call: ExtensionAppCall) => unknown;
  result?: { ok: true; app: ExtensionAppHandle } | { ok: false; error: string };
}

export interface ExtensionAppView {
  id: string;
  data: Record<string, unknown>;
}

export type ExtensionAppPush = ExtensionAppView & { toolCallId?: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** `value` as the JSON the browser will get, or the reason it cannot be sent. */
function asJson(value: unknown, what: string): unknown {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    throw new Error(`${what} is not JSON`);
  }
  if (text === undefined) return null;
  if (Buffer.byteLength(text) > MAX_DATA_BYTES) throw new Error(`${what} is larger than ${MAX_DATA_BYTES / 1024 / 1024} MiB`);
  return JSON.parse(text);
}

/** The app a tool result names, when it names one well. The same for a live result and a replayed one. */
export function extensionAppField(details: unknown): { app?: ExtensionAppView } {
  if (!isRecord(details)) return {};
  const named = details[EXTENSION_APP_DETAILS_KEY];
  if (!isRecord(named) || typeof named.id !== "string" || !APP_ID.test(named.id)) return {};
  try {
    const data = asJson(named.data ?? {}, "The app's data");
    return isRecord(data) ? { app: { id: named.id, data } } : {};
  } catch (error) {
    console.warn(`[pi-outpost] extension app ${named.id} not drawn: ${(error as Error).message}`);
    return {};
  }
}

interface EventBus {
  on(channel: string, handler: (data: unknown) => void): () => void;
}

/** The apps registered by one session's extensions. */
export class ExtensionApps {
  private readonly apps = new Map<string, ExtensionAppRegistration>();
  /** Where pushes go; unset until the runtime holding this session listens. */
  onPush: ((push: ExtensionAppPush) => void) | undefined;

  constructor(
    bus: EventBus,
    private readonly callTimeoutMs = EXTENSION_APP_CALL_TIMEOUT_MS,
  ) {
    bus.on(EXTENSION_APP_REGISTER_EVENT, (raw) => this.register(raw));
  }

  private register(raw: unknown): void {
    if (!isRecord(raw)) return;
    const request = raw as unknown as ExtensionAppRegistration;
    const refuse = (error: string) => {
      request.result = { ok: false, error };
    };
    if (typeof request.id !== "string" || !APP_ID.test(request.id)) return refuse("id must be letters, digits, '.', '_' or '-', at most 100");
    if (typeof request.html !== "string" && typeof request.html !== "function") return refuse("html must be a string or a function");
    if (request.onCall !== undefined && typeof request.onCall !== "function") return refuse("onCall must be a function");
    const { id, html, onCall } = request;
    // The last one wins: an extension that reloads registers again.
    this.apps.set(id, { id, html, ...(onCall ? { onCall } : {}) });
    request.result = {
      ok: true,
      app: {
        push: (data, toolCallId) => {
          const sent = asJson(data, "The pushed data");
          if (!isRecord(sent)) throw new Error("The pushed data must be an object");
          this.onPush?.({ id, data: sent, ...(toolCallId === undefined ? {} : { toolCallId }) });
        },
      },
    };
  }

  private find(id: string): ExtensionAppRegistration {
    const app = this.apps.get(id);
    if (!app) throw new Error(`No loaded extension provides the app "${id}"`);
    return app;
  }

  async page(id: string): Promise<string> {
    const { html } = this.find(id);
    const page = typeof html === "string" ? html : await this.within("The app's page", () => html());
    if (typeof page !== "string") throw new Error("The app's page is not text");
    if (Buffer.byteLength(page) > MAX_PAGE_BYTES) throw new Error(`The app's page is larger than ${MAX_PAGE_BYTES / 1024 / 1024} MiB`);
    return page;
  }

  async call(id: string, call: Omit<ExtensionAppCall, "signal">): Promise<unknown> {
    const { onCall } = this.find(id);
    if (!onCall) throw new Error(`The app "${id}" answers no call`);
    return asJson(await this.within("The extension", (signal) => onCall({ ...call, signal })), "The answer");
  }

  private async within<T>(who: string, run: (signal: AbortSignal) => T | Promise<T>): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => run(controller.signal))(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error(`${who} did not answer within ${this.callTimeoutMs / 1000} s`));
          }, this.callTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** A session's apps, by the services it was built with: the one object its runtime also holds. */
const appsOfServices = new WeakMap<object, ExtensionApps>();

export function setExtensionApps(services: object, apps: ExtensionApps): void {
  appsOfServices.set(services, apps);
}

export function extensionAppsOf(services: object): ExtensionApps | undefined {
  return appsOfServices.get(services);
}
