/**
 * Path confinement, standalone: the checks every confined tool runs before it touches a path.
 *
 * Kept apart from the sandbox itself (sandbox.ts) so a consumer that only confines paths — the
 * standalone MCP servers — gets these without the shell sandbox and the agent runtime the
 * full module pulls in. sandbox.ts re-exports everything defined here, so pi-outpost's own
 * imports do not change.
 */
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { PROJECT_AUTOMATION_PATHS } from "@pi-outpost/shared";

/**
 * Resolve `target` following symlinks in its deepest existing ancestor, so a
 * link pointing outside the root cannot smuggle paths in (or out) of the
 * sandbox. Non-existent tails (e.g. a file about to be written) are kept as-is.
 */
export async function realResolve(target: string): Promise<string> {
  let existing = target;
  let tail = "";
  for (;;) {
    try {
      // codeql[js/path-injection] — resolving the caller's path is the point of this
      // function: the resolved result is only ever used after the caller checks it with
      // isWithin(root, resolved), so no unconfined path reaches a file operation.
      const real = await fs.realpath(existing);
      // codeql[js/path-injection] — same: the joined tail is returned for the caller's isWithin check.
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
