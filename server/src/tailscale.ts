/**
 * Sharing the server on the user's tailnet with `tailscale serve`.
 *
 * Reading is free; turning on or off happens only when asked. Two things are never done: exposing
 * an address to the internet (Funnel), and touching what Tailscale serves for something else. The
 * outputs parsed here were recorded by `scripts/probes/tailscale-serve.mjs`.
 */
import { execFile } from "node:child_process";
import path from "node:path";

export interface TailscaleAnswer {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run `tailscale` with these arguments; undefined when there is no such program. */
export type RunTailscale = (args: string[], timeoutMs: number) => Promise<TailscaleAnswer | undefined>;

export type TailscaleState =
  /** `origin` is where it would be shared, or already is (`served`). */
  | { state: "ready"; origin: string; served: boolean }
  | { state: "not-installed" | "stopped" | "signed-out" | "no-certificates" }
  /** Nothing we can act on, in Tailscale's words or ours. */
  | { state: "unavailable"; message: string };

const READ_TIMEOUT_MS = 10_000;
const SERVE_TIMEOUT_MS = 30_000;
/** Tried in order: the bare address first, then the two ports Tailscale documents beside it. */
const HTTPS_PORTS = [443, 8443, 10000];

/**
 * Where the program may be. A server started from the desktop often has a short PATH, and the
 * macOS application keeps its command line inside its bundle. `PI_OUTPOST_TAILSCALE` names
 * another place; a `.mjs` there runs under Node, which is how the tests stand in for it.
 */
export function tailscaleCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): { command: string; before: string[] }[] {
  const chosen = env.PI_OUTPOST_TAILSCALE;
  if (chosen) return [chosen.endsWith(".mjs") ? { command: process.execPath, before: [chosen] } : { command: chosen, before: [] }];
  const places = ["tailscale"];
  if (platform === "darwin") places.push("/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale");
  if (platform === "win32") places.push(path.win32.join(env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe"));
  return places.map((command) => ({ command, before: [] }));
}

export const runTailscale: RunTailscale = async (args, timeoutMs) => {
  for (const { command, before } of tailscaleCandidates(process.platform, process.env)) {
    const answer = await new Promise<TailscaleAnswer | undefined>((resolve) => {
      const child = execFile(
        command,
        [...before, ...args],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, TAILSCALE_BE_CLI: "1" } },
        (error, stdout, stderr) => {
          if (error && (error as NodeJS.ErrnoException).code === "ENOENT") return resolve(undefined);
          if (error?.killed) return resolve({ code: 1, stdout, stderr: `${stdout}${stderr}`.trim() || `tailscale did not answer within ${timeoutMs / 1000} s` });
          resolve({ code: error ? 1 : 0, stdout, stderr: stderr || (error && !stdout ? error.message : "") });
        },
      );
      // Nothing here can answer a question it might ask.
      child.stdin?.end();
    });
    if (answer) return answer;
  }
  return undefined;
};

interface ServeConfig {
  TCP?: Record<string, unknown>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  /** `tailscale serve` left running in a terminal keeps its own. */
  Foreground?: Record<string, ServeConfig>;
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const said = (answer: TailscaleAnswer): string => (answer.stderr.trim() || answer.stdout.trim() || "tailscale failed without saying why");

/** Whether a Serve target is this server. */
function reaches(proxy: string | undefined, port: number): boolean {
  if (!proxy) return false;
  try {
    const url = new URL(proxy.includes("://") ? proxy : `http://${proxy}`);
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && Number(url.port || 80) === port && url.pathname === "/";
  } catch {
    return false;
  }
}

const originOf = (dns: string, httpsPort: number): string => `https://${dns}${httpsPort === 443 ? "" : `:${httpsPort}`}`;
const httpsPortOf = (origin: string): number => Number(new URL(origin).port || 443);

/** The HTTPS ports this server is served on, whether one of them is public, and a port free for it. */
function readServe(config: ServeConfig, dns: string, port: number): { served: number[]; funnelled: boolean; free?: number } {
  const layers = [config, ...Object.values(config.Foreground ?? {})];
  const isPublic = (httpsPort: number) => layers.some((layer) => layer.AllowFunnel?.[`${dns}:${httpsPort}`] === true);
  let funnelled = false;
  const served: number[] = [];
  for (const layer of layers) {
    for (const [address, web] of Object.entries(layer.Web ?? {})) {
      const httpsPort = Number(address.slice(address.lastIndexOf(":") + 1));
      const https = (layer.TCP?.[String(httpsPort)] as { HTTPS?: boolean } | undefined)?.HTTPS === true;
      if (!https || address !== `${dns}:${httpsPort}` || !reaches(web.Handlers?.["/"]?.Proxy, port)) continue;
      if (isPublic(httpsPort)) funnelled = true;
      else served.push(httpsPort);
    }
  }
  const free = HTTPS_PORTS.find((candidate) => !isPublic(candidate) && layers.every((layer) => layer.TCP?.[String(candidate)] === undefined));
  return { served, funnelled, ...(free === undefined ? {} : { free }) };
}

export class Tailscale {
  constructor(private readonly run: RunTailscale = runTailscale) {}

