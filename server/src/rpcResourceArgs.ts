/**
 * The resource configuration, expressed as `pi` command-line flags.
 *
 * The embedded runtime hands skills, extensions, prompt templates, the tool
 * allowlist and the system prompt straight to `createAgentSessionServices`. An
 * RPC child cannot be handed objects, but pi exposes the same choices as flags
 * (`--skill`, `--extension`, `--prompt-template`, `--tools`, `--system-prompt`,
 * `--append-system-prompt`, and the matching `--no-*` switches), so the same
 * configuration produces the same resource set on both runtimes.
 *
 * Without this, an operator's `skillPaths` and `noExtensions` would be silently
 * ignored in RPC mode while pi quietly discovered *its own* `.pi/` and
 * `~/.pi/agent/` resources instead — a different agent than the one configured.
 *
 * Every value is one argv element: nothing here is a shell string, so a skill
 * path with a space and a multi-line system prompt both arrive intact.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { besideDir } from "@pi-outpost/office/beside.ts";
import { allExtensionPaths, allSkillPaths, type AppConfig } from "./config.ts";

export interface RpcResourceContext {
  /** Skills shipped with pi-outpost, already filtered by `noSkills` upstream. */
  bundledSkills: string[];
  /** The files of the extensions compiled into this program that this project loads. */
  builtIn?: { entries: string[]; skills: string[]; prompts: string[] };
  /** The final prompt suffix, web-UI context block included when enabled. */
  appendSystemPrompt: string[];
}

/**
 * Which configuration key produced which flag.
 *
 * Pi-derived agents do not all speak the same command line: OMP, for instance,
 * has no `--skill` path loader (only a `--skills=<glob>` filter) and no
 * prompt-template flags at all. Such a child exits reporting "unknown flags",
 * which names the flag but not the setting — and the operator wrote the setting,
 * not the flag. This table turns one into the other in the startup error.
 */
const FLAG_ORIGIN = new Map<string, string>([
  ["--extension", "extensionPaths/userExtensionPaths/extensionScripts"],
  ["--no-extensions", "noExtensions"],
  ["--skill", "skillPaths (and the bundled skills)"],
  ["--no-skills", "noSkills"],
  ["--prompt-template", "promptPaths"],
  ["--no-prompt-templates", "noPromptTemplates"],
  ["--tools", "tools"],
  ["--system-prompt", "systemPrompt"],
  ["--append-system-prompt", "appendSystemPrompt"],
  ["--offline", "offline"],
]);

/**
 * A sentence naming the settings behind the flags a child rejected, or nothing
 * when its complaint is about something pi-outpost did not put there.
 */
export function explainRejectedFlags(childOutput: string): string | undefined {
  const rejected = [...FLAG_ORIGIN.keys()].filter((flag) => new RegExp(`${flag}(?![\\w-])`).test(childOutput));
  if (rejected.length === 0) return undefined;
  const named = rejected.map((flag) => `${flag} (from "${FLAG_ORIGIN.get(flag)}")`).join(", ");
  return `That executable does not accept ${named}. Either remove the setting, or use an agent that supports it.`;
}

/**
 * Where the child can load pi-outpost's own tools from (see piOutpostTools.ts).
 *
 * Two shapes, checked in this order: the bundle a build emits next to the server
 * bundle, then the TypeScript source next to this file in a checkout — pi's loader
 * reads `.ts` directly. Nothing is guessed: if neither exists, the caller gets an
 * error naming both, because starting an RPC child that silently lacks
 * `present_structure` and the document extractors would look like the agent simply
 * choosing not to use them.
 */
export const resolveToolsExtension = (writeTo?: string): Promise<string> => resolveOwnExtension("pi-outpost-tools.mjs", "piOutpostTools.ts", writeTo);

/** The extension that carries extension apps out of the child (see extensionAppRelay.ts). Loaded first. */
export const resolveAppRelayExtension = (writeTo?: string): Promise<string> => resolveOwnExtension("pi-outpost-app-relay.mjs", "extensionAppRelayChild.ts", writeTo);

/** Inlined in a standalone executable's bundle only (server/scripts/rpc-extensions.mjs): file name to gzipped, base64 source. */
declare const __PI_OUTPOST_RPC_EXTENSIONS__: Record<string, string>;
const carriedExtensions = (): Record<string, string> => (typeof __PI_OUTPOST_RPC_EXTENSIONS__ === "object" ? __PI_OUTPOST_RPC_EXTENSIONS__ : {});

