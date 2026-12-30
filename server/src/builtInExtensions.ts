/**
 * The extensions compiled into this program (`build-exe --native --with-extension`), at run time.
 *
 * The program's bundle imports a module the build wrote, which leaves them in one global: what each is, and its code as
 * functions. Calling one evaluates the extension's modules anew, as reading its files again does: once per project, and
 * again on a reload. Nothing of an extension runs before a session loads it.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ExtensionFactory, SettingsManager } from "@earendil-works/pi-coding-agent";
import { DefaultPackageManager } from "@earendil-works/pi-coding-agent";
import type { BuiltInExtensionInfo } from "@pi-outpost/shared";
import { minimatch } from "minimatch";
import { loadHostModules } from "./hostModules.ts";
import { ownExecutable } from "./standalone.ts";

/** Set, `--version` loads every built-in extension's code first, and fails saying which does not load. For the build. */
export const CHECK_EXTENSIONS = "PI_OUTPOST_CHECK_BUILT_IN_EXTENSIONS";

interface Place {
  url: string;
  dirname: string;
  filename: string;
  require: NodeJS.Require;
  resolve: (specifier: string) => string;
}

/** One extension as `extensionBundler.mjs` writes it. Its paths are from the program's folder, with `/`. */
export interface BuiltInExtension {
  name: string;
  packageName: string;
  version?: string;
  /** Its package's folder. The entries, skills and prompts are inside it. */
  place: string;
  entries: string[];
  skills: string[];
  prompts: string[];
  /** One per entry. */
  modules: Array<(at: (file: string) => Place, lent: (specifier: string) => unknown) => Promise<{ default?: unknown }>>;
}

const REGISTRY = Symbol.for("pi-outpost.built-in-extensions");

export const builtInExtensions = (): readonly BuiltInExtension[] => (globalThis as { [REGISTRY]?: BuiltInExtension[] })[REGISTRY] ?? [];

const programFolder = () => path.dirname(ownExecutable());

/** A package as bundled code reads it: `__esModule` keeps its default export what it is. */
function lent(module: object): object {
  const view = Object.create(null, { __esModule: { value: true } }) as object;
  for (const key of Object.keys(module)) Object.defineProperty(view, key, { enumerable: true, get: () => (module as Record<string, unknown>)[key] });
  if (!("default" in module)) Object.defineProperty(view, "default", { enumerable: true, value: module });
  return view;
}

/** Evaluate an extension's modules, and give back what each entry exports: its factory. */
export async function evaluateExtension(extension: BuiltInExtension, folder: string = programFolder(), host: typeof loadHostModules = loadHostModules): Promise<ExtensionFactory[]> {
  const root = path.resolve(folder, extension.place);
  // Said here: the code would fail later, on whichever file it happens to want first.
  if (!existsSync(root)) throw new Error(`its files are missing: ${root} must stay beside the program`);
  const modules = (await host()) ?? {};
  const views = new Map<string, object>();
  const at = (file: string): Place => {
    const filename = path.resolve(folder, file);
    const require = createRequire(filename);
    return { filename, dirname: path.dirname(filename), url: pathToFileURL(filename).href, require, resolve: (specifier) => pathToFileURL(require.resolve(specifier)).href };
  };
  const factories: ExtensionFactory[] = [];
  for (const [index, evaluate] of extension.modules.entries()) {
    const fromDisk = createRequire(path.join(root, extension.entries[index]!));
    const require = (specifier: string): unknown => {
      const module = modules[specifier];
      if (module === undefined) return fromDisk(specifier);
      if (!views.has(specifier)) views.set(specifier, lent(module));
      return views.get(specifier);
    };
    const { default: exported } = await evaluate(at, require);
    // Compiled to CommonJS, its default export is one deeper.
    const factory = typeof exported === "function" ? exported : (exported as { default?: unknown } | undefined)?.default;
    if (typeof factory !== "function") throw new Error(`${extension.entries[index]} does not export an extension`);
    factories.push(factory as ExtensionFactory);
  }
  return factories;
}

/** Factories kept per project folder, as pi keeps those it read from files. */
const evaluated = new Map<string, ExtensionFactory[]>();

/**
 * What the SDK loads for one session of a project. The SDK calls a factory once as the session is made and again on each
 * reload: the second call and those after evaluate the extension anew.
 */
export function builtInFactory(extension: BuiltInExtension, cwd: string, evaluate: (extension: BuiltInExtension) => Promise<ExtensionFactory[]> = evaluateExtension): { name: string; factory: ExtensionFactory } {
  const key = `${extension.name}\0${cwd}`;
  let loaded = false;
  return {
    name: extension.name,
    factory: async (pi) => {
      const kept = loaded ? undefined : evaluated.get(key);
      loaded = true;
      const factories = kept ?? (await evaluate(extension));
      evaluated.set(key, factories);
      for (const factory of factories) await factory(pi);
    },
  };
}

