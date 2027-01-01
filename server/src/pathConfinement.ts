/**
 * Path confinement, standalone: the checks every confined tool runs before it touches a path.
 *
 * Kept apart from the sandbox itself (sandbox.ts) so a consumer that only confines paths — the
 * standalone MCP servers — gets these without the shell sandbox and the agent runtime the
 * full module pulls in. sandbox.ts re-exports everything defined here, so pi-outpost's own
 * imports do not change.
 */
import fs from "node:fs/promises";
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { PROJECT_AUTOMATION_PATHS } from "@pi-outpost/shared";

/**
 * The share (`\\server\share`) or device a Windows path leads to, or undefined for a path of a drive.
 *
 * On Windows, merely resolving such a path contacts it: a server named by whoever wrote the path is
 * sent the account's credentials proof, and a named pipe is opened. So it is judged as text, first.
 */
export function networkOrDevice(target: string, platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform !== "win32") return undefined;
  const plain = target.replaceAll("/", "\\");
  // The long form of an ordinary path of a drive.
  if (!plain.startsWith("\\\\") || /^\\\\\?\\[a-z]:(\\|$)/i.test(plain)) return undefined;
  const [server = "", share = ""] = plain.replace(/^\\\\\?\\UNC\\/i, "\\\\").slice(2).split("\\");
  return `\\\\${server}\\${share}`.toLowerCase();
}

/** The shares the user works on: a project, a home or a configured folder is there. */
const trustedShares = new Set<string>();

/** Lets paths of the share `directory` is on be resolved. For a folder the user or operator chose, never one named by content. */
export function trustShareOf(directory: string): void {
  const share = networkOrDevice(directory);
  if (share !== undefined && !/^\\\\[.?]\\/.test(share)) trustedShares.add(share);
}

/** The real path of a folder the user or operator chose, whose share is then trusted: a mapped drive's too. */
export async function realRoot(directory: string): Promise<string> {
  const real = await fs.realpath(directory);
  trustShareOf(real);
  return real;
}

if (process.platform === "win32") {
  for (const own of [homedir(), process.cwd()]) {
    try {
      trustShareOf(realpathSync.native(own));
    } catch {
      // Not there: nothing to trust.
    }
  }
}

/** A path refused before anything of it was opened. */
export class NetworkPathError extends Error {
  constructor(target: string) {
    super(`Access denied: "${target}" is a network or device path outside the project, which is not opened.`);
    this.name = "NetworkPathError";
  }
}

/** Throws for a network or device path that no trusted folder is on. */
export function refuseForeignShare(target: string): void {
  const share = networkOrDevice(target);
  if (share !== undefined && !trustedShares.has(share)) throw new NetworkPathError(target);
}

/** What a path is: where its link leads, `undefined` when it is no link, or `null` when it is not there. */
type Led = string | undefined | null;

/**
 * Throws when a link on the way to `target` leads to a share or device no trusted folder is on: following
 * it would be the contact. Read one link at a time, which opens nothing of where it leads. Gives each path
 * to be looked at, and takes what `Led` says of it.
 */
function* linksToForeignShares(target: string): Generator<string, void, Led> {
  let current = path.parse(path.resolve(target)).root;
  let rest = path.resolve(target).slice(current.length).split(path.sep).filter(Boolean);
  // Past this many links it is a loop, which realpath refuses by itself.
  for (let links = 0; rest.length > 0 && links < 64; ) {
    const [name = "", ...after] = rest;
    const next = path.join(current, name);
    const link = yield next;
    if (link === null) return;
    if (link === undefined) {
      current = next;
      rest = after;
      continue;
    }
    links++;
    // A link holds the system's own form of such a path: `\??\pipe\x`, `\??\UNC\server\share`.
    const led = path.resolve(current, link.replace(/^\\\?\?\\/, "\\\\?\\").replace(/^\\\\\?\\UNC\\/i, "\\\\"));
    refuseForeignShare(led);
    current = path.parse(led).root;
    rest = [...led.slice(current.length).split(path.sep).filter(Boolean), ...after];
  }
}

