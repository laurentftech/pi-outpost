/**
 * The only way out of a confined shell under `sandbox.allowedHosts`.
 *
 * The runner runs each command with outbound traffic denied and this proxy as its only way out:
 * MXC as its `runtimeConfig.networkProxy`, setting `HTTPS_PROXY` and `HTTP_PROXY` itself;
 * Seatbelt and landstrip with the proxy's port open and those variables set by pi-outpost.
 * curl, git and npm follow them, and a direct connection is refused by the sandbox. The proxy relays a `CONNECT`, or a plain HTTP request, to a listed host and answers
 * anything else `403`, with the host and the key in the status line, so the model can tell the
 * user what to add rather than retry.
 *
 * The host is the boundary, not the port: a listed host is reachable on any port.
 *
 * A host is decided by its name, so a name is never trusted with an address: before dialing one
 * directly the proxy resolves it once and dials only an address outside the refused classes —
 * loopback, link-local, a cloud's metadata service, this machine's own addresses — or one the list
 * names itself. On a network that goes out through a proxy of its own (the server's `HTTPS_PROXY`),
 * an allowed connection goes through that parent, which resolves the name and owns its own policy.
 * An address that means something only from this machine never goes there: the list names it, and
 * it is dialed, or it is refused.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { BlockList, connect, createServer as createNetServer, isIP, type Server as NetServer, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { RELAY_HOST, startedRegistryRelay } from "./registryRelay.ts";
import { contained, refuseProtocolSwitch, writeRelayedHead } from "./relayedAnswer.ts";

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/i;

/** A host name (`registry.npmjs.org`), an IPv4 address, or `*.` and a name for the names under it. */
export function isAllowedHostPattern(pattern: string): boolean {
  const name = pattern.startsWith("*.") ? pattern.slice(2) : pattern;
  return name.length > 0 && name.length <= 253 && name.split(".").every((label) => HOST_LABEL.test(label));
}

/** Whether `host` is one `allowedHosts` names: exactly, or under a `*.` suffix (the suffix itself excluded). */
export function hostAllowed(host: string, allowedHosts: readonly string[]): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  return allowedHosts.some((pattern) => (pattern.startsWith("*.") ? name.endsWith(pattern.slice(1)) : name === pattern));
}

/** `host:port` of a `CONNECT` target, IPv6 brackets removed; undefined when it is not one. */
function connectTarget(url: string | undefined): { host: string; port: number } | undefined {
  const match = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(url ?? "");
  const port = Number(match?.[2]);
  return match && port > 0 && port < 65536 ? { host: match[1], port } : undefined;
}

// --- Reasons -------------------------------------------------------------------------------

/** Controls (C0, C1), zero-width and bidi characters: a run of them becomes one space. */
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]+/g;
const REASON_LENGTH = 500;

/**
 * A reason as it may be shown — to the model, a log, a user: a host in it is the command's choice.
 * Unseen characters become a space, `<` and `>` go, and it is cut to 500 UTF-16 units.
 */
