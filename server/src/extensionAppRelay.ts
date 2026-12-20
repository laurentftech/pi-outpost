/**
 * Extension apps (`extensionApps.ts`) when the extensions run in a supervised `pi --mode rpc`.
 *
 * Pi's RPC has no command that reaches an extension, so the child loads one of ours first
 * (`extensionAppRelayChild.ts`): it keeps the registrations there, beside the code they name, and
 * connects here over a local pipe. Whoever connects must give the token handed to the child in its
 * environment, which the child removes before anything else runs in it.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { localAddress } from "./childChannel.ts";
import { EXTENSION_APP_CALL_TIMEOUT_MS, type ExtensionAppCall, type ExtensionAppPush } from "./extensionApps.ts";
import { APP_RELAY_ENV, onLines } from "./extensionAppRelayLine.ts";

/** How long a page asked for right after a start waits for the child's extensions to load. */
const CONNECT_TIMEOUT_MS = 15_000;

interface Waiting {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export class ExtensionAppRelay {
  onPush: ((push: ExtensionAppPush) => void) | undefined;
  private child: Socket | undefined;
  private readonly sockets = new Set<Socket>();
  private readonly arrivals = new Set<() => void>();
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  private readonly token = randomBytes(32).toString("hex");

  private constructor(
    private readonly server: Server,
    private readonly address: string,
    private readonly connectTimeoutMs: number,
  ) {
    server.on("connection", (socket) => this.greet(socket));
  }

  static async open(connectTimeoutMs = CONNECT_TIMEOUT_MS): Promise<ExtensionAppRelay> {
    const address = localAddress();
    const server = createServer();
    const relay = new ExtensionAppRelay(server, address, connectTimeoutMs);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(address, resolve);
    });
    server.on("error", () => {});
    server.unref();
    return relay;
  }

  /** What the child needs to connect. */
  get env(): Record<string, string> {
    return { [APP_RELAY_ENV]: JSON.stringify({ address: this.address, token: this.token }) };
  }

  page(id: string): Promise<string> {
    return this.ask({ op: "page", id }) as Promise<string>;
  }

  call(id: string, call: Omit<ExtensionAppCall, "signal">): Promise<unknown> {
    return this.ask({ op: "call", id, call });
  }

  close(): void {
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
    if (process.platform !== "win32") rmSync(path.dirname(this.address), { recursive: true, force: true });
  }

  private greet(socket: Socket): void {
    socket.unref();
    this.sockets.add(socket);
    let admitted = false;
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      this.sockets.delete(socket);
      if (this.child === socket) this.lose();
    });
    onLines(socket, () => admitted, (message) => {
      if (!isRecord(message)) return void socket.destroy();
      if (admitted) return this.hear(message);
      const given = Buffer.from(String(message.token));
      const expected = Buffer.from(this.token);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return void socket.destroy();
      admitted = true;
      // A session replaced in the child loads its extensions again, and connects again.
      const previous = this.child;
      if (previous) this.lose();
      this.child = socket;
      previous?.destroy();
      for (const arrived of [...this.arrivals]) arrived();
    });
  }

  private hear(message: Record<string, unknown>): void {
    if (isRecord(message.push)) return this.onPush?.(message.push as unknown as ExtensionAppPush);
    const waiter = this.waiting.get(message.id as number);
    this.waiting.delete(message.id as number);
    if (typeof message.error === "string") waiter?.reject(new Error(message.error));
    else waiter?.resolve(message.result);
  }

  private lose(): void {
    this.child = undefined;
    for (const waiter of this.waiting.values()) waiter.reject(new Error("The agent's extensions were reloaded or stopped"));
    this.waiting.clear();
  }

  private async connected(): Promise<Socket> {
    if (!this.child) {
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          clearTimeout(timer);
          this.arrivals.delete(done);
          resolve();
        };
        const timer = setTimeout(() => {
          this.arrivals.delete(done);
          reject(new Error("The agent's process does not run extension apps"));
        }, this.connectTimeoutMs);
        this.arrivals.add(done);
      });
    }
    return this.child ?? this.connected();
  }

  private async ask(request: Record<string, unknown>): Promise<unknown> {
    const socket = await this.connected();
    const requestId = this.nextId++;
    return new Promise((resolve, reject) => {
      // The child gives an extension its own limit and says so; this one is for a child that hangs.
      const timer = setTimeout(() => {
        this.waiting.delete(requestId);
        reject(new Error("The agent's process did not answer"));
      }, EXTENSION_APP_CALL_TIMEOUT_MS + 5_000);
      const settle = <T>(end: (value: T) => void) => (value: T) => {
        clearTimeout(timer);
        end(value);
      };
      this.waiting.set(requestId, { resolve: settle(resolve), reject: settle(reject) });
      socket.write(`${JSON.stringify({ ...request, requestId })}\n`);
    });
  }
}