/**
 * An extension the executable carries, as the file its RPC child is given: named by its content, so
 * another version writes its own, and put in place at once, as two servers may start together.
 */
export async function writeCarriedExtension(name: string, carried: string, directory: string): Promise<string> {
  const { name: stem, ext } = path.parse(name);
  const code = await writeOnce(`${stem}-code${ext}`, gunzipSync(Buffer.from(carried, "base64")), directory);
  return writeOnce(name, Buffer.from(carriedEntry(path.basename(code), besideDir())), directory);
}

/** What pi loads: small enough to translate at once, it hands its SDK, and the executable's folder, to the code and lets node import that. */
const carriedEntry = (code: string, beside: string | undefined): string => `import * as sdk from "@earendil-works/pi-coding-agent";
globalThis[Symbol.for("pi-outpost.rpc-sdk")] = sdk;
globalThis[Symbol.for("pi-outpost.beside")] = ${JSON.stringify(beside)};
export default async (pi) => (await import(new URL(${JSON.stringify(`./${code}`)}, import.meta.url).href)).default(pi);
`;

async function writeOnce(name: string, source: Buffer, directory: string): Promise<string> {
  const { name: stem, ext } = path.parse(name);
  const file = path.join(directory, `${stem}-${createHash("sha256").update(source).digest("hex").slice(0, 16)}${ext}`);
  if (await fs.readFile(file).then((present) => present.equals(source), () => false)) return file;
  await fs.mkdir(directory, { recursive: true });
  const partial = `${file}.${process.pid}`;
  await fs.writeFile(partial, source);
  await fs.rename(partial, file);
  return file;
}

async function resolveOwnExtension(bundle: string, source: string, writeTo?: string): Promise<string> {
  // `fileURLToPath`, never `url.pathname`: a pathname is percent-encoded and keeps
  // its leading slash, so a checkout under "~/My Projects/" yields "%20" and a
  // Windows path yields "/C:/…". Both fail every `access` below, and RPC mode would
  // refuse to start at all on a directory whose only sin is having a space in it.
  const candidates = [
    new URL(`./${bundle}`, import.meta.url),
    new URL(`./${source}`, import.meta.url),
  ].map((url) => fileURLToPath(url));
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try the next shape
    }
  }
  const carried = carriedExtensions()[bundle];
  if (carried !== undefined && writeTo !== undefined) return writeCarriedExtension(bundle, carried, writeTo);
  throw new Error(
    `[pi] the RPC runtime needs pi-outpost's own extension, and neither ${candidates.join(" nor ")} exists. ` +
      `A packaged build must ship ${bundle} next to the server bundle.`,
  );
}

export function rpcResourceArgs(config: AppConfig, context: RpcResourceContext): string[] {
  const args: string[] = [];
  const each = (flag: string, values: readonly string[]) => {
    for (const value of values) args.push(flag, value);
  };

  // Discovery switches first, so an explicit path that follows still loads: pi
  // keeps `-e`/`--skill` paths under `--no-extensions`/`--no-skills`, which is the
  // same rule the embedded loader applies to additionalSkillPaths.
  if (config.noExtensions) args.push("--no-extensions");
  each("--extension", [...allExtensionPaths(config), ...config.extensionScripts, ...(context.builtIn?.entries ?? [])]);

  if (config.noSkills) args.push("--no-skills");
  // The operator's paths come first for the same reason as in the embedded
  // runtime: the loader keeps the first skill under a given name, so theirs must
  // precede ours for an override to override anything.
  each("--skill", [...allSkillPaths(config), ...(config.noSkills ? [] : (context.builtIn?.skills ?? [])), ...context.bundledSkills]);

  if (config.noPromptTemplates) args.push("--no-prompt-templates");
  each("--prompt-template", [...config.promptPaths, ...(config.noPromptTemplates ? [] : (context.builtIn?.prompts ?? []))]);

  if (config.tools !== undefined) args.push("--tools", config.tools.join(","));

  if (config.systemPrompt !== undefined) args.push("--system-prompt", config.systemPrompt);
  each("--append-system-prompt", context.appendSystemPrompt);

  // The embedded runtime gets this through PI_OFFLINE, which the child inherits;
  // passing the flag too makes the intent visible in the logged command line.
  if (config.offline) args.push("--offline");

  return args;
}
