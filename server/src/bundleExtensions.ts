/**
 * The extensions `build-exe --native --with-extension <folder>` puts in the program: what each folder holds, its files laid
 * out as they will be beside the program, and their code bundled by Bun (`extensionBundler.mjs`). What cannot be put in
 * stops the build, by name: a program silently lacking one would be found out by its users.
 */
import fs from "node:fs";
import path from "node:path";
import { minimatch } from "minimatch";
import { BESIDE_FOLDER } from "@pi-outpost/office/beside.ts";
import { BuildExeError, type run } from "./buildExe.ts";
import { collect } from "./exeCompanions.ts";

/** What pi lends to extensions, by the names it gives (the SDK's `virtual-modules.js`). They never bring their own. */
export const LENT_MODULES: readonly string[] = [
  ...["typebox", "@sinclair/typebox"].flatMap((name) => [name, `${name}/compile`, `${name}/value`]),
  ...["@earendil-works", "@mariozechner"].flatMap((scope) => [
    `${scope}/pi-agent-core`,
    `${scope}/pi-tui`,
    `${scope}/pi-ai`,
    `${scope}/pi-ai/compat`,
    `${scope}/pi-ai/models`,
    `${scope}/pi-ai/oauth`,
    `${scope}/pi-ai/providers/all`,
    `${scope}/pi-coding-agent`,
  ]),
];
const isLent = (packageName: string) => LENT_MODULES.includes(packageName);

/** One extension to put in, as its folder describes it. Paths are inside the folder, with `/`. */
export interface ExtensionSource {
  /** Or the file, for one that is a single file: it goes in alone. */
  folder: string;
  name: string;
  /** Its npm name, by which an installed copy is recognised. */
  packageName: string;
  version?: string;
  entries: string[];
  skills: string[];
  prompts: string[];
}

interface Manifest {
  name?: unknown;
  version?: unknown;
  pi?: { extensions?: unknown; skills?: unknown; prompts?: unknown };
}