export function cleanReason(text: string): string {
  let cleaned = text.replace(UNSEEN, " ").replace(/[<>]/g, "").trim();
  if (cleaned.length > REASON_LENGTH) {
    cleaned = cleaned.slice(0, REASON_LENGTH);
    // Never half a surrogate pair at the cut.
    if (/[\ud800-\udbff]$/.test(cleaned)) cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

/** The same, for an HTTP status line: ASCII only, as clients disagree on reading anything else. */
export function statusText(reason: string): string {
  return cleanReason(reason).replace(/[^\x20-\x7e]/g, "?");
}

/** Why a connection was refused: the cause decides what the model is told to do about it. */
export type RefusalCause = "unlisted" | "denied" | "address" | "parent-auth" | "parent-unreachable" | "parent-refused";

/** A refusal as told to a watcher: the host, its cause, and the reason already cleaned. */
export interface NetworkRefusal {
  host: string;
  cause: RefusalCause;
  reason: string;
}

// --- Addresses -----------------------------------------------------------------------------

function blocks(v4: readonly string[], v6: readonly string[]): BlockList {
  const list = new BlockList();
  for (const [entries, family] of [[v4, "ipv4"], [v6, "ipv6"]] as const) {
    for (const entry of entries) {
      const [address, prefix] = entry.split("/");
      if (prefix === undefined) list.addAddress(address, family);
      else list.addSubnet(address, Number(prefix), family);
    }
  }
  return list;
}

/** The classes of address a name may never lead to, the most telling first. */
const REFUSED_CLASSES: ReadonlyArray<readonly [string, BlockList]> = [
  // AWS, GCP, Azure (169.254.169.254), AWS over IPv6, Alibaba.
  ["cloud metadata", blocks(["169.254.169.254", "100.100.100.200"], ["fd00:ec2::254"])],
  ["unspecified", blocks(["0.0.0.0/8"], ["::"])],
  ["loopback", blocks(["127.0.0.0/8"], ["::1"])],
  ["link-local", blocks(["169.254.0.0/16"], ["fe80::/10"])],
  ["multicast", blocks(["224.0.0.0/4"], ["ff00::/8"])],
  ["broadcast", blocks(["255.255.255.255"], [])],
];

/**
 * An address as one spelling: brackets and a zone removed, IPv6 canonical, an IPv4-mapped IPv6
 * address as the IPv4 address it is, and IPv4 as the system's resolver reads it, though `isIP` does
 * not: `2130706433`, `127.1`, `0x7f.0.0.1`. Undefined when it is not an IP address.
 */
export function normalAddress(address: string): string | undefined {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const family = isIP(bare);
  if (family === 4) return bare;
  if (family !== 6) {
    // `URL` reads the same forms; only what could be one of them is given to it.
    if (!/^[0-9a-fx.]+$/i.test(bare) || !URL.canParse(`http://${bare}/`)) return undefined;
    const read = new URL(`http://${bare}/`).hostname;
    return isIP(read) === 4 ? read : undefined;
  }
  const canonical = new URL(`http://[${bare}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  return mapped ? dotted(mapped[1], mapped[2]) : canonical;
}

/** An IPv4 address from the two last groups of an IPv6 one. */
function dotted(high: string, low: string): string {
  const [first, second] = [parseInt(high, 16), parseInt(low, 16)];
  return [first >> 8, first & 255, second >> 8, second & 255].join(".");
}

/** This machine's own addresses, read each time: interfaces come and go. */
function ownAddresses(): Set<string> {
  const own = new Set<string>();
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const address = normalAddress(entry.address);
      if (address !== undefined) own.add(address);
    }
  }
  return own;
}

/** The class of address a name may not lead to, or undefined when the address may be dialed. */
export function refusedAddressClass(address: string, own: ReadonlySet<string> = ownAddresses()): string | undefined {
  const normal = normalAddress(address);
  if (normal === undefined) return "unparsable";
  // Through NAT64 (64:ff9b::/96, 64:ff9b:1::/96) an address leads to the IPv4 one it embeds.
  const nat64 = /^64:ff9b:(?:1:)?:(?:([0-9a-f]{1,4}):)?([0-9a-f]{1,4})$/.exec(normal);
  if (nat64) return refusedAddressClass(dotted(nat64[1] ?? "0", nat64[2]), own);
  const family = isIP(normal) === 4 ? "ipv4" : "ipv6";
  for (const [label, list] of REFUSED_CLASSES) if (list.check(normal, family)) return label;
  return own.has(normal) ? "this machine's own" : undefined;
}

// --- The parent proxy ----------------------------------------------------------------------

/** A proxy the server's own traffic goes through. Its credentials never leave this object. */
export interface ParentProxy {
  host: string;
  port: number;
  /** `host:port`: how it is named everywhere, never with its credentials. */
  label: string;
  /** `Basic …`, when its address carries a user and a password. */
  authorization?: string;
}

export interface ParentProxies {
  /** For a `CONNECT`: `HTTPS_PROXY`, else `HTTP_PROXY`, else `ALL_PROXY`. */
  https?: ParentProxy;
  /** For plain HTTP: `HTTP_PROXY`, else `HTTPS_PROXY`, else `ALL_PROXY`. */
  http?: ParentProxy;
  /** `NO_PROXY`'s entries, lowercased: the hosts dialed directly. */
  noProxy: readonly string[];
  /** Proxies named but not used (not `http://`, or not an address), without credentials. */
  ignored: readonly string[];
}

/** A variable, lowercase first as curl reads it; an empty one is none. */
function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env[name.toLowerCase()] || env[name.toUpperCase()] || undefined;
}

/** A proxy address as a URL: one without a scheme is `http://`, as curl reads it. */
function proxyUrl(value: string): URL | undefined {
  const text = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`;
  return URL.canParse(text) ? new URL(text) : undefined;
}

/** An `http://` proxy's port: 80 when it names none — or names 80, which `URL` drops. As `registryRelay.ts`. */
function proxyPort(url: URL): number {
  return Number(url.port) || 80;
}

/** Percent-decoded, leaving a `%` that encodes nothing as it is: `decodeURIComponent` throws on one. */
function decoded(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  });
}

/** The parent proxies the server's environment names. */
export function parentProxiesFrom(env: NodeJS.ProcessEnv): ParentProxies {
  const ignored: string[] = [];
  const parse = (value: string | undefined): ParentProxy | undefined => {
    if (value === undefined) return undefined;
    const url = proxyUrl(value);
    // An `@` and no account: a password cut short by a `#`, `/` or `?` of its own, part of it read
    // as the proxy's address. Naming that address would name the password.
    if (url === undefined || (value.includes("@") && !url.username && !url.password)) {
      ignored.push("an address that does not parse");
      return undefined;
    }
    if (url.protocol !== "http:") {
      ignored.push(`${url.protocol}//${url.host}`);
      return undefined;
    }
    const credentials = url.username || url.password ? `${decoded(url.username)}:${decoded(url.password)}` : undefined;
    return {
      host: url.hostname.replace(/^\[|\]$/g, ""),
      port: proxyPort(url),
      label: `${url.hostname}:${proxyPort(url)}`,
      ...(credentials !== undefined ? { authorization: `Basic ${Buffer.from(credentials).toString("base64")}` } : {}),
    };
  };
  const https = parse(variable(env, "https_proxy"));
  const http = parse(variable(env, "http_proxy"));
  const all = https ?? http ?? parse(variable(env, "all_proxy"));
  const noProxy = (variable(env, "no_proxy") ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return { ...(all ? { https: https ?? all, http: http ?? all } : {}), noProxy, ignored: [...new Set(ignored)] };
}

let serverParents: ParentProxies | undefined;

/** The server's own parent proxies, read once: its environment does not change. */
export function serverParentProxies(): ParentProxies {
  serverParents ??= parentProxiesFrom(process.env);
  return serverParents;
}

/**
 * Whether `NO_PROXY` sends `host` direct, read as curl reads it: `*` for every host; an entry for
 * that name and the names under it (a leading `.` or `*.` changes nothing); a port is ignored.
 */
export function noProxyMatches(host: string, entries: readonly string[]): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  return entries.some((raw) => {
    if (raw === "*") return true;
    let entry = raw.replace(/^\*?\./, "");
    if (entry.startsWith("[")) entry = entry.replace(/^\[([^\]]*)\](:\d+)?$/, "$1");
    else if (entry.split(":").length === 2) entry = entry.replace(/:\d+$/, "");
    return entry.length > 0 && (name === entry || name.endsWith(`.${entry}`));
  });
}

