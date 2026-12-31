/**
 * Grants: what the user may let one command of the agent's confined shell — or every command of
 * one session — reach beyond the sandbox. Named hosts, directories read or read-write, and single
 * files read only.
 *
 * A grant is asked for by the agent and given only by a click in the interface. This module
 * decides what can be asked at all: some targets are refused before anyone is asked, whatever the
 * user would click, because confinement exists to protect them — the agent directory (the provider
 * keys), the configuration file, an extension's `.pi` policy, and grants so broad they would undo
 * the sandbox (a drive's root, the home directory itself, the loopback).
 */
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { isAllowedHostPattern } from "./egressProxy.ts";
import { isWithin, realResolve } from "./sandbox.ts";
import { NetworkPathError, trustShareOf } from "./pathConfinement.ts";
import { heldInside, runnerKind } from "./terminalSandbox.ts";

export type GrantAccess = "read" | "write";
export type GrantScope = "once" | "session";

export interface GrantedDirectory {
  /**
   * Absolute, symlinks resolved. A directory, or one existing file granted read only: every
   * runner takes a file in its read list as it takes the user's git configuration.
   */
  path: string;
  access: GrantAccess;
}

export interface Grant {
  hosts: string[];
  directories: GrantedDirectory[];
}

export const EMPTY_GRANT: Grant = { hosts: [], directories: [] };

/** Whether an answer lets the command through: once, for the session, or always. */
export function isApproved(outcome: unknown): boolean {
  return outcome === "approved-once" || outcome === "approved-session" || outcome === "approved-always";
}

/** What the sandbox already gives a command, so that a grant asks only for more. */
export interface GrantContext {
  root: string;
  allowWrite: boolean;
  writableRoot?: string;
  agentDir?: string;
  configFile?: string;
  /** Default: the user's home directory. */
  home?: string;
  /** Bash runs in a WSLC container (`sandbox.bashImage`), whose mounts are fixed when it starts. */
  wslc?: boolean;
  /** `sandbox.gitWritable`: the repository's `.git` is writable like the rest of the zone. */
  gitWritable?: boolean;
  /** `sandbox.automationWritable`: the project's automation (`.vscode`, `.claude`, …) is writable like the rest of the zone. */
  automationWritable?: boolean;
  /** Whose filesystem: Windows compares names whatever their case. Default: this host's. */
  platform?: NodeJS.Platform;
}

/**
 * Why a runner may not have the user asked about a host, or undefined when it may. Each command
 * gets a proxy of its own on the loopback, waiting on a question about it, so a runner qualifies
 * only once a command under it is shown to reach its own proxy and no other loopback port.
 *
 * Admitted by kind, each because its proof runs in CI: MXC on Windows (`confinedNetworkMxc.test.ts`,
 * "another command's proxy is not a way out"), MXC on Linux and macOS and Seatbelt
 * (`sandboxGrantsReal.test.ts`, "another session's proxy under …", in the `mxc-linux` and
 * `mxc-macos` jobs), and landstrip on Linux (the same check, in CI's Linux job). landstrip is
 * known by its file name: `runnerKind` calls every runner it does not know landstrip, and those are
 * not proven. Any other runner — one added later included — is refused until its own proof
 * exists: an unlisted host is then refused, as the list says.
 */
export function hostGrantsRefusal(runner: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const kind = runnerKind(runner);
  if (kind === "mxc" || kind === "seatbelt") return undefined;
  if (platform === "linux" && path.posix.basename(runner) === "landstrip") return undefined;
  return `host grants are not yet proven under ${path.basename(runner)}: a command there must be shown to reach no other proxy on the loopback`;
}

export interface GrantRefusal {
  target: string;
  why: string;
}

export type GrantCheck = { ok: true; grant: Grant } | { ok: false; refusals: GrantRefusal[] };

/** Whether a grant asks for nothing. */
export function isEmptyGrant(grant: Grant): boolean {
  return grant.hosts.length === 0 && grant.directories.length === 0;
}

/** Two grants together; a directory asked twice keeps the wider access. */
export function mergeGrants(...grants: Grant[]): Grant {
  const hosts = new Set<string>();
  const directories = new Map<string, GrantAccess>();
  for (const grant of grants) {
    for (const host of grant.hosts) hosts.add(host);
    for (const directory of grant.directories) {
      if (directories.get(directory.path) !== "write") directories.set(directory.path, directory.access);
    }
  }
  return { hosts: [...hosts], directories: [...directories].map(([dir, access]) => ({ path: dir, access })) };
}

