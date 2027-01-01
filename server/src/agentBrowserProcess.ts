/**
 * The browser the agent drives, as a process: which one, how it is started and spoken to, its only way
 * out, and its end. What is done with a page is in `agentBrowser.ts`.
 *
 * It is an installed Edge, Chrome, Chromium or Brave, without a window, spoken to over
 * `--remote-debugging-pipe`: no port another program could take over. Its profile is empty, and thrown
 * away with it. Its only way out is a proxy of this process, which knows one address: the one the user
 * accepted. Requests are intercepted as well, but interception misses some of a page's ways out
 * (WebRTC, a WebSocket): the proxy is the boundary.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, readdir } from "node:fs/promises";
import { createServer, request as httpRequest, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { homedir, hostname, tmpdir } from "node:os";
import path from "node:path";
import { mcpServerEnvironment } from "./mcpServerEnvironment.ts";
import { removeTree } from "./removeTree.ts";
import { contained, refuseProtocolSwitch, writeRelayedHead } from "./relayedAnswer.ts";

/** A message of the browser's protocol, which has no types here. */
export type Json = Record<string, any>;

export type BrowserKind = "edge" | "chrome" | "chromium" | "brave";

const local = (...parts: string[]) => path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), "AppData", "Local"), ...parts);
const onPath = (name: string) =>
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((entry) => path.join(entry, name));

/** Where each kind is installed, in the order they are chosen. */
function candidates(platform: NodeJS.Platform): Array<[BrowserKind, string]> {
  if (platform === "darwin") {
    const inApplications = (file: string) => [path.join("/Applications", file), path.join(homedir(), "Applications", file)];
    return [
      ...inApplications("Microsoft Edge.app/Contents/MacOS/Microsoft Edge").map((file) => ["edge", file] as [BrowserKind, string]),
      ...inApplications("Google Chrome.app/Contents/MacOS/Google Chrome").map((file) => ["chrome", file] as [BrowserKind, string]),
      ...inApplications("Chromium.app/Contents/MacOS/Chromium").map((file) => ["chromium", file] as [BrowserKind, string]),
      ...inApplications("Brave Browser.app/Contents/MacOS/Brave Browser").map((file) => ["brave", file] as [BrowserKind, string]),
    ];
  }
  if (platform === "win32") {
    const everywhere = (file: string) => ["C:\\Program Files (x86)", "C:\\Program Files", local()].map((base) => path.join(base, file));
    return [
      ...everywhere("Microsoft\\Edge\\Application\\msedge.exe").map((file) => ["edge", file] as [BrowserKind, string]),
      ...everywhere("Google\\Chrome\\Application\\chrome.exe").map((file) => ["chrome", file] as [BrowserKind, string]),
      ...everywhere("Chromium\\Application\\chrome.exe").map((file) => ["chromium", file] as [BrowserKind, string]),
      ...everywhere("BraveSoftware\\Brave-Browser\\Application\\brave.exe").map((file) => ["brave", file] as [BrowserKind, string]),
    ];
  }
  const names: Array<[BrowserKind, string]> = [
    ["edge", "microsoft-edge"], ["edge", "microsoft-edge-stable"], ["chrome", "google-chrome"], ["chrome", "google-chrome-stable"],
    ["chromium", "chromium"], ["chromium", "chromium-browser"], ["brave", "brave-browser"],
  ];
  return names.flatMap(([kind, name]) => onPath(name).map((file) => [kind, file] as [BrowserKind, string]));
}

export interface InstalledBrowser {
  kind: BrowserKind;
  file: string;
}

export function installedBrowsers(platform: NodeJS.Platform = process.platform, exists: (file: string) => boolean = existsSync): InstalledBrowser[] {
  return candidates(platform).filter(([, file]) => exists(file)).map(([kind, file]) => ({ kind, file }));
}

/** The kind a client's `User-Agent` names, among those that can be driven. */
export function kindOf(userAgent: string | undefined): BrowserKind | undefined {
  if (!userAgent) return undefined;
  return /\bEdg\w*\//.test(userAgent) ? "edge" : /\bChrome\//.test(userAgent) ? "chrome" : undefined;
}

/**
 * The browser to drive: the named one, else the installed one of the kind in which the user accepted
 * the page, else the first installed.
 */
export function browserToDrive(options: { executable?: string; userAgent?: string; installed?: InstalledBrowser[] }): string | undefined {
  if (options.executable) return options.executable;
  const installed = options.installed ?? installedBrowsers();
  const kind = kindOf(options.userAgent);
  return (installed.find((browser) => browser.kind === kind) ?? installed[0])?.file;
}