// --- The proxy -----------------------------------------------------------------------------

export interface EgressProxy {
  /** `http://127.0.0.1:<port>`, for `runtimeConfig.networkProxy`. */
  url: string;
  /** Tells `listener` every refusal from now on; the returned function stops it. */
  watchRefusals(listener: (refusal: NetworkRefusal) => void): () => void;
  close(): Promise<void>;
}

/** The answer to a connection to a host the list does not name: through, or refused and why. */
export type HostDecision =
  | { allowed: true }
  /** `askAgain`: nobody was there to answer. It stands for the connections waiting on it alone. */
  | { allowed: false; why: string; askAgain?: boolean };

export interface EgressProxyOptions {
  allowedHosts: readonly string[];
  /** Told of every refusal, with the line to log. Default: the server's console. */
  onRefused?: (line: string) => void;
  /** Told of every relayed `host:port`. */
  onRelayed?: (target: string) => void;
  /**
   * Asked about a host the list does not name, while the connection waits: the user decides
   * (`sandboxGrantBroker.ts`). Asked once per host for the proxy's life — every connection to it
   * waits on the same answer, and keeps it unless it says to ask again. Absent: such a host is refused at once.
   */
  ask?: (host: string) => Promise<HostDecision>;
  /** The proxies allowed connections go out through (`serverParentProxies()`). Absent: direct. */
  parent?: ParentProxies;
  /** Resolves a name for a direct connection. Default: the system's resolver. */
  lookup?: (host: string) => Promise<ReadonlyArray<{ address: string }>>;
  /** The class of address a name may not lead to. Default: `refusedAddressClass`. Tests only. */
  refusedAddress?: (address: string) => string | undefined;
}

