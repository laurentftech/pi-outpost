import { realpathSync } from "node:fs";
import path from "node:path";
import { BESIDE_FOLDER, setBesideDir } from "@pi-outpost/office/beside.ts";

/**
 * Is this process pi-outpost's own executable, rather than node (or bun) running a script?
 *
 * Asked wherever `process.execPath` would otherwise be taken for a JavaScript runtime, and wherever
 * files are looked for beside the executable. One answer, because two kinds of executable exist:
 * Node's single executable application, which `node:sea` reports, and Bun's `build --compile`, where
 * `node:sea` is absent and `Bun.isStandaloneExecutable` says it. In both, the user's own arguments
 * start at `process.argv[2]`.
 *
 * Any failure to ask means no: it leads to the ordinary, path-based behaviour.
 */
export interface StandaloneRuntime {
  getBuiltinModule?: (id: string) => unknown;
  Bun?: { isStandaloneExecutable?: boolean };
}

export function isStandaloneExecutable(
  runtime: StandaloneRuntime = {
    getBuiltinModule: (id) => (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.(id),
    Bun: (globalThis as { Bun?: StandaloneRuntime["Bun"] }).Bun,
  },
): boolean {
  if (runtime.Bun?.isStandaloneExecutable === true) return true;
  try {
    return (runtime.getBuiltinModule?.("node:sea") as { isSea?: () => boolean } | undefined)?.isSea?.() === true;
  } catch {
    return false;
  }
}

// Where the file is, not the link it was started by: npm links a command to it, and its files are beside it.
const OWN_EXECUTABLE = isStandaloneExecutable() ? realpathSync(process.execPath) : process.execPath;

/**
 * What this process was started from: pi-outpost's own executable, or node. For everything looked for
 * beside it or started again from it, as `process.execPath` may since name node (below).
 */
export const ownExecutable = (): string => OWN_EXECUTABLE;

// Before anything looks for a file: every module that does imports this one, or runs after those that do.
if (isStandaloneExecutable()) setBesideDir(path.join(path.dirname(OWN_EXECUTABLE), BESIDE_FOLDER));

/**
 * Has extensions in an executable find node where they look for it.
 *
 * An extension starts its helpers, a language server or a sub-agent, with `process.execPath`, taking it
 * for node. In an executable that is pi-outpost, which refuses the script. The node on the `PATH` stands
 * in for it, and loads the child guard from `NODE_OPTIONS` as it does for an installed pi-outpost.
 * Without one nothing changes: the helper does not start.
 */
export function presentNodeToExtensions(node: string | undefined, standalone: boolean = isStandaloneExecutable(), target: { execPath: string } = process): void {
  if (standalone && node !== undefined && path.isAbsolute(node)) target.execPath = node;
}
