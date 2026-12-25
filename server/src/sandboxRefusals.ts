/**
 * What the sandbox refused a command of the agent's confined shell, in one shape whatever told
 * it: landstrip's JSON lines, the egress proxy's refused hosts, MXC's denial report.
 *
 * A refusal is about a resource a rule could name — a directory with an access, or a host — or it
 * is information only: shown, never offered as a rule (a socket landstrip refused, a registry key,
 * an IP address). A file is recorded against its directory, since that is what a grant and a rule
 * widen.
 */
import { statSync } from "node:fs";
import path from "node:path";
import type { GrantAccess } from "./sandboxGrants.ts";
import { forbiddenHost } from "./sandboxGrants.ts";

export type Refusal =
  | { kind: "directory"; target: string; access: GrantAccess; command: string }
  | { kind: "host"; target: string; command: string }
  | { kind: "info"; target: string; detail: string; command: string };

/** The longest command text kept with a refusal: enough to recognise it, not a script's whole body. */
export const REFUSAL_COMMAND_MAX = 400;

function commandText(command: string): string {
  const flat = command.replace(/\s+/g, " ").trim();
  return flat.length > REFUSAL_COMMAND_MAX ? `${flat.slice(0, REFUSAL_COMMAND_MAX - 1)}…` : flat;
}

/** One key per thing a rule could be about: a command refused the same thing twice records it once. */
export function refusalKey(refusal: Refusal): string {
  return refusal.kind === "directory" ? `directory:${refusal.access}:${refusal.target}` : `${refusal.kind}:${refusal.target}`;
}

const WRITE_OPERATIONS = new Set(["write", "create", "delete", "unlink", "rename", "mkdir", "rmdir", "truncate", "chmod", "chown", "link", "symlink", "utime"]);
const READ_OPERATIONS = new Set(["read", "open", "exec", "execute", "stat", "readdir", "list", "readlink", "access"]);

/** The access an operation needs, or undefined when it is neither a plain read nor a plain write. */
export function operationAccess(operation: string): GrantAccess | undefined {
  const name = operation.toLowerCase();
  if (WRITE_OPERATIONS.has(name)) return "write";
  if (READ_OPERATIONS.has(name)) return "read";
  return undefined;
}

/** The fields of a landstrip refusal report pi-outpost reads. */
export interface LandstripReport {
  kind?: string;
  code: string;
  state: "info";
  operation?: string;
  target?: string;
  path?: string;
}

/** A `key=value` line of landstrip's report stanzas (0.22 and later). */
export const LANDSTRIP_STANZA_LINE = /^[a-z][a-z0-9_]*=/;

/** How each message of landstrip 0.27 on stderr starts; a NUL ends it. */
export const LANDSTRIP_CALL = '{"method":"io.github.landstrip.Monitor.';

/** A message of landstrip 0.27 (`Monitor` interface), or undefined when the text is not one. */
function landstripCall(text: string): { method: string; parameters: Record<string, unknown> } | undefined {
  if (!text.startsWith(LANDSTRIP_CALL)) return undefined;
  try {
    const call = JSON.parse(text) as { method: string; parameters?: unknown };
    if (call.parameters === null || typeof call.parameters !== "object") return undefined;
    return { method: call.method.slice("io.github.landstrip.Monitor.".length), parameters: call.parameters as Record<string, unknown> };
  } catch {
    return undefined;
  }
}

/** A path or address of landstrip 0.27: text, or its bytes in hexadecimal when they are not UTF-8. */
function nativeText(value: unknown): { text: string; exact: boolean } | undefined {
  const { encoding, value: said } = (value ?? {}) as { encoding?: unknown; value?: unknown };
  if (typeof said !== "string") return undefined;
  return encoding === "hex" ? { text: Buffer.from(said, "hex").toString("utf8"), exact: false } : { text: said, exact: true };
}

/** Why landstrip 0.27 could not run the command at all, or undefined when the text does not say so. */
export function landstripFailure(text: string): string | undefined {
  const call = landstripCall(text);
  if (call?.method !== "Fail") return undefined;
  const name = String(call.parameters.error ?? "unknown error").replace("io.github.landstrip.Sandbox.", "");
  const diagnostic = (call.parameters.parameters as { diagnostic?: { message?: unknown } } | undefined)?.diagnostic;
  return typeof diagnostic?.message === "string" ? `${diagnostic.message} (${name})` : name;
}

/**
 * A refusal landstrip reports on stderr, in any of the forms it has printed, or undefined when the
 * text is not one: a `Monitor.ReportFilesystem` or `Monitor.ReportNetwork` message (from 0.27), one JSON line (`{"kind":"filesystem","code":"FILESYSTEM_DENIED","state":"info",…}`,
 * up to 0.21), or a stanza of `key=value` lines (`kind=filesystem` / `code=FILESYSTEM_DENIED` /
 * `state=info` / …, from 0.22 — measured on 0.22.6 and 0.22.11), the stanza's lines joined by newlines.
 */
