/**
 * The programs behind the agent's `find` and `grep` tools: fd and ripgrep.
 *
 * pi looks for them in `<agent directory>/bin`, then on the PATH, then downloads them. A trial has a
 * fresh agent directory and downloads nothing, so without care `find` fails on every call there
 * while it works in real use. Each trial is given the ones this machine's pi already has.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

/** What pi calls each program, where it looks on the PATH, and the tool that needs it. */
const PROGRAMS = [
  { name: "fd", onPath: ["fd", "fdfind"], tool: "find" },
  { name: "rg", onPath: ["rg"], tool: "grep" },
] as const;

export interface SearchTools {
  /** Files to copy into each trial's `bin`. */
  files: string[];
  /** What the agent's tools will lack, in words. */
  missing: string[];
}

const runs = (program: string) => spawnSync(program, ["--version"], { stdio: "ignore", windowsHide: true }).error === undefined;

/** Looks in each agent directory's `bin`, in order; a program found on the PATH needs no copy. */
export async function findSearchTools(agentDirs: readonly string[], isOnPath: (program: string) => boolean = runs): Promise<SearchTools> {
  const found: SearchTools = { files: [], missing: [] };
  for (const program of PROGRAMS) {
    const file = process.platform === "win32" ? `${program.name}.exe` : program.name;
    const candidates = agentDirs.map((dir) => path.join(dir, "bin", file));
    const here: string[] = [];
    for (const candidate of candidates) if (await fs.stat(candidate).then((stat) => stat.isFile(), () => false)) here.push(candidate);
    if (here.length > 0) found.files.push(here[0]!);
    else if (!program.onPath.some(isOnPath)) {
      found.missing.push(`${program.name} is not installed: the agent's "${program.tool}" tool will fail on every call — put ${file} on the PATH or in ${path.dirname(candidates.at(-1) ?? file)}`);
    }
  }
  return found;
}

export async function installSearchTools(tools: SearchTools, agentDir: string): Promise<void> {
  if (tools.files.length === 0) return;
  const bin = path.join(agentDir, "bin");
  await fs.mkdir(bin, { recursive: true });
  for (const file of tools.files) await fs.copyFile(file, path.join(bin, path.basename(file)));
}
