/**
 * `pi-outpost build-exe --native`: the bundle this package carries, compiled ahead of time by Bun.
 *
 * Faster to start and lighter in memory than the executable `node --build-sea` makes, for a machine that
 * accepts Bun but not the precompiled package, or for whoever wants to build what they run. Bun is found,
 * never fetched: installing it stays the user's decision, through their own registry.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { BuildExeError, type BuildResult, findBuildInputs, placeBeside, producedExecutableRuns, run } from "./buildExe.ts";
import { findOnPath } from "./config.ts";
import { globalNodeModules } from "./update.ts";

/** The one version compiled with: its ahead-of-time compiler is experimental, and each release may change it. */
export const BUN_VERSION = "1.5.0";
/** Holds `bun.exe` as a plain file: no install script to approve. */
export const BUN_PACKAGE = "@oven/bun-windows-x64";

/**
 * What Bun is asked for. A program it compiles may read `.env` and `bunfig.toml` where it is started, and
 * the latter names code to run first: in a project the agent writes to, that is a way out of the sandbox.
 * `--aot` leaves them alone by default; said here, so that no default decides it.
 */
export function nativeCompileArgs(bundle: string, outfile: string): string[] {
  return [
    "build",
    "--compile",
    "--aot",
    "--aot-allow-code-from-disk", // extensions
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    "--no-compile-autoload-tsconfig",
    "--no-compile-autoload-package-json",
    bundle,
    "--outfile",
    outfile,
  ];
}

type Run = typeof run;

/** Where Bun may be, the nearest first. The global folder last: asking npm for it takes a process. */
export function* bunCandidates(from: string = import.meta.url, globalRoot: () => string | undefined = globalNodeModules): Generator<string> {
  try {
    yield path.join(path.dirname(createRequire(from).resolve(`${BUN_PACKAGE}/package.json`)), "bin", "bun.exe");
  } catch {
    // not installed beside pi-outpost
  }
  const onPath = findOnPath("bun.exe");
  if (onPath !== undefined) yield onPath;
  const root = globalRoot();
  if (root !== undefined) yield path.join(root, ...BUN_PACKAGE.split("/"), "bin", "bun.exe");
}

/** The Bun to compile with, or a refusal saying what was found and what to install. */
export function findBun(named: string | undefined, cwd: string, exec: Run = run, candidates: Iterable<string> = bunCandidates()): string {
  const versionOf = (bun: string) => {
    const answer = exec(bun, ["--version"]);
    return answer.ok ? answer.output.trim() : undefined;
  };
  if (named !== undefined) {
    const bun = path.resolve(cwd, named);
    const version = versionOf(bun);
    if (version === undefined) throw new BuildExeError(`${bun} is not a Bun that runs`);
    if (version !== BUN_VERSION) throw new BuildExeError(`${bun} is Bun ${version}, and the native program is compiled with Bun ${BUN_VERSION} only`);
    return bun;
  }
  const others: string[] = [];
  for (const bun of candidates) {
    const version = versionOf(bun);
    if (version === BUN_VERSION) return bun;
    if (version !== undefined) others.push(`${bun} is Bun ${version}`);
  }
  throw new BuildExeError(
    `${others.length > 0 ? `${others.join(", ")}, and the native program is compiled with Bun ${BUN_VERSION} only` : `the native program is compiled with Bun ${BUN_VERSION}, which was not found`} — ` +
      `install it with "npm install -g ${BUN_PACKAGE}@${BUN_VERSION}", or name one with --bun <path>`,
  );
}

export interface NativeBuildOptions {
  out?: string;
  force?: boolean;
  cwd?: string;
  /** A Bun named by the user, instead of the one found. */
  bun?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  log?: (line: string) => void;
  /** Overridable for tests, as in `buildExecutable`. */
  inputsFrom?: string;
  run?: Run;
  candidates?: Iterable<string>;
  check?: typeof producedExecutableRuns;
}

/** Compile the native program and place its files, or refuse saying what to do. */
export function buildNativeExecutable(options: NativeBuildOptions = {}): BuildResult {
  const target = compileNativeExecutable(options);
  return placeBeside({ path: target, method: "bun-aot" }, options.platform ?? process.platform, options.force, options.log ?? ((line: string) => console.log(line)));
}

/** The program alone, for the npm package, which gets its native modules from npm. Nothing is left behind by a refusal. */
export function compileNativeExecutable(options: NativeBuildOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const cwd = options.cwd ?? process.cwd();
  const log = options.log ?? ((line: string) => console.log(line));
  const exec = options.run ?? run;
  if (platform !== "win32" || arch !== "x64") {
    throw new BuildExeError(`the native program is built on Windows x64 only, not ${platform} ${arch} — run "pi-outpost build-exe" without --native`);
  }
  const target = path.resolve(cwd, options.out ?? "pi-outpost-native.exe");
  if (fs.existsSync(target) && options.force !== true) throw new BuildExeError(`${target} already exists — pass --force to replace it`);
  if (!fs.existsSync(path.dirname(target))) throw new BuildExeError(`${path.dirname(target)} does not exist`);
  const { bundle } = findBuildInputs(options.inputsFrom);
  if (bundle === undefined) {
    throw new BuildExeError("no bundle beside this installation — build from an installed package (npm i pi-outpost) or a clone, not from an executable");
  }
  const bun = findBun(options.bun, cwd, exec, options.candidates);

  // Compiled beside the target, so that putting it in place is a rename; and by a Bun started in an
  // empty folder, as it reads the `bunfig.toml` of the one it is started in. The bundle is compiled from
  // there too: the program remembers where its source was, and would look there first for native modules.
  const unfinished = fs.mkdtempSync(path.join(path.dirname(target), ".pi-outpost-native-"));
  const nowhere = fs.mkdtempSync(path.join(os.tmpdir(), "pi-outpost-bun-"));
  try {
    const compiled = path.join(unfinished, "pi-outpost.exe");
    const source = path.join(nowhere, "pi-outpost.mjs");
    fs.copyFileSync(bundle, source);
    log(`[build-exe] compiling with Bun ${BUN_VERSION} (${bun}): about a minute, and 2 GB of memory`);
    const built = exec(bun, nativeCompileArgs(source, compiled), { cwd: nowhere });
    if (!built.ok) throw new BuildExeError(`Bun could not compile it: ${built.output.split(/\r?\n/).slice(-20).join("\n")}`);
    const verdict = (options.check ?? producedExecutableRuns)(compiled);
    if (!verdict.ok) throw new BuildExeError(`Bun compiled a program that does not run — ${verdict.detail}`);
    try {
      fs.renameSync(compiled, target);
    } catch (error) {
      throw new BuildExeError(`could not write ${target} — is it running? (${(error as NodeJS.ErrnoException).code})`);
    }
  } finally {
    fs.rmSync(unfinished, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    fs.rmSync(nowhere, { recursive: true, force: true });
  }
  return target;
}
