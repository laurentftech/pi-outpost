/**
 * "Connect a phone": pairing a device with a code shown on screen, the list of paired devices,
 * and sharing the server on the tailnet so that a phone can reach it.
 *
 * HTTP routes rather than WebSocket messages: `pi-outpost pair` uses them too, and a socket
 * would open a project to ask. All but `/pair` want the shared token from the standalone
 * interface, so a paired phone cannot pair another, and neither can a page embedding the widget.
 */
import { Socket } from "node:net";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { deviceName, DeviceStore, PairingCodes, type Device } from "./devices.ts";
import { Tailscale, type TailscaleState } from "./tailscale.ts";

/** Who a request speaks for. */
export type Credential = { kind: "shared" } | { kind: "device"; device: Device };

export interface PhoneAccessOptions {
  agentDir: string;
  port: () => number;
  /** Whether Tailscale can forward to this server at all. */
  canShare: boolean;
  /** The close code that sends a client to the token screen. */
  closeCode: number;
  /** False where the operator turned "Connect a phone" off: nothing is paired, shared or let in by it. */
  enabled: boolean;
  tailscale?: Tailscale;
}

export interface RouteChecks {
  authenticate: (req: FastifyRequest) => Credential | undefined;
  hostAllowed: (host: string | undefined) => boolean;
  originAllowed: (origin: string) => boolean;
  fromOwnInterface: (req: FastifyRequest) => boolean;
}

/** What Settings shows of sharing. `stale`: shared from a port this server has left. */
export type SharingState = (TailscaleState | { state: "own-address" }) & { sharedAt?: string; stale?: string };

/** Behind Tailscale every client has the same address, so the limit is the server's. */
const PAIRINGS_PER_MINUTE = 20;
const REQUESTS_PER_MINUTE = 240;
/** A device removed by another server on the same agent directory is noticed within this. */
const SWEEP_MS = 10_000;
/** How long a closed client has to leave by itself. */
const CLOSE_GRACE_MS = 2_000;
const WARM_UP_MS = 20_000;
const TURNED_OFF = "Connecting a phone is turned off on this server (server.connectPhone in its configuration).";

