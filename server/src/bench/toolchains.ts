/**
 * The compilers and interpreters code tasks need, found on the machine running the benchmark
 * (a Windows PC, a Linux box). The agent's shell inherits the same PATH, so what is found here
 * is what the agent can use.
 *
 * A missing toolchain skips the tasks that need it, recorded as skipped: never as a failure,
 * which would charge the model for the machine.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import type { Program, Toolchain } from "./tasks.ts";

export interface Command {
  command: string;
  /** Arguments that always come first (`py -3`). */
  prefix: string[];
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const KEEP = 1_000_000;

/**
 * This process's environment without `CLASSPATH`, which the agent's confined shell does not get either. Set on the
 * machine (old Java installers do it), it replaces the current folder, and `java` no longer finds the class
 * just compiled there.
 */
const withoutClassPath = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "CLASSPATH"));

/**
 * Runs a program without a shell: the arguments are an argv vector, so nothing is parsed as a
 * command line, on Windows as elsewhere. Each stream keeps its first megabyte.
 */
export function runProgram(command: Command, args: string[], options: { cwd: string; timeoutMs: number }): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command.command, [...command.prefix, ...args], { cwd: options.cwd, env: withoutClassPath(), shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      resolve({ code: null, stdout: "", stderr: error instanceof Error ? error.message : String(error), timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < KEEP) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < KEEP) stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: `${stderr}${error.message}`, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

/** Candidates per toolchain, the first that answers its version flag wins. */
const CANDIDATES: Record<Toolchain, { probe: Command[]; versionArgs: string[] }> = {
  python: {
    probe: [
      { command: "python3", prefix: [] },
      { command: "python", prefix: [] },
      { command: "py", prefix: ["-3"] },
    ],
    versionArgs: ["--version"],
  },
  node: { probe: [{ command: process.execPath, prefix: [] }], versionArgs: ["--version"] },
  java: { probe: [{ command: "javac", prefix: [] }], versionArgs: ["-version"] },
  cpp: { probe: [{ command: "g++", prefix: [] }], versionArgs: ["--version"] },
  fortran: { probe: [{ command: "gfortran", prefix: [] }], versionArgs: ["--version"] },
};

export interface FoundToolchain {
  command: Command;
  /** First line of its version output, recorded with each result. */
  version: string;
  /** A folder that must come first on the PATH, for the agent too, so that the toolchain's programs go together. */
  pathFirst?: string;
}

export type Toolchains = Partial<Record<Toolchain, FoundToolchain>>;

/** The first line that says something: Java prints "Picked up JAVA_TOOL_OPTIONS" first where that is set. */
const firstLine = (result: RunResult) =>
  `${result.stdout}\n${result.stderr}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("Picked up ")) ?? "";

/** `javac 27`, `java version "1.8.0_431"`: 27 and 8. Undefined when it says neither. */
function javaRelease(version: string): number | undefined {
  const release = /^javac (?:1\.)?(\d+)/.exec(version)?.[1] ?? /version "(?:1\.)?(\d+)/.exec(version)?.[1];
  return release === undefined ? undefined : Number(release);
}

/**
 * The folder to put first on the PATH so that `java` runs what `javac` compiles: none when it does already.
 * A machine may have the `java` of an old JRE first (Java 8 in Program Files) and the `javac` of a newer JDK:
 * everything compiled then fails to start. The JDK's own `java` is beside its `javac`, which is asked where
 * it is, as what the PATH names may be a shim (scoop's).
 */
async function matchingJava(compiler: string, cwd: string, probe: typeof runProgram): Promise<{ pathFirst?: string } | { problem: string }> {
  const needed = javaRelease(compiler);
  const release = async (command: string) => {
    const result = await probe({ command, prefix: [] }, ["-version"], { cwd, timeoutMs: 15_000 });
    return result.code === 0 ? { line: firstLine(result), release: javaRelease(firstLine(result)) } : undefined;
  };
  const runs = (found: { release?: number }) => needed === undefined || found.release === undefined || found.release >= needed;
  const onPath = await release("java");
  // A JDK without its java on the PATH, or a JRE alone, is no Java toolchain: the agent would not find it either.
  if (onPath === undefined) return { problem: "java is not installed" };
  if (runs(onPath)) return {};
  const settings = await probe({ command: "javac", prefix: [] }, ["-J-XshowSettings:properties", "-version"], { cwd, timeoutMs: 15_000 });
  const home = /^\s*java\.home = (.+?)\s*$/m.exec(`${settings.stdout}\n${settings.stderr}`)?.[1];
  const bin = home === undefined ? undefined : path.join(home, "bin");
  const own = bin === undefined ? undefined : await release(path.join(bin, "java"));
  if (bin !== undefined && own !== undefined && runs(own)) return { pathFirst: bin };
  return { problem: `${compiler} compiles what the java first on the PATH cannot run (${onPath.line})` };
}

/** `env` with the folders the toolchains need first on its PATH. */
export function toolchainEnvironment(env: NodeJS.ProcessEnv, toolchains: Toolchains): NodeJS.ProcessEnv {
  const first = Object.values(toolchains).flatMap((toolchain) => toolchain?.pathFirst ?? []);
  if (first.length === 0) return env;
  // `Path` on Windows, where a second `PATH` beside it would leave which one wins to chance.
  const name = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [name]: [...first, env[name]].filter(Boolean).join(path.delimiter) };
}

/**
 * `probe` is a parameter so tests can stand in for the machine. `unusable` hears why a toolchain that is
 * there is left out all the same.
 */
export async function detectToolchains(cwd: string, probe = runProgram, unusable: (toolchain: Toolchain, why: string) => void = () => {}): Promise<Toolchains> {
  const found: Toolchains = {};
  for (const name of Object.keys(CANDIDATES) as Toolchain[]) {
    for (const candidate of CANDIDATES[name].probe) {
      // A `python3` that is Windows' Store placeholder exits non-zero, and is passed over here.
      const result = await probe(candidate, CANDIDATES[name].versionArgs, { cwd, timeoutMs: 15_000 });
      if (result.code !== 0) continue;
      found[name] = { command: candidate, version: firstLine(result) };
      break;
    }
  }
  if (found.java) {
    const java = await matchingJava(found.java.version, cwd, probe);
    if ("problem" in java) {
      delete found.java;
      unusable("java", java.problem);
    } else found.java = { ...found.java, ...java };
  }
  return found;
}

/**
 * The command a check step names, or undefined when its toolchain is missing.
 *
 * On Windows, MinGW's g++ links libstdc++ as a DLL by default, and what that DLL allocates (a
 * string's buffer from `ostringstream::str()`, say) never goes through an `operator new` the
 * hidden tests replace to count allocations, while its release in the test program does: the
 * count went below zero on a correct answer. Linked statically, libstdc++ uses the test's own.
 */
export function programCommand(program: Program, toolchains: Toolchains, platform: NodeJS.Platform = process.platform): Command | undefined {
  switch (program) {
    case "python":
      return toolchains.python?.command;
    case "node":
      return toolchains.node?.command;
    case "javac":
      return toolchains.java ? { command: "javac", prefix: [] } : undefined;
    case "java":
      return toolchains.java ? { command: toolchains.java.pathFirst === undefined ? "java" : path.join(toolchains.java.pathFirst, "java"), prefix: [] } : undefined;
    case "g++": {
      const cpp = toolchains.cpp?.command;
      if (cpp === undefined || platform !== "win32") return cpp;
      return { ...cpp, prefix: [...cpp.prefix, "-static-libstdc++", "-static-libgcc"] };
    }
    case "gfortran":
      return toolchains.fortran?.command;
  }
}