/** The directories of a grant with the given access, write grants being readable too. */
export function grantedPaths(grant: Grant, access: GrantAccess): string[] {
  return grant.directories.filter((directory) => access === "read" || directory.access === "write").map((directory) => directory.path);
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Why a host may never be granted, or undefined when it may. */
export function forbiddenHost(host: string): string | undefined {
  if (host.includes("*")) return "a grant names one host, not a pattern";
  if (host.endsWith(".")) return "name the host without a trailing dot";
  if (host.includes(":") || host.includes("[") || IPV4.test(host)) return "a grant names a host by its name, never an IP address";
  const name = host.toLowerCase();
  if (name === "localhost" || name.endsWith(".localhost")) return "the loopback is never granted: it is where the server and its proxy listen";
  if (!isAllowedHostPattern(name)) return "not a host name";
  return undefined;
}

/**
 * A path as the filesystem compares it. Windows' names are case-insensitive, and `realpath` cannot
 * give the case of a part that does not exist yet — a `.PI` about to be created is the `.pi` it becomes.
 */
function comparable(file: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? file.toLowerCase() : file;
}

/**
 * Why a resolved directory may never be granted, or undefined when it may.
 *
 * `given`: the sandbox already gives it, so a grant adds nothing. A directory merely *holding* a
 * protected target is then no reason to refuse — the project's own root holds the configuration
 * file, which the sandbox keeps from its commands whatever is asked; refusing it told a model asking
 * for the folder it was already working in that "the configuration file says what the sandbox is",
 * run after run (a real session). One *inside* a protected target is still refused.
 */
async function forbiddenDirectory(resolved: string, context: GrantContext, given = false): Promise<string | undefined> {
  const platform = context.platform ?? process.platform;
  const asked = comparable(resolved, platform);
  const protectedTargets: Array<[string | undefined, string]> = [
    [context.agentDir, "the agent directory holds the provider keys"],
    [context.configFile, "the configuration file says what the sandbox is"],
  ];
  for (const [target, why] of protectedTargets) {
    if (target === undefined) continue;
    const real = comparable(await realResolve(target), platform);
    if (isWithin(real, asked) || (!given && isWithin(asked, real))) return why;
  }
  if (asked.split(path.sep).includes(".pi")) return "a .pi directory may hold an extension's policy";
  if (path.parse(resolved).root === resolved) return "a drive's root would undo the sandbox";
  const home = await realResolve(context.home ?? homedir());
  if (asked === comparable(home, platform)) return "the home directory itself would undo the sandbox: name the directory, or the one file to read, inside it";
  return undefined;
}

/**
 * Why an existing file may never be granted as asked, or undefined when it may. A file is granted
 * read only: writing one file cannot be held alike by every runner — an editor, or a log that
 * rotates, writes beside it and renames — so writing is asked for with its folder. A hidden file
 * directly in the home directory is never granted, even to read: those are the user's credentials
 * (`.netrc`, `.git-credentials`, `.npmrc`) and what their shell runs at start (`.bashrc`, `.profile`).
 */
async function forbiddenFile(resolved: string, access: GrantAccess, context: GrantContext): Promise<string | undefined> {
  const platform = context.platform ?? process.platform;
  const home = comparable(await realResolve(context.home ?? homedir()), platform);
  if (comparable(path.dirname(resolved), platform) === home && path.basename(resolved).startsWith(".")) {
    return "a hidden file in the home directory holds the user's credentials or what their shell runs";
  }
  if (access === "write") return "a single file is granted read only: to write it, ask for the folder holding it";
  return undefined;
}

/** Whether a resolved path names an existing file (not a directory). One that does not exist is taken as a directory. */
async function isFile(resolved: string): Promise<boolean> {
  return stat(resolved).then((found) => !found.isDirectory(), () => false);
}

/**
 * The grant a request may be shown to the user with: every target checked, what the sandbox
 * already gives dropped. Refused, naming each forbidden target and why, when any target is.
 */
export async function checkGrantRequest(
  request: { directories?: ReadonlyArray<{ path: string; access: GrantAccess }> },
  context: GrantContext,
): Promise<GrantCheck> {
  const refusals: GrantRefusal[] = [];
  // The user's and the operator's own folders, which may be on a share.
  for (const own of [context.root, context.writableRoot, context.agentDir, context.configFile, context.home]) if (own !== undefined) trustShareOf(own);
  if (context.wslc && (request.directories ?? []).length > 0) {
    for (const asked of request.directories ?? []) {
      refusals.push({ target: asked.path, why: "bash runs in a WSLC container, whose mounts are fixed when it starts" });
    }
    return { ok: false, refusals };
  }
  const root = await realResolve(context.root);
  const writable = context.allowWrite ? await realResolve(context.writableRoot ?? context.root) : undefined;
  // Inside the writable zone, what a command may not write without a grant: the repository's metadata
  // and the project's automation, whether it exists yet or not.
  const inside = writable === undefined || context.wslc ? undefined : heldInside(writable, { gitWritable: context.gitWritable, automationWritable: context.automationWritable });
  const held = inside ? [...inside.present, ...inside.absent] : [];
  const directories: GrantedDirectory[] = [];
  for (const asked of request.directories ?? []) {
    // A relative path means the root's, as the agent's shell starts there.
    const target = path.resolve(root, asked.path);
    let resolved: string;
    try {
      resolved = await realResolve(target);
    } catch (error) {
      if (!(error instanceof NetworkPathError)) throw error;
      // Only looking at it would contact a server the agent named, before the user has answered.
      refusals.push({ target: asked.path, why: "a network or device path is not opened: ask for it through its drive letter, if it has one" });
      continue;
    }
    const given =
      asked.access === "write"
        ? writable !== undefined && isWithin(writable, resolved) && !held.some((dir) => isWithin(dir, resolved))
        : isWithin(root, resolved);
    // A target the agent should leave alone is still named, given or not: a `.pi` inside the root is
    // kept from the file tools only, and the answer is what tells the agent so.
    const why = (await forbiddenDirectory(resolved, context, given)) ?? (!given && (await isFile(resolved)) ? await forbiddenFile(resolved, asked.access, context) : undefined);
    if (why) {
      refusals.push({ target: asked.path, why });
      continue;
    }
    if (!given) directories.push({ path: resolved, access: asked.access });
  }
  return refusals.length > 0 ? { ok: false, refusals } : { ok: true, grant: mergeGrants({ hosts: [], directories }) };
}

/** A grant in a line: for the log, the dialog's title and the tool result. */
export function describeGrant(grant: Grant): string {
  return [
    ...grant.hosts.map((host) => `host ${host}`),
    ...grant.directories.map((directory) => `${directory.access === "write" ? "read-write" : "read"} ${directory.path}`),
  ].join(", ");
}
