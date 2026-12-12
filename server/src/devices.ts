/**
 * Paired devices and the codes that pair them.
 *
 * A device — a phone, usually — holds a token of its own instead of the server's shared one, so
 * it can be removed alone. Only the SHA-256 of a token is kept, in the agent directory beside the
 * generated token, where every sandbox runner already denies reading.
 *
 * Several servers may share an agent directory: the file is read again whenever it changed, so a
 * device removed from one is refused by the others. Two writes in the same instant from two
 * servers are not arbitrated.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

/** The file, inside the agent directory. */
export const DEVICES_FILE = "outpost-devices.json";
const DAY_MS = 24 * 60 * 60 * 1000;
/** A device unused for this long is dropped. */
export const DEVICE_IDLE_MS = 90 * DAY_MS;
export const PAIRING_TTL_MS = 2 * 60 * 1000;

export interface Device {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number;
}

interface StoredDevice extends Device {
  tokenHash: string;
}

/** This server's address on the tailnet, for the local port it was shared from. */
export interface Share {
  origin: string;
  /** The server's own port, which Tailscale forwards to. */
  port: number;
  /** pi-outpost turned it on; otherwise the user had, and it is not ours to turn off. */
  ours: boolean;
}

interface StoreFile {
  version: 1;
  devices: StoredDevice[];
  shares: Share[];
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

function isDevice(value: unknown): value is StoredDevice {
  const device = value as StoredDevice | null;
  return (
    typeof device === "object" && device !== null &&
    typeof device.id === "string" && typeof device.name === "string" && typeof device.tokenHash === "string" &&
    Number.isFinite(device.createdAt) && Number.isFinite(device.lastUsedAt)
  );
}

function isShare(value: unknown): value is Share {
  const share = value as Share | null;
  return typeof share === "object" && share !== null && typeof share.origin === "string" && Number.isInteger(share.port) && typeof share.ours === "boolean";
}

function parse(text: string): StoreFile {
  const raw = JSON.parse(text) as Partial<StoreFile> | null;
  if (raw?.version !== 1 || !Array.isArray(raw.devices) || !raw.devices.every(isDevice) || !Array.isArray(raw.shares) || !raw.shares.every(isShare)) {
    throw new Error("not a device list this version can read");
  }
  return { version: 1, devices: raw.devices, shares: raw.shares };
}

export class DeviceStore {
  readonly file: string;
  private content: StoreFile = { version: 1, devices: [], shares: [] };
  private seen = "";
  private failure: string | undefined;

  constructor(agentDir: string, private readonly now: () => number = Date.now) {
    this.file = path.join(agentDir, DEVICES_FILE);
    this.refresh();
  }

  /** Why the list cannot be read, when it cannot: nobody is paired, and nothing is written. */
  get error(): string | undefined {
    this.refresh();
    return this.failure;
  }

  private refresh(): void {
    let signature = "absent";
    try {
      const stat = statSync(this.file);
      signature = `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") signature = "unreadable";
    }
    if (signature === this.seen) return;
    this.seen = signature;
    this.failure = undefined;
    this.content = { version: 1, devices: [], shares: [] };
    if (signature === "absent") return;
    try {
      this.content = parse(readFileSync(this.file, "utf8"));
    } catch (error) {
      this.failure = `${this.file} cannot be read: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private save(next: Pick<StoreFile, "devices" | "shares">): void {
    if (this.failure !== undefined) throw new Error(this.failure);
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const draft = `${this.file}.${process.pid}.${randomBytes(6).toString("hex")}`;
    const content: StoreFile = { version: 1, devices: next.devices.filter((device) => this.alive(device)), shares: next.shares };
    try {
      writeFileSync(draft, `${JSON.stringify(content, null, 2)}\n`, { flag: "wx", mode: 0o600 });
      renameSync(draft, this.file);
    } catch (error) {
      rmSync(draft, { force: true });
      throw error;
    }
    this.seen = "";
    this.refresh();
  }

  private alive(device: StoredDevice): boolean {
    return this.now() - device.lastUsedAt < DEVICE_IDLE_MS;
  }

  /** The devices still paired, oldest first, without what could impersonate them. */
  list(): Device[] {
    this.refresh();
    return this.content.devices.filter((device) => this.alive(device)).map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt }));
  }

