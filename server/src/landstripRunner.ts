/**
 * landstrip's command line, which changed meaning between versions.
 *
 * `landstrip run -p <policy>` confined up to 0.22. From 0.26 it applies no rule at all unless a
 * shield is named (`-s container`), and the versions between either want one that this server does not
 * know or report refusals in a form it does not read. So the version is asked before anything runs,
 * and one this server was not checked against is refused: a wrong guess here is a command that
 * runs unconfined.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

type Exec = (file: string, args: string[], options: { timeout: number }) => Promise<{ stdout: string; stderr: string }>;

/** How to call this landstrip. `shields` is empty for the versions that confine without naming one. */
export type LandstripCommandLine = { shields: string[] } | { unsupported: string };

const VERSION_TIMEOUT_MS = 5_000;

/** What `landstrip --version` says, or undefined when it is not landstrip's answer. */
export function landstripVersion(output: string): { major: number; minor: number; text: string } | undefined {
  const match = /^landstrip v?((\d+)\.(\d+)\.\d+\S*)\s*$/m.exec(output);
  return match ? { major: Number(match[2]), minor: Number(match[3]), text: match[1]! } : undefined;
}

/**
 * The command line for a version. A runner that does not tell its version keeps the old one: only
 * landstrip before 0.23 answers `doctor` in the shape `checkRunner` then accepts.
 */
export function landstripCommandLine(versionOutput: string, platform: NodeJS.Platform = process.platform): LandstripCommandLine {
  const version = landstripVersion(versionOutput);
  if (version === undefined || (version.major === 0 && version.minor <= 22)) return { shields: [] };
  if (version.major === 0 && version.minor === 27 && platform === "linux") return { shields: ["container"] };
  const advice = RUNNER_ELSEWHERE[platform] ?? "use landstrip 0.27.12, or 0.22.11";
  return { unsupported: `pi-outpost cannot confine with landstrip ${version.text} on this system: ${advice} (docs/sandboxing.md)` };
}

/** Where landstrip is not the runner the documentation gives, the refusal names the one that is. */
const RUNNER_ELSEWHERE: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'use MXC, the runner "mxc"',
  darwin: 'use Seatbelt, the runner "seatbelt", or MXC, "mxc", on Apple silicon',
};

const defaultExec: Exec = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...options, windowsHide: true }, (error, stdout, stderr) => (error ? reject(error) : resolve({ stdout, stderr })));
  });

/** One answer per binary, asked again when the file changes: an upgrade under a running server must not be called the old way. */
const known = new Map<string, Promise<LandstripCommandLine>>();

export async function askLandstrip(runner: string, exec: Exec = defaultExec, platform: NodeJS.Platform = process.platform): Promise<LandstripCommandLine> {
  const ask = () =>
    exec(runner, ["--version"], { timeout: VERSION_TIMEOUT_MS }).then(
      ({ stdout }) => landstripCommandLine(stdout, platform),
      () => landstripCommandLine("", platform),
    );
  if (exec !== defaultExec) return ask();
  const file = await stat(runner).catch(() => undefined);
  if (file === undefined) return ask();
  const key = [runner, platform, file.dev, file.ino, file.size, file.mtimeMs].join("\0");
  let answer = known.get(key);
  if (answer === undefined) {
    answer = ask();
    known.set(key, answer);
  }
  return answer;
}

let records: string | undefined;

/**
 * Where landstrip 0.27 keeps a record of each run: `$XDG_CACHE_HOME`, else `$HOME/.cache`. A confined
 * command's home is the project, so by default the records would litter it — and the command could
 * replace their folder with a link, for landstrip, which is not confined, to write through. So: a
 * directory of the server's own, named in no policy, for the life of the process.
 */
function recordsDirectory(): string {
  if (records === undefined) {
    const made = mkdtempSync(path.join(tmpdir(), "pi-outpost-landstrip-"));
    records = made;
    process.once("exit", () => rmSync(made, { recursive: true, force: true }));
  }
  return records;
}

/**
 * What to start for a confined command: landstrip's arguments and the environment it starts with.
 * Throws for a version this server cannot confine with.
 */
export async function landstripLaunch(
  runner: string,
  policyFile: string,
  command: string[],
  env: Record<string, string>,
): Promise<{ args: string[]; env: Record<string, string> }> {
  const line = await askLandstrip(runner);
  if ("unsupported" in line) throw new Error(line.unsupported);
  if (line.shields.length === 0) return { args: ["run", "-p", policyFile, "--", ...command], env };
  // The records' directory is landstrip's business: the command gets back the variable it had.
  const restored = env.XDG_CACHE_HOME === undefined ? ["-u", "XDG_CACHE_HOME"] : [`XDG_CACHE_HOME=${env.XDG_CACHE_HOME}`];
  return {
    args: ["run", ...line.shields.flatMap((shield) => ["-s", shield]), "-p", policyFile, "--", "/usr/bin/env", ...restored, ...command],
    env: { ...env, XDG_CACHE_HOME: recordsDirectory() },
  };
}