/** How long a parent proxy has to answer a `CONNECT`. */
const PARENT_TIMEOUT_MS = 30_000;
/** The most a parent's answer to a `CONNECT` may hold before its blank line. */
const PARENT_HEAD_LIMIT = 64 * 1024;

/** `host:port` as a request names it: an IPv6 address in brackets. */
function authority(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

/** How long a connection has to open, to a host or to a parent: past it, it is given up. */
const CONNECT_TIMEOUT_MS = 30_000;

/**
 * A socket connecting to `addresses`, and nothing else: they are handed to Node as the answer to the
 * name, so it tries the next one while one stays silent (its Happy Eyeballs), as for any connection.
 */
function dial(addresses: readonly string[], port: number): Socket {
  if (addresses.length === 1) return connect({ host: addresses[0], port });
  const checked = addresses.map((address) => ({ address, family: isIP(address) }));
  return connect({ host: "checked.invalid", port, autoSelectFamily: true, lookup: (_name, _options, answer) => process.nextTick(answer, null, checked) });
}

/** Resolves once `socket` is connected; rejects when it fails, is destroyed meanwhile, or takes too long. */
function connected(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => socket.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })), CONNECT_TIMEOUT_MS);
    // Stays for the socket's life: an error between two owners is never an uncaught one.
    socket.on("error", reject);
    socket.once("close", () => {
      clearTimeout(timer);
      reject(new Error("closed before it was connected"));
    });
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** What a parent answered a `CONNECT`: a tunnel, with what it sent after its head, or a status. */
type ParentAnswer = { rest: Buffer } | { status: number; text: string; scheme?: string };