export function landstripReport(text: string): LandstripReport | undefined {
  const call = landstripCall(text);
  if (call !== undefined) {
    const network = call.method === "ReportNetwork";
    if (!network && call.method !== "ReportFilesystem") return undefined;
    const on = nativeText(network ? call.parameters.target : call.parameters.path);
    return {
      code: network ? "NETWORK_DENIED" : "FILESYSTEM_DENIED",
      state: "info",
      kind: network ? "network" : "filesystem",
      ...(typeof call.parameters.operation === "string" ? { operation: call.parameters.operation } : {}),
      // A path that is not text cannot be granted by name: told, never offered as a directory.
      ...(on === undefined ? {} : !network && on.exact ? { path: on.text } : { target: on.text }),
    };
  }
  let report: Record<string, unknown>;
  if (text.startsWith("{")) {
    if (!text.includes('"state":"info"')) return undefined;
    try {
      report = JSON.parse(text);
    } catch {
      return undefined;
    }
  } else {
    const lines = text.split(/\r?\n/).filter((line) => line !== "");
    if (lines.length === 0 || !lines.every((line) => LANDSTRIP_STANZA_LINE.test(line))) return undefined;
    report = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
  }
  if (report === null || typeof report !== "object" || report.state !== "info" || typeof report.code !== "string" || !report.code.endsWith("_DENIED")) return undefined;
  const text_ = (value: unknown) => (typeof value === "string" ? value : undefined);
  return {
    code: report.code,
    state: "info",
    ...(text_(report.kind) !== undefined ? { kind: text_(report.kind) } : {}),
    ...(text_(report.operation) !== undefined ? { operation: text_(report.operation) } : {}),
    ...(text_(report.target) !== undefined ? { target: text_(report.target) } : {}),
    ...(text_(report.path) !== undefined ? { path: text_(report.path) } : {}),
  };
}

/**
 * One of landstrip's stderr reports as a refusal, or undefined when it is not one (`landstripReport`). A refused file
 * becomes its directory; a refused socket (a `bind`, a `connect` to an address) is information
 * only — the proxy names the hosts a rule can be about.
 */
export function landstripRefusal(line: string, command: string, platform: NodeJS.Platform = process.platform): Refusal | undefined {
  const report = landstripReport(line);
  if (report === undefined) return undefined;
  const operation = typeof report.operation === "string" ? report.operation : "an operation";
  const on = typeof report.path === "string" ? report.path : typeof report.target === "string" ? report.target : undefined;
  const text = commandText(command);
  if (report.kind === "filesystem" && report.path !== undefined && on !== undefined) {
    const paths = platform === "win32" ? path.win32 : path.posix;
    const access = operationAccess(operation);
    if (access !== undefined && paths.isAbsolute(on)) return { kind: "directory", target: paths.dirname(on), access, command: text };
  }
  return { kind: "info", target: on ?? String(report.kind ?? "sandbox"), detail: `${String(report.kind ?? "sandbox")} ${operation}`, command: text };
}

/** A host the proxy refused a command, or the user did: information only when no rule could name it. */
export function hostRefusal(host: string, command: string): Refusal {
  const name = host.toLowerCase();
  const forbidden = forbiddenHost(name);
  return forbidden === undefined
    ? { kind: "host", target: name, command: commandText(command) }
    : { kind: "info", target: name, detail: `network: ${forbidden}`, command: commandText(command) };
}

/** What a diagnosis keeps out of MXC's report: the way down to the root, and the system's own files. */
export interface MxcReportContext {
  root: string;
  command: string;
  /** `%SystemRoot%`: conhost and the loader are refused things there that no rule is about. */
  systemRoot?: string;
  /** `%ProgramFiles%`: its `WindowsApps` holds language packs conhost is refused writing to. */
  programFiles?: string;
}

const lowerWin = (p: string) => p.toLowerCase().replace(/[\\/]+$/, "");
const withinWin = (child: string, parent: string) => {
  const c = lowerWin(child), p = lowerWin(parent);
  return c === p || c.startsWith(`${p}\\`);
};

/**
 * MXC's denial report (Windows, `processContainer.captureDenials`) as refusals: the files and
 * directories it names, each as the directory a rule would widen. Measured on Windows 11 (see
 * `research.md`): beside the refusal sit the root's ancestors (read), the root itself (execute,
 * write), conhost's registry key, its language file and UI handles. Those are left out, as is
 * anything that is not a file; a directory's path ends with `\`.
 */
export function mxcReportRefusals(report: unknown, context: MxcReportContext): Refusal[] {
  const denials = (report as { denials?: unknown } | null)?.denials;
  if (!Array.isArray(denials)) return [];
  const text = commandText(context.command);
  const noise = [context.systemRoot, context.programFiles && path.win32.join(context.programFiles, "WindowsApps")].filter((p): p is string => Boolean(p));
  const refusals: Refusal[] = [];
  for (const denial of denials as Array<{ resource?: unknown; resourceType?: unknown; accessType?: unknown }>) {
    if (denial.resourceType !== "file" || typeof denial.resource !== "string") continue;
    const access: GrantAccess | undefined = denial.accessType === "write" ? "write" : denial.accessType === "read" || denial.accessType === "execute" ? "read" : undefined;
    if (access === undefined || !path.win32.isAbsolute(denial.resource)) continue;
    const isDirectory = /[\\/]$/.test(denial.resource);
    const target = isDirectory ? denial.resource.replace(/[\\/]+$/, "") || denial.resource : path.win32.dirname(denial.resource);
    // The root and the way down to it: refused listing on the way, never what the command wanted.
    if (withinWin(context.root, target)) continue;
    if (noise.some((dir) => withinWin(target, dir))) continue;
    refusals.push({ kind: "directory", target, access, command: text });
  }
  return refusals;
}

