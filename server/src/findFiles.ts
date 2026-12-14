/**
 * pi's `find` tool where fd is missing.
 *
 * pi runs fd, and downloads it when the machine has none. Where the download is impossible — an
 * air-gapped machine — the tool then failed on every call, and models went looking through the
 * shell instead. Here the same tool falls back on a search of our own, under the rules pi gives fd.
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createFindToolDefinition, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import ignore, { type Ignore } from "ignore";
import { Minimatch } from "minimatch";

/** What fd reads, the later winning over the earlier. */
const IGNORE_FILES = [".gitignore", ".ignore", ".fdignore"];

/** What pi asks of any replacement for fd. */
const NEVER_SEARCHED = new Set([".git", "node_modules"]);

interface Rules {
  /** The directory the rules are relative to. */
  base: string;
  rules: Ignore;
}

async function rulesOf(dir: string): Promise<Rules | undefined> {
  const texts = await Promise.all(IGNORE_FILES.map((name) => fs.readFile(path.join(dir, name), "utf8").catch(() => "")));
  return texts.some((text) => text.trim() !== "") ? { base: dir, rules: ignore().add(texts.join("\n")) } : undefined;
}

const posix = (relative: string) => relative.split(path.sep).join("/");

/** The nearest rules that say something decide, as git does. */
function isIgnored(chain: readonly Rules[], target: string, directory: boolean): boolean {
  for (let i = chain.length - 1; i >= 0; i--) {
    const relative = posix(path.relative(chain[i]!.base, target)) + (directory ? "/" : "");
    const verdict = chain[i]!.rules.test(relative);
    if (verdict.ignored) return true;
    if (verdict.unignored) return false;
  }
  return false;
}

const isRepository = (dir: string) => fs.stat(path.join(dir, ".git")).then(() => true, () => false);

/** The rules above `root` that reach it: those of its own repository, up to its top. */
async function inheritedRules(root: string): Promise<Rules[]> {
  const above: string[] = [];
  for (let dir = root; !(await isRepository(dir)); ) {
    const parent = path.dirname(dir);
    if (parent === dir) return []; // in no repository: only what is under the search path counts
    above.unshift((dir = parent));
  }
  return (await Promise.all(above.map(rulesOf))).filter((rules) => rules !== undefined);
}

/**
 * Every file and directory under `root` that `pattern` names, at most `limit`, as absolute paths,
 * a directory ending with a separator. A pattern without `/` is matched against names at any depth,
 * one with a `/` against the path from `root`; one all in lower case is matched without case. Hidden
 * files are searched, links are listed but not followed, and what git ignores is left out, as is any
 * `node_modules`.
 */
export async function findFiles(pattern: string, root: string, options: { limit: number; signal?: AbortSignal }): Promise<string[]> {
  const wanted = (process.platform === "win32" ? pattern.replaceAll("\\", "/") : pattern).replace(/^(?:\.\/)+/, "");
  const byPath = wanted.includes("/");
  const absolute = path.isAbsolute(wanted);
  // minimatch's "src/**" matches src itself, and fd's does not.
  const matcher = new Minimatch(wanted.replace(/\/\*\*$/, "/**/*"), { dot: true, noext: true, nocomment: true, nonegate: true, nocase: wanted === wanted.toLowerCase() });
  const found: string[] = [];

  const walk = async (dir: string, inherited: readonly Rules[]): Promise<void> => {
    options.signal?.throwIfAborted();
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === root) throw error;
      return; // a directory this account cannot read hides only itself
    }
    const own = await rulesOf(dir);
    // A repository inside the tree starts afresh: its parent's rules stop at its door.
    const outer = dir !== root && entries.some((entry) => entry.name === ".git") ? [] : inherited;
    const chain = own ? [...outer, own] : outer;
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (found.length >= options.limit) return;
      const target = path.join(dir, entry.name);
      const directory = entry.isDirectory();
      if ((directory && NEVER_SEARCHED.has(entry.name)) || isIgnored(chain, target, directory)) continue;
      const subject = !byPath ? entry.name : absolute ? posix(target) : posix(path.relative(root, target));
      if (matcher.match(subject)) found.push(directory ? target + path.sep : target);
      if (directory) await walk(target, chain);
    }
  };
  await walk(root, await inheritedRules(root));
  return found.slice(0, options.limit);
}

/** What pi's tool answers when it has no fd (dist/core/tools/find.js). A test holds it to the installed pi. */
export const FD_MISSING = "fd is not available and could not be downloaded";

let fdMissing = false;

/** Tests only: forget that fd was missing. */
export function forgetFdMissing(): void {
  fdMissing = false;
}

/**
 * pi's `find`, which does without fd. fd stays the first choice, and pi may still download it: only once it has
 * said that it cannot does the search become ours, and stays so, rather than trying the network on each call.
 */
export function createFindTool(cwd: string, withFd = createFindToolDefinition(cwd) as ToolDefinition): ToolDefinition {
  const tool: ToolDefinition = {
    ...withFd,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      if (!fdMissing) {
        try {
          return await withFd.execute(toolCallId, params, signal, onUpdate, ctx);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== FD_MISSING) throw error;
          fdMissing = true;
          console.log("[find] fd is not installed and cannot be downloaded: searching without it");
        }
      }
      const without = createFindToolDefinition(cwd, {
        operations: {
          exists: (target) => fs.stat(target).then(() => true, () => false),
          glob: (pattern, root, { limit }) => findFiles(pattern, root, { limit, ...(signal ? { signal } : {}) }),
        },
      }) as ToolDefinition;
      return without.execute(toolCallId, params, signal, onUpdate, ctx);
    },
  };
  ours.add(tool);
  return tool;
}

const ours = new WeakSet<ToolDefinition>();

/**
 * Puts it in place of pi's own `find` among a session's built-in tools. There, rather than as a tool of
 * ours beside them, nothing else changes: whether `find` is active, and an extension's own `find`, which still wins.
 */
export function replaceBuiltInFind(builtIns: Map<string, ToolDefinition>, cwd: string): void {
  const own = builtIns.get("find");
  if (own !== undefined && !ours.has(own)) builtIns.set("find", createFindTool(cwd, own));
}