export class PhoneAccess {
  readonly devices: DeviceStore;
  private readonly codes = new PairingCodes();
  private readonly tailscale: Tailscale;
  private readonly sockets = new Map<WebSocket, { device?: string; origin?: string }>();
  /** One change of Tailscale's configuration at a time. */
  private changing: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: PhoneAccessOptions) {
    this.devices = new DeviceStore(options.agentDir);
    this.tailscale = options.tailscale ?? new Tailscale();
    if (!options.enabled) {
      // Turned off with an address still shared: nothing is let in by it, but Tailscale goes on forwarding.
      const shared = this.devices.shares().filter((share) => share.ours);
      for (const share of shared) console.warn(`[server] connecting a phone is turned off, but Tailscale may still forward ${share.origin} to port ${share.port}: stop it with "tailscale serve --https=${new URL(share.origin).port || 443} off"`);
      return;
    }
    if (this.devices.error) console.error(`[server] paired devices are refused: ${this.devices.error}`);
    setInterval(() => this.closeRemoved(), SWEEP_MS).unref();
  }

  /** The paired device a token belongs to. */
  deviceOf(token: string): Device | undefined {
    return this.options.enabled ? this.devices.check(token) : undefined;
  }

  private share() {
    if (!this.options.enabled) return undefined;
    const port = this.options.port();
    return this.devices.shares().find((share) => share.port === port);
  }

  sharesOrigin(origin: string): boolean {
    return this.share()?.origin === origin;
  }

  sharesHost(hostname: string): boolean {
    const share = this.share();
    return share !== undefined && new URL(share.origin).hostname === hostname;
  }

  /** Remember what a connection rests on, so that taking it away closes it. */
  track(socket: WebSocket, credential: Credential, origin: string | undefined): void {
    this.sockets.set(socket, { ...(credential.kind === "device" ? { device: credential.device.id } : {}), ...(origin ? { origin } : {}) });
    socket.on("close", () => this.sockets.delete(socket));
  }

  private closeWhere(match: (held: { device?: string; origin?: string }) => boolean, code: number, reason: string): void {
    for (const [socket, held] of this.sockets) {
      if (!match(held)) continue;
      this.sockets.delete(socket);
      socket.close(code, reason);
      // A client that ignores the close keeps neither its terminals nor its project.
      setTimeout(() => socket.terminate(), CLOSE_GRACE_MS).unref();
    }
  }

  private closeRemoved(): void {
    if ([...this.sockets.values()].every((held) => held.device === undefined)) return;
    const paired = new Set(this.devices.list().map((device) => device.id));
    this.closeWhere((held) => held.device !== undefined && !paired.has(held.device), this.options.closeCode, "device removed");
  }

  private async sharing(): Promise<SharingState> {
    if (!this.options.canShare) return { state: "own-address" };
    const share = this.share();
    const state = await this.tailscale.inspect(this.options.port());
    // Shared as far as Tailscale says now, not as far as was recorded: it may have been undone there.
    if (share && state.state === "ready" && state.served && state.origin === share.origin) return { ...state, sharedAt: share.origin };
    const stale = share ? undefined : await this.staleShare();
    return { ...state, ...(stale ? { stale: stale.origin } : {}) };
  }

  /** An address of ours left pointing at a port where nothing answers: this server's before it moved. */
  private async staleShare() {
    for (const share of this.devices.shares()) {
      if (share.ours && share.port !== this.options.port() && !(await answers(share.port))) return share;
    }
    return undefined;
  }

  private serialised<T>(change: () => Promise<T>): Promise<T> {
    const next = this.changing.then(change, change);
    this.changing = next.catch(() => {});
    return next;
  }

  private async turnOn(): Promise<{ message: string } | undefined> {
    const port = this.options.port();
    const stale = this.share() ? undefined : await this.staleShare();
    if (stale) {
      const failed = await this.tailscale.unshare(stale.origin, stale.port);
      if (failed) return failed;
      this.devices.setShare([stale.port], undefined);
    }
    const shared = await this.tailscale.share(port);
    if ("message" in shared) return shared;
    const before = this.share();
    const ours = shared.turnedOn || (before?.origin === shared.origin && before.ours);
    this.devices.setShare([], { origin: shared.origin, port, ours });
    // The first request makes Tailscale fetch a certificate: better this one than the phone's.
    // Its outcome decides nothing - this machine may not resolve its own tailnet name.
    await fetch(new URL("/health", shared.origin), { signal: AbortSignal.timeout(WARM_UP_MS) }).catch(() => {});
    return undefined;
  }

  private async turnOff(): Promise<{ message: string } | undefined> {
    const share = this.share();
    if (!share) return undefined;
    if (share.ours) {
      const failed = await this.tailscale.unshare(share.origin, share.port);
      if (failed) return failed;
    }
    this.devices.setShare([share.port], undefined);
    this.closeWhere((held) => held.origin === share.origin, 1001, "no longer shared");
    return undefined;
  }

  register(app: FastifyInstance, checks: RouteChecks): void {
    const limit = (max: number, name: string) => ({ rateLimit: { max, timeWindow: "1 minute", keyGenerator: () => name, hook: "preHandler" as const } });
    const local = async (req: FastifyRequest, reply: FastifyReply) => {
      reply.header("Cache-Control", "no-store");
      const origin = req.headers.origin;
      if (!checks.hostAllowed(req.headers.host) || (origin !== undefined && !checks.originAllowed(origin))) return reply.code(403).send({ error: "forbidden" });
      if (!this.options.enabled) return reply.code(403).send({ error: "turned-off", message: TURNED_OFF });
    };
    const credentials = new WeakMap<FastifyRequest, Credential>();
    const authenticated = async (req: FastifyRequest, reply: FastifyReply) => {
      const credential = checks.authenticate(req);
      if (!credential) return reply.code(401).send({ error: "unauthorized" });
      credentials.set(req, credential);
    };
    const owner = async (req: FastifyRequest, reply: FastifyReply) => {
      if (credentials.get(req)?.kind !== "shared" || !checks.fromOwnInterface(req)) {
        return reply.code(403).send({ error: "forbidden", message: "Only the server's own interface, with its access token, can do this." });
      }
    };
    const storeReady = async (_req: FastifyRequest, reply: FastifyReply) => {
      const error = this.devices.error;
      if (error) return reply.code(503).send({ error: "unavailable", message: error });
    };
    const managed = { config: limit(REQUESTS_PER_MINUTE, "devices"), bodyLimit: 4096 };

    app.post("/pair", { onRequest: [local, storeReady], config: limit(PAIRINGS_PER_MINUTE, "pair"), bodyLimit: 4096 }, async (req, reply) => {
      const code = (req.body as { code?: unknown } | null | undefined)?.code;
      if (typeof code !== "string" || !this.codes.redeem(code)) return reply.code(401).send({ error: "unauthorized" });
      const { device, token } = this.devices.add(deviceName(req.headers["user-agent"]));
      console.log(`[server] paired a device: ${device.name}`);
      return { token, device };
    });

    app.get("/devices", { ...managed, onRequest: [local, authenticated] }, async (req) => {
      const credential = credentials.get(req)!;
      if (credential.kind === "device") return { access: "device", device: credential.device };
      const error = this.devices.error;
      return { access: "shared", devices: this.devices.list(), ...(error ? { error } : {}) };
    });

    app.post("/devices/code", { ...managed, onRequest: [local, authenticated, owner, storeReady] }, async () => {
      const sharedAt = this.options.canShare && this.share() ? (await this.sharing()).sharedAt : undefined;
      return { ...this.codes.issue(), ...(sharedAt ? { address: sharedAt } : {}) };
    });

    app.post("/devices/remove", { ...managed, onRequest: [local, authenticated, storeReady] }, async (req, reply) => {
      const credential = credentials.get(req)!;
      const id = (req.body as { id?: unknown } | null | undefined)?.id;
      const own = credential.kind === "device" && credential.device.id === id;
      if (!own && (credential.kind !== "shared" || !checks.fromOwnInterface(req))) return reply.code(403).send({ error: "forbidden" });
      if (typeof id !== "string" || !this.devices.remove(id)) return reply.code(404).send({ error: "not-found" });
      this.closeRemoved();
      return { removed: id };
    });

    app.get("/devices/sharing", { ...managed, onRequest: [local, authenticated, owner] }, () => this.sharing());

    app.post("/devices/sharing", { ...managed, onRequest: [local, authenticated, owner, storeReady] }, async (req, reply) => {
      const on = (req.body as { on?: unknown } | null | undefined)?.on;
      if (typeof on !== "boolean") return reply.code(400).send({ error: "invalid" });
      if (!this.options.canShare) return reply.code(409).send({ error: "unavailable", message: "This server has an address of its own: Tailscale cannot forward to it." });
      const failed = await this.serialised(() => (on ? this.turnOn() : this.turnOff()));
      if (failed) return reply.code(502).send({ error: "tailscale", message: failed.message });
      return this.sharing();
    });
  }
}

/** Whether anything listens on a local port. */
function answers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new Socket();
    const done = (listening: boolean) => {
      socket.destroy();
      resolve(listening);
    };
    socket.setTimeout(1_000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.connect(port, "127.0.0.1");
  });
}