/**
 * MXC's denial report on macOS (`seatbelt.captureDenials`) as refusals: each file Seatbelt
 * refused, as the directory a rule would widen. Measured on an Apple M1 (see `research.md`): a
 * file is named by its own resolved path, with `read` or `write`; a directory refused a listing
 * is named the same way, so `isDirectory` tells them apart. Everything else in the report — Mach
 * services, shared memory, `sysctl`, the resolver's socket, the pasteboard — is not a `file`, is
 * refused every command whatever it does, and is left out: no rule names it.
 */
export function seatbeltReportRefusals(report: unknown, command: string, isDirectory: (file: string) => boolean = isDirectoryOnDisk): Refusal[] {
  const denials = (report as { denials?: unknown } | null)?.denials;
  if (!Array.isArray(denials)) return [];
  const text = commandText(command);
  const refusals: Refusal[] = [];
  for (const denial of denials as Array<{ resource?: unknown; resourceType?: unknown; accessType?: unknown }>) {
    if (denial.resourceType !== "file" || typeof denial.resource !== "string" || !path.posix.isAbsolute(denial.resource)) continue;
    const access: GrantAccess | undefined = denial.accessType === "write" ? "write" : denial.accessType === "read" || denial.accessType === "execute" ? "read" : undefined;
    if (access === undefined) continue;
    const resource = path.posix.normalize(denial.resource);
    refusals.push({ kind: "directory", target: isDirectory(resource) ? resource : path.posix.dirname(resource), access, command: text });
  }
  return refusals;
}

function isDirectoryOnDisk(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

/** The report MXC wrote for `reportPath`: it adds `.<pid>_<hash>` before `.json`. Undefined when none. */
export function mxcReportFile(names: readonly string[], reportPath: string): string | undefined {
  // win32's reads both separators: the path is Windows' or macOS', on whatever host.
  const stem = path.win32.basename(reportPath, ".json").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${stem}(\\.\\d+_[0-9a-f]+)?\\.json$`, "i");
  return names.find((name) => pattern.test(name));
}

/**
 * Collects one command's refusals, each once, and passes each new one on as it comes. What the
 * command's output ends with, and what is recorded for the project, both read from it.
 */
export function refusalCollector(onRefusal?: (refusal: Refusal) => void): { add: (refusal: Refusal | undefined) => void; all: () => Refusal[] } {
  const seen = new Map<string, Refusal>();
  return {
    add: (refusal) => {
      if (refusal === undefined) return;
      const key = refusalKey(refusal);
      if (seen.has(key)) return;
      seen.set(key, refusal);
      onRefusal?.(refusal);
    },
    all: () => [...seen.values()],
  };
}

/**
 * landstrip 0.27's messages in a terminal's output, each told as a line of its own instead of its JSON.
 * What a terminal shows is not held back, but for a message whose end has not arrived.
 */
export function landstripTerminalText(): (data: string) => string {
  let held = "";
  return (data) => {
    let rest = held + data;
    held = "";
    let shown = "";
    for (;;) {
      const at = rest.indexOf(LANDSTRIP_CALL);
      if (at < 0) {
        // The start of a message, cut by the chunk; short enough a tail is what the user is typing.
        for (let size = Math.min(LANDSTRIP_CALL.length - 1, rest.length); size >= '{"method":"io.'.length; size--) {
          if (!LANDSTRIP_CALL.startsWith(rest.slice(-size))) continue;
          held = rest.slice(-size);
          return shown + rest.slice(0, -size);
        }
        return shown + rest;
      }
      const ending = rest.slice(at).search(/[\0\r\n]/);
      const end = at + ending;
      if (ending >= 0 && rest[end] !== "\0") {
        // A line that only looks like one: a log being shown, for instance.
        shown += rest.slice(0, end + 1);
        rest = rest.slice(end + 1);
        continue;
      }
      if (ending < 0) {
        // No message is this long: a program's own output, passed on.
        if (rest.length - at > LANDSTRIP_CALL_MAX) return shown + rest;
        held = rest.slice(at);
        return shown + rest.slice(0, at);
      }
      const text = rest.slice(at, end);
      const report = landstripReport(text);
      const failure = landstripFailure(text);
      const line = report
        ? `[sandbox] refused ${report.operation ?? "an operation"} ${report.path ?? report.target ?? ""}`.trimEnd()
        : failure !== undefined
          ? `[sandbox] landstrip could not run the shell: ${failure}`
          : text;
      shown += `${rest.slice(0, at)}${line}\r\n`;
      rest = rest.slice(end + 1);
    }
  };
}

const LANDSTRIP_CALL_MAX = 64 * 1024;