  /** Pair a device. The token is returned here and never again. */
  add(name: string): { device: Device; token: string } {
    this.refresh();
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    const device: Device = { id: randomUUID(), name, createdAt: now, lastUsedAt: now };
    this.save({ ...this.content, devices: [...this.content.devices, { ...device, tokenHash: sha256(token) }] });
    return { device, token };
  }

  /**
   * The device a token belongs to. Compared by hash, so how long it takes says nothing of a stored
   * token. Its last use is written once a day at most.
   */
  check(token: string): Device | undefined {
    this.refresh();
    const tokenHash = sha256(token);
    const found = this.content.devices.find((device) => device.tokenHash === tokenHash);
    if (!found || !this.alive(found)) return undefined;
    const now = this.now();
    if (now - found.lastUsedAt >= DAY_MS) {
      try {
        this.save({ ...this.content, devices: this.content.devices.map((device) => (device === found ? { ...device, lastUsedAt: now } : device)) });
      } catch (error) {
        // A disk that refuses the date is no reason to refuse the device.
        console.warn(`[server] could not record a device's last use: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const { tokenHash: _, ...device } = found;
    return device;
  }

  has(id: string): boolean {
    return this.list().some((device) => device.id === id);
  }

  remove(id: string): boolean {
    this.refresh();
    const devices = this.content.devices.filter((device) => device.id !== id);
    if (devices.length === this.content.devices.length) return false;
    this.save({ ...this.content, devices });
    return true;
  }

  shares(): Share[] {
    this.refresh();
    return this.content.shares;
  }

  /** Replace what is recorded for the given ports, all of it when `share` is undefined. */
  setShare(ports: number[], share: Share | undefined): void {
    this.refresh();
    const kept = this.content.shares.filter((other) => !ports.includes(other.port) && other.port !== share?.port);
    this.save({ ...this.content, shares: share ? [...kept, share] : kept });
  }
}

/** Crockford base32: no I, L, O or U, so a code read off a screen has one reading. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** What was typed, as the code it means: case, dash, spaces and look-alikes forgiven. */
export function normalizePairingCode(typed: string): string {
  return typed.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
}

/** The one code on offer: single use, two minutes, replaced by the next, gone with the process. */
export class PairingCodes {
  private current: { hash: string; expiresAt: number } | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  issue(): { code: string; expiresInMs: number } {
    const code = [...randomBytes(10)].map((byte) => ALPHABET[byte & 31]).join("");
    this.current = { hash: sha256(code), expiresAt: this.now() + PAIRING_TTL_MS };
    return { code: `${code.slice(0, 5)}-${code.slice(5)}`, expiresInMs: PAIRING_TTL_MS };
  }

  /** True once, for the code on offer. A wrong code does not spend it. */
  redeem(typed: string): boolean {
    const current = this.current;
    if (!current || sha256(normalizePairingCode(typed)) !== current.hash) return false;
    this.current = undefined;
    return this.now() < current.expiresAt;
  }
}

/** A name for the list, from a fixed vocabulary: nothing the device sent is shown. */
export function deviceName(userAgent: string | undefined): string {
  const agent = userAgent ?? "";
  const system = /iPhone/.test(agent) ? "iPhone"
    : /iPad/.test(agent) ? "iPad"
    : /Android/.test(agent) ? "Android"
    : /Windows/.test(agent) ? "Windows"
    : /Macintosh/.test(agent) ? "Mac or iPad"
    : /Linux/.test(agent) ? "Linux"
    : "Device";
  const browser = /Edg(e|A|iOS)?\//.test(agent) ? "Edge"
    : /Firefox|FxiOS/.test(agent) ? "Firefox"
    : /Chrome|CriOS/.test(agent) ? "Chrome"
    : /Safari/.test(agent) ? "Safari"
    : undefined;
  return browser ? `${system}, ${browser}` : system;
}
