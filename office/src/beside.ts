/**
 * What an executable cannot hold, and finds in a folder beside it: native packages, and files started
 * or read as files. `pi-outpost build-exe` puts them there.
 *
 * The folder is told, not deduced: a module inlined in an executable, or written out of one for another
 * process to run, has nothing of its own to deduce it from. On `globalThis`, as separate bundles in one
 * process each have their own copy of this module.
 */
import { createRequire } from "node:module";
import path from "node:path";

/** That folder: of its own, as an executable is often built in a project with its own `skills` or `node_modules`. */
export const BESIDE_FOLDER = "pi-outpost-files";
const BESIDE = Symbol.for("pi-outpost.beside");

export const besideDir = (): string | undefined => (globalThis as { [BESIDE]?: string })[BESIDE];

export function setBesideDir(directory: string | undefined): void {
  (globalThis as { [BESIDE]?: string })[BESIDE] = directory;
}

/** A package from this installation, or else from beside the executable. Throws as `require` does. */
export function requirePackage(name: string, load: (id: string) => unknown): unknown {
  try {
    return load(name);
  } catch (error) {
    const beside = besideDir();
    if (beside === undefined) throw error;
    return createRequire(path.join(beside, "beside.js"))(name);
  }
}
