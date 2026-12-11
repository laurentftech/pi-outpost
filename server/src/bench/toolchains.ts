/**
 * The compilers and interpreters code tasks need, found on the machine running the benchmark
 * (a Windows PC, a Linux box). The agent's shell inherits the same PATH, so what is found here
 * is what the agent can use.
 *
 * A missing toolchain skips the tasks that need it, recorded as skipped: never as a failure,
 * which would charge the model for the machine.
 */
import { spawn } from "node:child_process";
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
      child = spawn(command.command, [...command.prefix, ...args], { cwd: options.cwd, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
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
}

export type Toolchains = Partial<Record<Toolchain, FoundToolchain>>;

/** The first line that says something: Java prints "Picked up JAVA_TOOL_OPTIONS" first where that is set. */
const firstLine = (result: RunResult) =>
  `${result.stdout}\n${result.stderr}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("Picked up ")) ?? "";

/** `probe` is a parameter so tests can stand in for the machine. */
export async function detectToolchains(cwd: string, probe = runProgram): Promise<Toolchains> {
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
    // javac compiles and java runs: a JRE without a JDK, or the reverse, is no Java toolchain.
    const runtime = await probe({ command: "java", prefix: [] }, ["-version"], { cwd, timeoutMs: 15_000 });
    if (runtime.code !== 0) delete found.java;
  }
  return found;
}

/** The command a check step names, or undefined when its toolchain is missing. */
export function programCommand(program: Program, toolchains: Toolchains): Command | undefined {
  switch (program) {
    case "python":
      return toolchains.python?.command;
    case "node":
      return toolchains.node?.command;
    case "javac":
      return toolchains.java ? { command: "javac", prefix: [] } : undefined;
    case "java":
      return toolchains.java ? { command: "java", prefix: [] } : undefined;
    case "g++":
      return toolchains.cpp?.command;
    case "gfortran":
      return toolchains.fortran?.command;
  }
}