/** The extension in a folder, or the one a single file is, or a refusal saying why there is none to put in. */
export function readExtension(given: string, cwd: string): ExtensionSource {
  const named = path.resolve(cwd, given);
  const refuse = (why: string) => new BuildExeError(`cannot put ${given} in the program: ${why}`);
  if (!fs.existsSync(named)) throw refuse("it does not exist");
  const folder = fs.realpathSync(named);
  if (!fs.statSync(folder).isDirectory()) {
    if (!/\.[cm]?[jt]s$/.test(folder)) throw refuse("it is neither a folder nor a script");
    const name = path.basename(folder).replace(/\.[^.]+$/, "");
    if (!/^[\w.-]+$/.test(name)) throw refuse(`"${name}" cannot name it in the settings`);
    return { folder, name, packageName: name, entries: [path.basename(folder)], skills: [], prompts: [] };
  }
  const manifestPath = path.join(folder, "package.json");
  let manifest: Manifest = {};
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
    } catch (error) {
      throw refuse(`its package.json cannot be read (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  const listed = (kind: "extensions" | "skills" | "prompts"): string[] | undefined => {
    const value = manifest.pi?.[kind];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw refuse(`"pi.${kind}" in its package.json is not a list of paths`);
    return (value as string[]).map((entry) => {
      if (/[*?![\]{}]|^[+-]/.test(entry)) throw refuse(`"pi.${kind}" in its package.json names files by pattern (${entry}): name them one by one`);
      const file = path.resolve(folder, entry);
      const inside = path.relative(folder, file);
      if (inside.startsWith("..") || path.isAbsolute(inside)) throw refuse(`${entry} is outside its folder`);
      if (!fs.existsSync(file)) throw refuse(`${entry}, named in its package.json, does not exist`);
      return inside.split(path.sep).join("/") || ".";
    });
  };
  /** As pi does for a folder named among a package's extensions, or an extension's own. */
  const indexOf = (directory: string) => ["index.ts", "index.js"].map((file) => path.posix.join(directory, file)).find((file) => fs.existsSync(path.join(folder, file)));
  const entries = (listed("extensions") ?? ["."]).map((entry) => {
    if (!fs.statSync(path.join(folder, entry)).isDirectory()) return entry;
    const index = indexOf(entry);
    if (index === undefined) throw refuse(entry === "." ? 'it holds no extension: neither "pi.extensions" in a package.json, nor an index.ts or index.js' : `${entry} holds no index.ts or index.js`);
    return index;
  });
  if (entries.length === 0) throw refuse("its package.json names no extension");

  const packageName = typeof manifest.name === "string" && manifest.name !== "" ? manifest.name : path.basename(folder);
  // `builtin:<name>`, as the settings turn it off.
  const name = packageName.split("/").at(-1)!;
  if (!/^[\w.-]+$/.test(name)) throw refuse(`"${name}" cannot name it in the settings`);
  return {
    folder,
    name,
    packageName,
    ...(typeof manifest.version === "string" ? { version: manifest.version } : {}),
    entries,
    skills: listed("skills") ?? [],
    prompts: listed("prompts") ?? [],
  };
}

export function readExtensions(given: readonly string[], cwd: string): ExtensionSource[] {
  const found = given.map((one) => readExtension(one, cwd));
  for (const [index, { name, folder }] of found.entries()) {
    const other = found.findIndex((one) => one.name === name);
    if (other !== index) throw new BuildExeError(`cannot put both ${found[other]!.folder} and ${folder} in the program: both are named ${name}`);
  }
  return found;
}

/** Where a program's extensions are, beside it: a folder of its own, as two programs may share the one beside them. */
export const extensionsFolder = (target: string): string => path.posix.join(BESIDE_FOLDER, "extensions", path.basename(target).replace(/\.exe$/i, ""));

/**
 * Which entries of an extension's folder go with it. All of an installed package's, already sorted out by its author. Of a
 * folder under development, what `files` in its package.json would publish and what it names, or all but what a dot hides:
 * its repository, caches and keys are not the extension.
 */
function publishedFrom({ folder, entries, skills, prompts }: ExtensionSource): (entry: string) => boolean {
  if (folder.split(path.sep).includes("node_modules")) return () => true;
  const manifestPath = path.join(folder, "package.json");
  const { files } = fs.existsSync(manifestPath) ? (JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { files?: unknown }) : {};
  if (!Array.isArray(files)) return (entry) => !entry.startsWith(".");
  const first = (file: string) => file.replace(/^\.?\//, "").split("/")[0]!;
  const named = new Set(["package.json", ...[...entries, ...skills, ...prompts].map(first)]);
  const patterns = files.filter((file): file is string => typeof file === "string" && !file.startsWith("!")).map(first);
  return (entry) => named.has(entry) || /^(?:readme|licen[cs]e)/i.test(entry) || patterns.some((pattern) => minimatch(entry, pattern));
}

/** Copy an extension with its dependencies under `destination`, without pi's packages, which the program lends. */
function layOut(extension: ExtensionSource, destination: string): string {
  const parts = new Map<string, string>();
  const place = `node_modules/${extension.packageName}`;
  if (fs.statSync(extension.folder).isFile()) {
    const file = path.join(destination, ...place.split("/"), extension.entries[0]!);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(extension.folder, file);
    return place;
  }
  if (fs.existsSync(path.join(extension.folder, "package.json"))) collect(extension.packageName, extension.folder, "", parts, { everyKind: true, without: isLent });
  else parts.set(place, extension.folder);
  const wanted = publishedFrom(extension);
  for (const [at, source] of parts) {
    const own = source === extension.folder;
    fs.cpSync(source, path.join(destination, ...at.split("/")), {
      recursive: true,
      dereference: true,
      filter: (file) => {
        const inside = path.relative(source, file).split(path.sep);
        if (inside.includes("node_modules")) return false; // parts of their own
        return !own || inside[0] === "" || wanted(inside[0]!);
      },
    });
  }
  return place;
}

declare const __PI_OUTPOST_EXTENSION_BUNDLER__: string;
const bundler = () =>
  typeof __PI_OUTPOST_EXTENSION_BUNDLER__ === "string" ? __PI_OUTPOST_EXTENSION_BUNDLER__ : fs.readFileSync(new URL("./extensionBundler.mjs", import.meta.url), "utf8");

export interface BundleOptions {
  bun: string;
  run: typeof run;
  /** An empty folder: Bun starts there, and the module is written there. */
  workspace: string;
  /** The folder the files are laid out in, standing for the one the program will be in. */
  staging: string;
  /** Where they will be, from there. */
  folder: string;
}

/** Lay the extensions out in `staging` and write the module that holds their code. */
export function bundleExtensions(extensions: readonly ExtensionSource[], options: BundleOptions): string {
  const { workspace, staging, folder } = options;
  const described = extensions.map((extension) => {
    const root = path.posix.join(folder, extension.name);
    const place = path.posix.join(root, layOut(extension, path.join(staging, root)));
    const { name, packageName, version, entries, skills, prompts } = extension;
    return { name, packageName, version, entries, skills, prompts, root, place };
  });
  const script = path.join(workspace, "extensionBundler.mjs");
  const request = path.join(workspace, "extensions.json");
  const output = path.join(workspace, "built-in-extensions.mjs");
  fs.writeFileSync(script, bundler());
  fs.writeFileSync(request, JSON.stringify({ root: staging, output, host: LENT_MODULES, extensions: described }));
  const result = options.run(options.bun, [script, request], { cwd: workspace });
  if (!result.ok) throw new BuildExeError(`cannot put these extensions in the program:\n${result.output.trim().split(/\r?\n/).slice(0, 30).map((line) => `  ${line}`).join("\n")}`);
  return output;
}

/** Have a bundle run the extensions' module first. Imports run before the code around them, and a `#!` line stays first. */
export function withExtensions(bundle: string, module: string): string {
  const line = `import ${JSON.stringify(`./${module}`)};\n`;
  const shebang = /^#!.*\r?\n/.exec(bundle)?.[0] ?? "";
  return shebang + line + bundle.slice(shebang.length);
}