/** Asks `parent`, over a socket connected to it, for a tunnel to `target`. */
function parentConnect(socket: Socket, parent: ParentProxy, target: string): Promise<ParentAnswer> {
  return new Promise((resolve, reject) => {
    let head = Buffer.alloc(0);
    const timer = setTimeout(() => fail(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })), PARENT_TIMEOUT_MS);
    const onClose = () => fail(new Error("closed the connection without answering"));
    const settle = () => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", fail);
      socket.off("close", onClose);
    };
    const fail = (error: Error) => {
      settle();
      socket.destroy();
      reject(error);
    };
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) {
        if (head.length > PARENT_HEAD_LIMIT) fail(new Error("answered with an endless head"));
        return;
      }
      const lines = head.subarray(0, end).toString("latin1").split("\r\n");
      const status = /^HTTP\/1\.[01] (\d{3})(?: (.*))?$/.exec(lines[0]);
      if (!status) return fail(new Error("answered something that is not HTTP"));
      settle();
      const code = Number(status[1]);
      if (code >= 200 && code < 300) {
        socket.pause();
        return resolve({ rest: head.subarray(end + 4) });
      }
      const authenticate = lines.find((line) => /^proxy-authenticate:/i.test(line));
      socket.destroy();
      resolve({ status: code, text: status[2] ?? "", ...(authenticate ? { scheme: authenticate.slice(authenticate.indexOf(":") + 1).trim().split(/\s+/)[0] } : {}) });
    };
    socket.on("data", onData);
    socket.on("error", fail);
    socket.on("close", onClose);
    const auth = parent.authorization ? `Proxy-Authorization: ${parent.authorization}\r\n` : "";
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`);
  });
}

/** An error's code, else its message: what a reason says of a failure. */
function failureOf(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? (error as Error).message;
}

/** The same, message first; several addresses failing together have none. */
function detailOf(error: unknown): string {
  return (error as Error).message || failureOf(error);
}

export async function startEgressProxy(options: EgressProxyOptions): Promise<EgressProxy> {
  // Refusal reasons can include a remote host. Keep the default log independent of
  // attacker-controlled values; callers that need details can provide their own sink.
  const refused = options.onRefused ?? (() => console.log("Refused outbound connection"));
  const sockets = new Set<Socket>();
  const watchers = new Set<(refusal: NetworkRefusal) => void>();
  const relayed = (host: string, port: number) => options.onRelayed?.(`${host}:${port}`);
  const answers = new Map<string, Promise<HostDecision>>();
  const lookup = options.lookup ?? ((host: string) => dnsLookup(host, { all: true, verbatim: true }));
  const refusedAddress = options.refusedAddress ?? ((address: string) => refusedAddressClass(address));
  // The addresses the list names itself: reachable, by themselves and by a name leading to them.
  const listedAddresses = new Set(options.allowedHosts.map(normalAddress).filter((address): address is string => address !== undefined));
  const unlisted = (host: string) => `${host} is not in sandbox.allowedHosts`;
  /** Whether a connection to `host` goes through: the list, or the user's answer about it. */
  const decide = (host: string): Promise<HostDecision> => {
    if (hostAllowed(host, options.allowedHosts)) return Promise.resolve({ allowed: true });
    if (!options.ask) return Promise.resolve({ allowed: false, why: unlisted(host) });
    const name = host.toLowerCase();
    let answer = answers.get(name);
    if (!answer) {
      answer = options.ask(name).catch((error: unknown) => ({ allowed: false as const, why: `${host} could not be asked about: ${(error as Error).message}` }));
      answers.set(name, answer);
      void answer.then((decision) => {
        if (!decision.allowed && decision.askAgain) answers.delete(name);
      });
    }
    return answer;
  };
  /** Logs a refusal, tells the watchers, and returns its reason cleaned. */
  const refuse = (host: string, cause: RefusalCause, what: string, why: string): string => {
    const reason = cleanReason(why);
    refused(cleanReason(`[sandbox] network: refused ${cleanReason(what)} — ${reason}`));
    const refusal: NetworkRefusal = { host: cleanReason(host), cause, reason };
    for (const watcher of watchers) watcher(refusal);
    return reason;
  };
  /** A refusal of the list or the user: unlisted when nobody was asked, denied when someone was. */
  const refuseDecision = (host: string, what: string, why: string) => refuse(host, why === unlisted(host) ? "unlisted" : "denied", what, why);
  /**
   * Opens a socket for `owner`, a client's connection or its response: it goes with its owner and
   * with the proxy, even while still connecting. Left alone, it would outlive the command.
   */
  const open = async (owner: NodeJS.EventEmitter, socket: Socket): Promise<Socket> => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    owner.once("close", () => socket.destroy());
    await connected(socket);
    return socket;
  };
  /**
   * The parent for `host`, or undefined when it is dialed directly: what `NO_PROXY` names, and what
   * means something only from this machine. The parent's loopback or metadata service is not ours.
   */
  const parentFor = (host: string, kind: "https" | "http"): ParentProxy | undefined => {
    const parent = options.parent?.[kind];
    const literal = normalAddress(host);
    if (literal !== undefined ? refusedAddress(literal) !== undefined : /(^|\.)localhost\.?$/i.test(host)) return undefined;
    return parent && !noProxyMatches(host, options.parent!.noProxy) ? parent : undefined;
  };
  /**
   * The addresses `host` may be dialed at, resolved once; or the class that refused them all.
   * A failed resolution throws, as a failed connection does.
   */
  const addressesOf = async (host: string): Promise<{ addresses: string[] } | { refusedClass: string }> => {
    const literal = normalAddress(host);
    const candidates = literal !== undefined ? [literal] : (await lookup(host)).map((entry) => normalAddress(entry.address)).filter((address): address is string => address !== undefined);
    const addresses: string[] = [];
    let refusedClass: string | undefined;
    for (const address of new Set(candidates)) {
      const refusedAs = listedAddresses.has(address) ? undefined : refusedAddress(address);
      if (refusedAs === undefined) addresses.push(address);
      else refusedClass ??= refusedAs;
    }
    if (addresses.length > 0) return { addresses };
    if (refusedClass === undefined) throw Object.assign(new Error(`${host} resolves to no address`), { code: "ENOTFOUND" });
    return { refusedClass };
  };
  const addressReason = (host: string, refusedClass: string) =>
    `${host} leads only to ${/^[aeiou]/.test(refusedClass) ? "an" : "a"} ${refusedClass} address, which the sandbox never reaches by name`;

  const relayPlain = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    // Absolute-form requests: plain HTTP through the proxy, relayed to a listed host as a
    // tunnel is. Windows' TLS needs it: Schannel fetches a certificate's revocation list from
    // its authority over plain HTTP (`http://c.pki.goog/…`), and curl fails without it.
    const url = URL.canParse(request.url ?? "") ? new URL(request.url!) : undefined;
    // The user's registries, through the server, which adds their credentials (`registryRelay.ts`):
    // no host is reached from here, so there is nothing to ask about.
    if (url?.protocol === "http:" && url.hostname.toLowerCase() === RELAY_HOST) {
      const relay = startedRegistryRelay();
      if (!relay) {
        response.writeHead(404, "no registry relay", { "content-type": "text/plain", connection: "close" }).end("no registry relay\n");
        return;
      }
      (await relay).handle(request, response, `${url.pathname}${url.search}`, "proxy");
      return;
    }
    const what = `${request.method} ${request.url}`;
    const answer403 = (reason: string) => response.writeHead(403, statusText(reason), { "content-type": "text/plain", connection: "close" }).end(`${reason}\n`);
    const decision: HostDecision = url && url.protocol === "http:" ? await decide(url.hostname) : { allowed: false, why: unlisted(url?.hostname || String(request.url)) };
    if (!url || !decision.allowed) {
      const host = url?.hostname || String(request.url);
      answer403(refuseDecision(host, what, decision.allowed ? unlisted(host) : decision.why));
      return;
    }
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const port = Number(url.port) || 80;
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !/^proxy-/i.test(name)));
    const parent = parentFor(host, "http");
    /** 502: the status line says what could not be reached, the body why. */
    const fail502 = (status: string, why?: string) => {
      if (!response.headersSent) response.writeHead(502, statusText(status), { "content-type": "text/plain" });
      response.end(`${cleanReason(why === undefined ? status : `${status}: ${why}`)}\n`);
    };
    const gone = () => request.socket.destroyed;
    if (gone()) return;
    let socket: Socket;
    try {
      if (parent) socket = await open(response, connect({ host: parent.host, port: parent.port }));
      else {
        const resolved = await addressesOf(host);
        if (gone()) return;
        if ("refusedClass" in resolved) {
          answer403(refuse(host, "address", what, addressReason(host, resolved.refusedClass)));
          return;
        }
        socket = await open(response, dial(resolved.addresses, port));
      }
    } catch (error) {
      if (gone()) return;
      if (parent) fail502(refuse(host, "parent-unreachable", what, `the parent proxy ${parent.label} could not be reached for ${host}: ${failureOf(error)}`));
      else fail502(`${host} could not be reached`, detailOf(error));
      return;
    }
    // Over the socket already connected: to the parent, the absolute form a client sends a proxy; to
    // the address checked, the request as it is, keeping the name the client gave in `Host`.
    const upstream = httpRequest(
      {
        host: parent?.host ?? host,
        port: parent?.port ?? port,
        method: request.method,
        path: parent ? url.href : `${url.pathname}${url.search}`,
        // The parent is told one host, the one decided: never a `Host` of the command's choosing.
        headers: parent ? { ...headers, host: url.host, ...(parent.authorization ? { "proxy-authorization": parent.authorization } : {}) } : headers,
        createConnection: () => socket,
      },
      (answer) => {
        if (parent && answer.statusCode === 407) {
          answer.resume();
          const scheme = String(answer.headers["proxy-authenticate"] ?? "").split(/\s+/)[0];
          answer403(refuse(host, "parent-auth", what, `the parent proxy ${parent.label} asked for credentials (407${scheme ? `, ${scheme}` : ""}) for ${host}`));
          return;
        }
        relayed(host, port);
        if (writeRelayedHead(answer, response, answer.headers)) answer.pipe(response);
      },
    );
    refuseProtocolSwitch(upstream, response);
    upstream.on("error", (error) => {
      if (gone() || response.writableEnded) return;
      // Cut after its head: ending it would pass for a complete answer.
      if (response.headersSent) response.destroy();
      else if (parent) fail502(refuse(host, "parent-unreachable", what, `the parent proxy ${parent.label} could not be reached for ${host}: ${failureOf(error)}`));
      else fail502(`${host} could not be reached`, detailOf(error));
    });
    request.pipe(upstream);
  };
  const server: Server = createServer((request, response) => void contained(response, () => relayPlain(request, response)));
  const relayTunnel = async (request: IncomingMessage, client: Socket, head: Buffer): Promise<void> => {
    const target = connectTarget(request.url);
    const what = `CONNECT ${request.url}`;
    const answer = (status: number, reason: string) => client.end(`HTTP/1.1 ${status} ${statusText(reason)}\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${reason}\n`);
    // The connection waits while the user is asked: nothing is sent back before the answer.
    const decision: HostDecision = target ? await decide(target.host) : { allowed: false, why: unlisted(String(request.url)) };
    if (client.destroyed) return;
    if (!target || !decision.allowed) {
      const host = target?.host ?? String(request.url);
      answer(403, refuseDecision(host, what, decision.allowed ? unlisted(host) : decision.why));
      return;
    }
    const parent = parentFor(target.host, "https");
    let upstream: Socket;
    let early: Buffer = Buffer.alloc(0);
    try {
      if (parent) {
        upstream = await open(client, connect({ host: parent.host, port: parent.port }));
        const reply = await parentConnect(upstream, parent, authority(target.host, target.port));
        if (client.destroyed) return;
        if ("status" in reply) {
          if (reply.status === 407) answer(403, refuse(target.host, "parent-auth", what, `the parent proxy ${parent.label} asked for credentials (407${reply.scheme ? `, ${reply.scheme}` : ""}) for ${target.host}`));
          else if (reply.status === 403) answer(403, refuse(target.host, "parent-refused", what, `the parent proxy ${parent.label} refused ${target.host} (${reply.status} ${reply.text})`));
          else answer(502, cleanReason(`${target.host} could not be reached through the parent proxy ${parent.label}: ${reply.status} ${reply.text}`));
          return;
        }
        early = reply.rest;
      } else {
        const resolved = await addressesOf(target.host);
        if (client.destroyed) return;
        if ("refusedClass" in resolved) {
          answer(403, refuse(target.host, "address", what, addressReason(target.host, resolved.refusedClass)));
          return;
        }
        upstream = await open(client, dial(resolved.addresses, target.port));
      }
    } catch (error) {
      if (client.destroyed) return;
      if (parent) answer(502, refuse(target.host, "parent-unreachable", what, `the parent proxy ${parent.label} could not be reached for ${target.host}: ${failureOf(error)}`));
      else answer(502, cleanReason(`${target.host} could not be reached: ${detailOf(error)}`));
      return;
    }
    upstream.on("error", () => client.destroy());
    // A command gone while its connection was opened is not connected.
    if (client.destroyed) {
      upstream.destroy();
      return;
    }
    relayed(target.host, target.port);
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (early.length > 0) client.write(early);
    if (head.length > 0) upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
    upstream.resume();
  };
  server.on("connect", (request: IncomingMessage, client: Socket, head: Buffer) => {
    sockets.add(client);
    client.on("close", () => sockets.delete(client));
    client.on("error", () => client.destroy());
    void contained(client, () => relayTunnel(request, client, head));
  });

  // Every connection, not only the tunnels: a plain HTTP request waiting on the user's answer holds
  // its socket open, and closing the proxy has to end it rather than wait for it.
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  const { port, guard } = await listenOnLoopback(server);
  // A server that only serves its own confined commands: it never keeps the process alive.
  server.unref();
  guard?.unref();
  return {
    url: `http://127.0.0.1:${port}`,
    watchRefusals: (listener) => {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        guard?.close();
        server.close(() => resolve());
      }),
  };
}