  private async serveConfig(): Promise<ServeConfig | { message: string }> {
    const answer = await this.run(["serve", "status", "--json"], READ_TIMEOUT_MS);
    if (!answer || answer.code !== 0) return { message: answer ? said(answer) : "tailscale is gone" };
    return (parseObject(answer.stdout) as ServeConfig | undefined) ?? { message: "tailscale serve status gave an answer pi-outpost cannot read" };
  }

  /** What stands between this server and the tailnet. Changes nothing. */
  async inspect(port: number): Promise<TailscaleState> {
    const answer = await this.run(["status", "--json"], READ_TIMEOUT_MS);
    if (!answer) return { state: "not-installed" };
    const status = parseObject(answer.stdout);
    const backend = status?.BackendState;
    if (backend === "NeedsLogin") return { state: "signed-out" };
    if (backend === "Stopped" || backend === "NoState") return { state: "stopped" };
    if (!status || answer.code !== 0) {
      // With the application closed, the command line only says it cannot reach it.
      return /is Tailscale running|failed to connect|isn't running|not running/i.test(said(answer)) ? { state: "stopped" } : { state: "unavailable", message: said(answer) };
    }
    if (backend !== "Running") return { state: "unavailable", message: `Tailscale is not ready (${String(backend)}). Try again in a moment.` };
    const dns = (status.Self as { DNSName?: unknown } | undefined)?.DNSName;
    const certificates = status.CertDomains;
    if (typeof dns !== "string" || dns === "" || !Array.isArray(certificates) || certificates.length === 0) return { state: "no-certificates" };
    const name = dns.replace(/\.$/, "").toLowerCase();
    const config = await this.serveConfig();
    if ("message" in config) return { state: "unavailable", message: config.message };
    const { served, funnelled, free } = readServe(config, name, port);
    if (served[0] !== undefined) return { state: "ready", origin: originOf(name, served[0]), served: true };
    if (funnelled) {
      return { state: "unavailable", message: "Tailscale Funnel already makes this server public on the internet. Turn Funnel off first." };
    }
    if (free === undefined) return { state: "unavailable", message: `Tailscale already serves something else on ports ${HTTPS_PORTS.join(", ")}.` };
    return { state: "ready", origin: originOf(name, free), served: false };
  }

  /** Share this server. Success is the mapping read back, never the command's word. */
  async share(port: number): Promise<{ origin: string; turnedOn: boolean } | { message: string }> {
    const before = await this.inspect(port);
    if (before.state !== "ready") return { message: before.state === "unavailable" ? before.message : `Tailscale is not ready: ${before.state}` };
    if (before.served) return { origin: before.origin, turnedOn: false };
    const answer = await this.run(["serve", "--bg", "--yes", `--https=${httpsPortOf(before.origin)}`, `http://127.0.0.1:${port}`], SERVE_TIMEOUT_MS);
    const after = await this.inspect(port);
    if (after.state === "ready" && after.served) return { origin: after.origin, turnedOn: true };
    return { message: answer ? said(answer) : "tailscale is gone" };
  }

  /** Stop serving `origin`, if it still leads to `port`. Anything else on it stays. */
  async unshare(origin: string, port: number): Promise<{ message: string } | undefined> {
    const address = new URL(origin);
    const served = async () => {
      const config = await this.serveConfig();
      if ("message" in config) return config;
      return readServe({ TCP: config.TCP, Web: config.Web }, address.hostname, port).served.includes(httpsPortOf(origin));
    };
    const before = await served();
    if (typeof before === "object") return before;
    if (!before) return undefined;
    const answer = await this.run(["serve", "--yes", `--https=${httpsPortOf(origin)}`, "--set-path=/", "off"], SERVE_TIMEOUT_MS);
    const after = await served();
    if (after === false) return undefined;
    return typeof after === "object" ? after : { message: answer ? said(answer) : "tailscale is gone" };
  }
}