/**
 * Whether the settings turn it off, by pi's rule for its own built-in ones: `!pattern` excludes, `+builtin:<name>` puts
 * back, `-builtin:<name>` has the last word, whatever their order. A project that says something overrides the agent's.
 */
function turnedOff(name: string, settingsManager: SettingsManager): boolean {
  const id = `builtin:${name}`;
  const saidBy = (entries: readonly string[] = []): boolean | undefined => {
    if (entries.includes(`-${id}`)) return true;
    if (entries.includes(`+${id}`)) return false;
    return entries.some((entry) => entry.startsWith("!") && minimatch(id, entry.slice(1))) ? true : undefined;
  };
  return saidBy(settingsManager.getProjectSettings().extensions) ?? saidBy(settingsManager.getGlobalSettings().extensions) ?? false;
}

/** The package a file or folder is part of, or undefined. */
function packageAt(file: string): { name?: string; version?: string } | undefined {
  for (let dir = file; ; dir = path.dirname(dir)) {
    try {
      return JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { name?: string; version?: string };
    } catch {
      if (dir === path.dirname(dir)) return undefined;
    }
  }
}

export interface InstalledPlaces {
  cwd: string;
  agentDir: string;
  /** The settings pi reads for this project, without what the user has not allowed. */
  settingsManager: SettingsManager;
  /** Extensions the configuration names by path. */
  extensionPaths: readonly string[];
}

/** The packages extensions are loaded from here, by name, with the version of each. */
function installedPackages({ cwd, agentDir, settingsManager, extensionPaths }: InstalledPlaces): Map<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  const add = (place: string, folderName?: string) => {
    if (!existsSync(place)) return;
    const manifest = packageAt(place);
    const name = manifest?.name ?? folderName;
    if (name !== undefined) found.set(name, manifest?.version);
  };
  const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager });
  for (const { installedPath } of manager.listConfiguredPackages()) if (installedPath !== undefined) add(installedPath);
  for (const file of extensionPaths) add(file);
  const own = path.join(agentDir, "extensions");
  for (const entry of existsSync(own) ? readdirSync(own) : []) {
    const folder = path.join(own, entry);
    // Only one that holds an extension: some keep their logs in a folder of their name.
    const holds = ["package.json", "index.ts", "index.js"].some((file) => existsSync(path.resolve(folder, file)));
    if (holds && statSync(folder).isDirectory()) found.set(existsSync(path.join(folder, "package.json")) ? (packageAt(folder)?.name ?? entry) : entry, packageAt(folder)?.version);
  }
  return found;
}

export interface BuiltInChoice {
  /** Those a session of this project loads. */
  load: BuiltInExtension[];
  /** Every one, and what becomes of it, as Settings shows it. */
  described: BuiltInExtensionInfo[];
}

/** Which built-in extensions a project's sessions load: not one turned off, nor one whose package is installed. */
export function chooseBuiltIn(places: InstalledPlaces & { noExtensions: boolean }, all: readonly BuiltInExtension[] = builtInExtensions()): BuiltInChoice {
  if (all.length === 0) return { load: [], described: [] };
  const installed = installedPackages(places);
  const load: BuiltInExtension[] = [];
  const described = all.map((extension): BuiltInExtensionInfo => {
    const { name, packageName, version } = extension;
    const info = { name, ...(version === undefined ? {} : { version }) };
    if (places.noExtensions || turnedOff(name, places.settingsManager)) return { ...info, state: "off" };
    if (installed.has(packageName)) {
      const other = installed.get(packageName);
      return { ...info, state: "replaced", ...(other === undefined ? {} : { installed: other }) };
    }
    load.push(extension);
    return { ...info, state: "loaded" };
  });
  return { load, described };
}

/** The files of these extensions, for what reads them by path: skills, prompts, and another process's `--extension`. */
export function builtInPaths(extensions: readonly BuiltInExtension[], folder: string = programFolder()): { entries: string[]; skills: string[]; prompts: string[] } {
  const under = (kind: "entries" | "skills" | "prompts") => extensions.flatMap((extension) => extension[kind].map((file) => path.resolve(folder, extension.place, file)));
  return { entries: under("entries"), skills: under("skills"), prompts: under("prompts") };
}

/** For the build: load every one's code, and say which does not load. */
export async function checkBuiltInExtensions(): Promise<string[]> {
  const problems: string[] = [];
  for (const extension of builtInExtensions()) {
    try {
      await evaluateExtension(extension);
    } catch (error) {
      problems.push(`${extension.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems;
}