// --- Profiles ------------------------------------------------------------------------------

const PREFIX = "pi-outpost-browser-";
/** A process number means something on one machine only: containers may share a temporary folder. */
const machine = () => createHash("sha256").update(hostname()).digest("hex").slice(0, 8);

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Removes the profiles of servers that were killed: one ended from outside runs no exit handler.
 * `starting`: this process has no browser yet, so a profile under its own number is an earlier one's —
 * in a container, every server is number 1.
 */
export async function removeAbandonedProfiles({ starting = false, directory = tmpdir() } = {}): Promise<void> {
  const own = `${PREFIX}${machine()}-`;
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    const pid = name.startsWith(own) ? Number(/^(\d+)-/.exec(name.slice(own.length))?.[1]) : Number.NaN;
    if (!Number.isInteger(pid) || (running(pid) && !(starting && pid === process.pid))) continue;
    await removeTree(path.join(directory, name), { maxRetries: 3, retryDelay: 200 }).catch(() => {});
  }
}

// --- The way out ---------------------------------------------------------------------------

const bare = (host: string) => host.replace(/^\[|\]$/g, "").toLowerCase();

/** Relays to `origin` alone, and refuses the rest; with no origin (a file of the project), refuses all. */
export async function startWayOut(origin: string | undefined, refused: (address: string) => void): Promise<Server> {
  const accepted = origin === undefined ? undefined : new URL(origin);
  const allowed = (host: string, port: number) => accepted !== undefined && bare(host) === bare(accepted.hostname) && port === Number(accepted.port || 80);
  const server = createServer((req, res) =>
    void contained(res, () => {
      const url = URL.canParse(req.url ?? "") ? new URL(req.url!) : undefined;
      if (!accepted || url?.protocol !== "http:" || !allowed(url.hostname, Number(url.port || 80))) {
        if (url) refused(url.host);
        res.writeHead(403).end();
        return;
      }
      // To the accepted address as the user saw it: only the path is the page's.
      const out = httpRequest({ host: bare(accepted.hostname), port: Number(accepted.port || 80), path: `${url.pathname}${url.search}`, method: req.method, headers: req.headers }, (answer) => {
        if (writeRelayedHead(answer, res, answer.headers)) answer.pipe(res);
      });
      refuseProtocolSwitch(out, res);
      out.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
      res.on("close", () => out.destroy());
      req.pipe(out);
    }),
  );
  server.on("connect", (req, socket) => {
    socket.on("error", () => {});
    const url = URL.canParse(`http://${req.url}`) ? new URL(`http://${req.url}`) : undefined;
    // Without a port in it, `URL` has dropped the 80 of `host:80`.
    const port = Number(url?.port || 80);
    if (!url || !allowed(url.hostname, port)) {
      if (url) refused(`${url.hostname}:${port}`);
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const out = connect({ host: bare(url.hostname), port }, () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      out.pipe(socket).pipe(out);
    });
    out.on("error", () => socket.destroy());
    out.on("close", () => socket.destroy());
    socket.on("close", () => out.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  return server;
}

// --- The process ---------------------------------------------------------------------------

/** How long the browser has to answer one command. */
const ANSWER_MS = 20_000;
/** And its first one, once started: on a machine where it never ran, it can take more than twenty seconds. */
const START_MS = 60_000;

export class BrowserSilentError extends Error {}

export interface LaunchOptions {
  file: string;
  /** The one address the page may reach; absent for a page of the project. */
  origin?: string;
  onEvent(event: Json): void;
  /** Once, when the browser is gone for whatever reason but `close`. */
  onEnd(why: string): void;
  onRefused(address: string): void;
  answerMs?: number;
}

export class BrowserProcess {
  private next = 0;
  private buffer = "";
  private readonly waiting = new Map<number, { resolve(value: Json): void; reject(error: Error): void }>();
  private ended: string | undefined;
  /** The last of what it wrote for a person: why it would not start. */
  private complaint = "";
  private closing: Promise<void> | undefined;
  readonly exited: Promise<void>;
  private readonly child: ChildProcess;
  private readonly profile: string;
  private readonly wayOut: Server;
  private readonly options: LaunchOptions;
  /** The server ending on its own feet takes the browser and its profile with it. */
  private readonly onExit = () => {
    this.kill();
    try {
      rmSync(this.profile, { recursive: true, force: true });
    } catch {
      // Still held by a process on its way out: the next start removes it.
    }
  };

  /** All of it: on Linux and macOS, its other processes outlive the first one for a moment and go on writing. */
  private kill(): void {
    if (process.platform !== "win32" && this.child.pid !== undefined) {
      try {
        process.kill(-this.child.pid, "SIGKILL");
        return;
      } catch {
        // No such group: it is gone, or never was.
      }
    }
    this.child.kill("SIGKILL");
  }

  static async launch(options: LaunchOptions): Promise<BrowserProcess> {
    await removeAbandonedProfiles();
    const wayOut = await startWayOut(options.origin, options.onRefused);
    try {
      const profile = await mkdtemp(path.join(tmpdir(), `${PREFIX}${machine()}-${process.pid}-`));
      return new BrowserProcess(options, profile, wayOut);
    } catch (error) {
      wayOut.close();
      throw error;
    }
  }

  private constructor(options: LaunchOptions, profile: string, wayOut: Server) {
    this.options = options;
    this.profile = profile;
    this.wayOut = wayOut;
    this.child = spawn(
      options.file,
      [
        "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-component-extensions-with-background-pages", "--disable-background-networking", "--disable-component-update",
        "--disable-domain-reliability", "--disable-breakpad", "--no-pings", "--disable-sync", "--use-mock-keychain", "--password-store=basic", "--mute-audio",
        `--proxy-server=http://127.0.0.1:${(wayOut.address() as AddressInfo).port}`, "--proxy-bypass-list=<-loopback>",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
        "about:blank",
      ],
      // Not the server's own environment: it holds the providers' keys.
      { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], env: mcpServerEnvironment(), windowsHide: true, detached: process.platform !== "win32" },
    );
    process.once("exit", this.onExit);
    this.exited = new Promise((resolve) => {
      this.child.once("error", (error) => {
        this.end(error.message);
        resolve();
      });
      this.child.once("exit", (code, signal) => {
        // Its last words may still be on their way.
        setTimeout(() => this.end(`it ended by itself (${code ?? signal})${this.complaint ? `, saying: ${this.complaint}` : ""}`), 50);
        resolve();
      });
    });
    this.child.stderr?.setEncoding("utf8").on("data", (data: string) => {
      const fatal = /^.*(?:FATAL|No usable sandbox).*$/m.exec(data)?.[0];
      if (fatal) this.complaint = fatal.replace(/^\[[^\]]*\]\s*/, "").slice(0, 400);
    });
    const [, , , input, output] = this.child.stdio as unknown as [null, null, null, NodeJS.WritableStream, NodeJS.ReadableStream];
    input.on("error", () => {});
    output.on("error", () => {});
    output.setEncoding("utf8");
    output.on("data", (data: string) => this.receive(data));
  }

  private receive(data: string): void {
    this.buffer += data;
    for (let at = this.buffer.indexOf("\0"); at !== -1; at = this.buffer.indexOf("\0")) {
      const message = JSON.parse(this.buffer.slice(0, at)) as Json;
      this.buffer = this.buffer.slice(at + 1);
      if (message.id === undefined) {
        if (!this.ended) this.options.onEvent(message);
        continue;
      }
      const entry = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      if (message.error) entry?.reject(new Error(message.error.message));
      else entry?.resolve(message.result);
    }
  }

  send(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    if (this.ended) return Promise.reject(new Error(this.ended));
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const late = setTimeout(() => {
        this.waiting.delete(id);
        reject(new BrowserSilentError(`it did not answer (${method})`));
      }, id === 1 ? START_MS : (this.options.answerMs ?? ANSWER_MS));
      const settled = <T>(then: (value: T) => void) => (value: T) => {
        clearTimeout(late);
        then(value);
      };
      this.waiting.set(id, { resolve: settled(resolve), reject: settled(reject) });
      (this.child.stdio[3] as NodeJS.WritableStream).write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  private end(why: string, told = true): void {
    if (this.ended) return;
    this.ended = why;
    for (const entry of this.waiting.values()) entry.reject(new Error(why));
    this.waiting.clear();
    if (told) this.options.onEnd(why);
  }

  /** Ends the browser, and resolves once neither its process nor its profile remain. */
  close(): Promise<void> {
    this.closing ??= (async () => {
      this.end("the browser was closed", false);
      this.kill();
      this.wayOut.close();
      this.wayOut.closeAllConnections();
      await this.exited;
      // Its child processes let go of their files a moment after it.
      for (let i = 0; i < 10 && existsSync(this.profile); i++) {
        await removeTree(this.profile, { maxRetries: 10, retryDelay: 200 }).catch(() => {});
        // One more of them could have written it again.
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      process.removeListener("exit", this.onExit);
    })();
    return this.closing;
  }
}
