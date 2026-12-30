/**
 * The files an executable needs beside it to do what the npm package does.
 *
 * A bundle holds JavaScript. It does not hold a native module, a worker thread's or a process's own
 * file, a package that reads files of its own, or folders read as folders. The installed package has
 * all of these around it; `build-exe` copies them, and `@pi-outpost/office/beside.ts` finds them.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { BESIDE_FOLDER } from "@pi-outpost/office/beside.ts";

export interface PlaceOptions {
  force?: boolean;
  log: (line: string) => void;
}
/** `keep` says which files of a folder are wanted, by their path inside it. All of them, without it. */
export type Part = [source: string, destination: string, keep?: (file: string) => boolean];

/** Copy each part to its place beside the executable, keeping one already there unless forced. */
export function placeParts(parts: Part[], beside: string, options: PlaceOptions): string[] {
  const placed: string[] = [];
  for (const [source, destination, keep] of parts) {
    // Built beside the repository's own node_modules (as the release workflow does), a part is
    // already its destination: removing it first, even under --force, deletes what is copied.
    if (path.resolve(source).toLowerCase() === path.resolve(destination).toLowerCase()) {
      placed.push(destination);
      continue;
    }
    if (fs.existsSync(destination) && options.force !== true) {
      options.log(`[build-exe] kept the ${path.relative(beside, destination)} already beside it — pass --force to replace it`);
    } else {
      fs.rmSync(destination, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.cpSync(source, destination, { recursive: true, ...(keep ? { filter: (file: string) => keep(path.relative(source, file).split(path.sep).join("/")) } : {}) });
    }
    placed.push(destination);
  }
  return placed;
}

/** The folder of a package, from the entry point it resolves to: some export no package.json. */
export function packageRootOf(resolveEntry: () => string, name: string): string | undefined {
  let entry: string;
  try {
    entry = resolveEntry();
  } catch {
    return undefined;
  }
  for (let dir = path.dirname(entry); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    try {
      if (JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name === name) return dir;
    } catch {
      // not this one
    }
  }
  return undefined;
}

/** Files, by where they are in the package (its bundle's folder) and in a checkout (`server/src`). */
const FILES: Array<{ name: string; from: string[]; without: string }> = [
  { name: "skills", from: ["skills", "../../skills"], without: "no bundled skills" },
  { name: "bench-tasks", from: ["bench-tasks", "../../bench/tasks"], without: "no benchmark tasks" },
  { name: "voice", from: ["voice", "../voice"], without: "no dictation on this machine" },
  { name: "mermaid-worker.mjs", from: ["mermaid-worker.mjs", "../../cli/dist/mermaid-worker.mjs"], without: "no Mermaid diagrams in Word documents" },
];
const PACKAGES: Array<{ name: string; without: string; native?: boolean }> = [
  { name: "@napi-rs/canvas", without: "no page or slide pictures", native: true },
  { name: "@resvg/resvg-js", without: "no fallback picture for an SVG, and no Mermaid diagrams", native: true },
  { name: "node-pty", without: "no integrated terminal" },
  { name: "jsdom", without: "no Mermaid diagrams in Word documents" },
];

/** node-pty ships every platform's module and its debugging symbols: 60 MB, of which one platform runs 2. */
function nodePtyKeeps(file: string): boolean {
  if (file.endsWith(".pdb")) return false;
  const [folder, platform] = file.split("/");
  if (folder === "prebuilds") return platform === undefined || platform === `${process.platform}-${process.arch}`;
  return ["", "package.json", "LICENSE", "lib", "build"].includes(folder!);
}

/**
 * A package with everything it depends on, each at a place where the ones that need it resolve it: the
 * top `node_modules`, or the dependent's own when another version is already at the top.
 */
export function collect(
  name: string,
  source: string,
  parent: string,
  parts: Map<string, string>,
  /** `everyKind`: optional and peer dependencies too, where they are installed. `without`: packages left out. */
  options: { everyKind?: boolean; without?: (name: string) => boolean } = {},
): void {
  // What the dependent finds already, going up as Node does: this copy, and there is nothing to add (two packages may
  // need each other), or another, which this one must then stand in front of.
  let hidden = false;
  for (let above = parent; above !== "" && !hidden; above = above.slice(0, Math.max(0, above.lastIndexOf("/node_modules/")))) {
    const held = parts.get(`${above}/node_modules/${name}`);
    if (held === source) return;
    hidden = held !== undefined;
  }
  const top = `node_modules/${name}`;
  const at = !hidden && (parts.get(top) === undefined || parts.get(top) === source) ? top : `${parent}/node_modules/${name}`;
  if (parts.get(at) === source) return;
  parts.set(at, source);
  const manifest = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8")) as Partial<Record<"dependencies" | "optionalDependencies" | "peerDependencies", Record<string, string>>>;
  const wanted = { ...manifest.dependencies, ...(options.everyKind ? { ...manifest.optionalDependencies, ...manifest.peerDependencies } : {}) };
  for (const dependency of Object.keys(wanted)) {
    if (options.without?.(dependency)) continue;
    const found = installedFrom(source, dependency);
    if (found !== undefined) collect(dependency, found, at, parts, options);
  }
}

/** The nearest installed copy of a package, as Node looks for it. */
function installedFrom(directory: string, name: string): string | undefined {
  for (let dir = directory; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    if (dir === path.dirname(dir)) return undefined;
  }
}

/** What is installed here of all that, by its place beside the executable, and what an executable would lack without the rest. */
export function installedCompanions(from: string = import.meta.dirname): { parts: Map<string, string>; missing: Array<{ name: string; without: string }> } {
  const parts = new Map<string, string>();
  const missing: Array<{ name: string; without: string }> = [];
  for (const { name, from: places, without } of FILES) {
    const source = places.map((place) => path.resolve(from, place)).find((candidate) => fs.existsSync(candidate));
    if (source === undefined) missing.push({ name, without });
    else parts.set(name, source);
  }
  const resolver = createRequire(path.join(from, "from.js"));
  for (const { name, without, native } of PACKAGES) {
    const root = packageRootOf(() => resolver.resolve(name), name);
    const natives = root === undefined || !native ? [] : nativeParts(root);
    if (root === undefined || (native && natives.length === 0)) {
      missing.push({ name, without });
      continue;
    }
    collect(name, root, "", parts);
    for (const [part, source] of natives) parts.set(`node_modules/${part}`, source);
  }
  return { parts, missing };
}

/** The packages holding a package's native module for this machine: npm installs only those of its platform. */
function nativeParts(root: string): Array<[string, string]> {
  const { optionalDependencies = {} } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { optionalDependencies?: Record<string, string> };
  return Object.keys(optionalDependencies).flatMap((name) => {
    const found = installedFrom(root, name);
    return found === undefined ? [] : [[name, found] as [string, string]];
  });
}

/** Put them in their folder beside `target`. What is not installed is said, not refused: the executable works without it. */
export function placeCompanions(target: string, options: PlaceOptions & { sources?: ReturnType<typeof installedCompanions> }): string[] {
  const { parts, missing } = options.sources ?? installedCompanions();
  for (const { name, without } of missing) options.log(`[build-exe] ${name} is not installed here: ${without} in ${target}`);
  const beside = path.join(path.dirname(target), BESIDE_FOLDER);
  // Nested packages are parts of their own, at the place `collect` gave them.
  const ownFiles = (file: string) => !file.split("/").includes("node_modules");
  const placed = placeParts(
    [...parts].map(([place, source]) => [source, path.join(beside, ...place.split("/")), place === "node_modules/node-pty" ? nodePtyKeeps : place.startsWith("node_modules/") ? ownFiles : undefined]),
    beside,
    options,
  );
  const packages = [...parts.keys()].filter((place) => place.startsWith("node_modules/")).length;
  const files = [...parts.keys()].filter((place) => !place.startsWith("node_modules/")).join(", ");
  options.log(`[build-exe] placed in ${BESIDE_FOLDER} beside it: ${files}${packages > 0 ? ` and ${packages} packages in node_modules` : ""}`);
  return placed;
}