const LOOPBACK_ATTEMPTS = 16;

/**
 * Listen on `127.0.0.1` and hold the same port on `[::1]`, serving both.
 *
 * Some runners open the proxy's port by its number on every loopback address: landstrip lets a
 * command reach `127.0.0.2:<port>` and `[::1]:<port>` as well as `127.0.0.1:<port>`. A service
 * of the host listening on `[::1]` with the proxy's number would then be reachable from inside.
 * Holding that address too keeps the number the proxy's own; a port already taken there is given
 * up for another. Without IPv6 nothing can listen on `[::1]`, and the proxy keeps `127.0.0.1`
 * alone. The rest of `127.0.0.0/8` cannot be held this way: see `docs/sandboxing.md`.
 */
async function listenOnLoopback(server: Server): Promise<{ port: number; guard?: NetServer }> {
  for (let attempt = 1; ; attempt++) {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    const { port } = server.address() as { port: number };
    const guard = createNetServer((socket) => server.emit("connection", socket));
    const outcome = await new Promise<"held" | "taken" | "unavailable">((resolve) => {
      guard.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRINUSE" ? "taken" : "unavailable"));
      guard.listen({ port, host: "::1", ipv6Only: true }, () => resolve("held"));
    });
    if (outcome === "held") return { port, guard };
    if (outcome === "unavailable") return { port };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (attempt === LOOPBACK_ATTEMPTS) throw new Error(`no port free on both 127.0.0.1 and [::1] after ${LOOPBACK_ATTEMPTS} attempts`);
  }
}

const shared = new Map<string, Promise<EgressProxy>>();

/**
 * One proxy per list for the server's life: sessions rebuilt by a Settings apply, and
 * workspaces with the same list, share it. It goes out through the server's own parent proxy.
 */
export function sharedEgressProxy(allowedHosts: readonly string[]): Promise<EgressProxy> {
  const key = [...new Set(allowedHosts)].sort().join("\n");
  let proxy = shared.get(key);
  if (!proxy) {
    proxy = startEgressProxy({ allowedHosts: [...allowedHosts], parent: serverParentProxies() });
    proxy.catch(() => shared.delete(key));
    shared.set(key, proxy);
  }
  return proxy;
}