const unread = (error: unknown): Led => ((error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined);

async function refuseLinksToForeignShares(target: string): Promise<void> {
  const links = linksToForeignShares(target);
  for (let step = links.next(); !step.done; ) {
    const at = step.value;
    step = links.next(await fs.lstat(at).then((stat) => (stat.isSymbolicLink() ? fs.readlink(at) : undefined)).catch(unread));
  }
}

/** Throws for a path that cannot be resolved without contacting a share or device, as `realResolve` does. */
export function refuseContact(target: string): void {
  refuseForeignShare(target);
  if (process.platform !== "win32") return;
  const links = linksToForeignShares(target);
  for (let step = links.next(); !step.done; ) {
    let led: Led;
    try {
      led = lstatSync(step.value).isSymbolicLink() ? readlinkSync(step.value) : undefined;
    } catch (error) {
      led = unread(error);
    }
    step = links.next(led);
  }
}

/**
 * Resolve `target` following symlinks in its deepest existing ancestor, so a
 * link pointing outside the root cannot smuggle paths in (or out) of the
 * sandbox. Non-existent tails (e.g. a file about to be written) are kept as-is.
 *
 * Throws a NetworkPathError, before any contact, for a share or device no trusted folder is on.
 */
export async function realResolve(target: string): Promise<string> {
  refuseForeignShare(target);
  if (process.platform === "win32") await refuseLinksToForeignShares(target);
  let existing = target;
  let tail = "";
  for (;;) {
    try {
      const real = await fs.realpath(existing);
      return tail ? path.join(real, tail) : real;
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return target; // reached fs root, nothing exists
      tail = tail ? path.join(path.basename(existing), tail) : path.basename(existing);
      existing = parent;
    }
  }
}

export function isWithin(root: string, target: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/**
 * Check whether `target` lies inside at least one of the given `roots`.
 * Returns true if any root contains the target.
 */
export function isWithinAny(roots: string[], target: string): boolean {
  return roots.some((root) => isWithin(root, target));
}

/**
 * Files none of pi-outpost's tools may write, wherever the writable zone is: the server's own
 * configuration. The default sandbox makes the project writable, and a project often holds its
 * `pi-outpost.config.json` — which names the shell's runner, so a write there could turn
 * `"auto"` into `"none"` for the next start. Real paths; compared without case on Windows.
 */
const protectedFiles = new Set<string>();

const comparable = (file: string) => (process.platform === "win32" ? file.toLowerCase() : file);

/** Protect `file` from every write of the agent's tools, for the life of the server. */
export function protectFromWrites(file: string): void {
  let real: string;
  try {
    real = realpathSync(file);
  } catch {
    real = path.resolve(file);
  }
  protectedFiles.add(comparable(real));
}

export function isProtectedFromWrites(resolved: string): boolean {
  return protectedFiles.has(comparable(resolved));
}

/**
 * Why a write to `resolved` is refused for being Pi configuration, or undefined when it is not.
 *
 * A `.pi` directory under the writable zone holds the configuration that confines the
 * agent: Pi's project settings and extensions, and a sandboxing extension's policy —
 * pi-landstrip reads `.pi/sandbox.json` of the project before every command it runs, and
 * merges it over the global policy, so one written there widens what the next command may
 * do. The agent may read it; none of pi-outpost's tools may write it. The file browser,
 * which is the user's own hand, is not held to this.
 *
 * At the writable root, the project's automation (`PROJECT_AUTOMATION_PATHS`: `.vscode`, `.claude`, …)
 * is held too, as the confined shell holds it: an editor or tool runs what it names, as the user.
 * Unlike `.pi`, it has a way through — a command the user approves with `run_with_grant` — and the
 * reason says so. `sandbox.automationWritable` leaves it writable.
 */
export function piConfigWriteRefusal(writableRoot: string, resolved: string, target: string, options: { automationWritable?: boolean } = {}): string | undefined {
  if (isProtectedFromWrites(resolved)) {
    return (
      `Cannot write "${target}": it is pi-outpost's configuration, which sets the sandbox the agent runs in. ` +
      "Edit it yourself if it needs to change."
    );
  }
  const relative = path.relative(writableRoot, resolved);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  if (relative.split(path.sep).includes(".pi")) {
    return (
      `Cannot write "${target}": it is in a .pi directory, which holds the configuration that confines ` +
      "the agent (Pi settings and extensions, sandbox policies). Edit it yourself if it needs to change."
    );
  }
  const first = relative.split(path.sep)[0]!;
  const automation = options.automationWritable ? undefined : PROJECT_AUTOMATION_PATHS.find((name) => (process.platform === "win32" ? name === first.toLowerCase() : name === first));
  if (automation === undefined) return undefined;
  return (
    `Cannot write "${target}": ${automation} is something an editor or tool runs as the user, outside the sandbox, ` +
    `so it is read-only to the agent. If the user wants it changed, write it with a shell command through run_with_grant, ` +
    `asking for write access to ${path.join(writableRoot, automation)}: the user is asked, and the command runs once they approve.`
  );
}
