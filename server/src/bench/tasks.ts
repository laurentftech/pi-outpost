/**
 * Benchmark tasks: what the agent is asked, the files it starts from, and how its work is checked.
 *
 * A task is a folder (bench/tasks/<id> in the repository, bench-tasks/<id> in the package):
 *
 *   task.json   what is asked, its criterion and level, and its checks (see TaskSpec)
 *   files/      copied into the agent's fresh workspace (optional)
 *   hidden/     read by the checks only, never shown to the agent: hidden tests
 *
 * Checks are data, not code: the published package carries the tasks as plain files and runs
 * nothing it would have to load from them.
 *
 * A published task never changes. Its fingerprint covers every file in its folder, and results
 * are compared only on equal fingerprints; fixing a task means giving it a new id.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { besideDir } from "@pi-outpost/office/beside.ts";
import { ownExecutable } from "../standalone.ts";

export const CRITERIA = {
  C1: "Reading documents",
  C2: "Producing office documents",
  C3: "Structuring and synthesis",
  C4: "Agentic conduct",
  C5: "Code",
  C6: "Reliability",
} as const;
export type Criterion = keyof typeof CRITERIA;

export const TOOLCHAINS = ["python", "node", "java", "cpp", "fortran"] as const;
export type Toolchain = (typeof TOOLCHAINS)[number];

/** Programs a `program` check may run: a toolchain's own, or one the check compiled. */
export const PROGRAMS = ["python", "node", "javac", "java", "g++", "gfortran"] as const;
export type Program = (typeof PROGRAMS)[number];

export type Check =
  /** The final answer holds every phrase (case, accents' spacing and runs of whitespace ignored). */
  | { kind: "answer"; includes?: string[]; excludes?: string[] }
  /** Some number in the final answer equals `value`, within `tolerance`. French and English notations are read. */
  | { kind: "answer-number"; value: number; tolerance?: number }
  | { kind: "file-exists"; path: string }
  | { kind: "file-absent"; path: string }
  /** A text file the agent wrote holds every phrase. */
  | { kind: "text-file"; path: string; includes: string[] }
  /** A Word document, read back with docx_extract: its headings and text. */
  | { kind: "docx"; path: string; headings?: string[]; includes?: string[] }
  /** A deck, read back with pptx_extract: its slide count and text. */
  | { kind: "pptx"; path: string; slides?: number; includes?: string[] }
  /** The agent called this tool, and at least one call succeeded. */
  | { kind: "tool-called"; tool: string }
  /**
   * Hidden tests: the workspace is copied, `copy` files from hidden/ are added, and each step
   * runs in order. All must exit 0. `exec` runs a program a step compiled (`.exe` added on Windows).
   */
  | { kind: "program"; copy?: string[]; steps: ({ run: Program; args: string[] } | { exec: string; args?: string[] })[] };

export interface TaskSpec {
  id: string;
  criterion: Criterion;
  /** 1: small models pass; 2: separates the middle; 3: separates the large ones. */
  level: 1 | 2 | 3;
  /** The instruction, as someone at the office would type it. */
  prompt: string;
  /** Wall-clock limit for the agent's turn. */
  timeoutSeconds: number;
  /**
   * "smoke": part of `bench check`, the few-minute configuration check.
   * "hard": a suite apart, for models the others no longer separate. See loadTasks.
   */
  tags: string[];
  /** Toolchains needed on the machine running the benchmark; a missing one skips the task. */
  requires: Toolchain[];
  /** For C5: the language the per-language score is reported under. */
  language?: string;
  checks: Check[];
}

export interface Task extends TaskSpec {
  dir: string;
  /** sha256 of every file in the task's folder, paths included (16 hex digits). */
  fingerprint: string;
}

const TASK_ID = /^c[1-6]-[a-z0-9-]+$/;

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item !== "");
}

/** A relative path inside the task or workspace: no `..`, not absolute. */
function relative(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || path.isAbsolute(value) || /^[a-zA-Z]:/.test(value)) return false;
  return !value.split(/[\\/]/).includes("..");
}

export function parseCheck(raw: unknown, where: string): Check {
  const fail = (message: string): never => {
    throw new Error(`${where}: ${message}`);
  };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("a check must be an object");
  const check = raw as Record<string, unknown>;
  const optionalStrings = (name: string) => {
    if (check[name] !== undefined && !strings(check[name])) fail(`"${name}" must be a list of non-empty strings`);
  };
  const needPath = () => {
    if (!relative(check.path)) fail('"path" must be a relative path inside the workspace');
  };
  switch (check.kind) {
    case "answer":
      optionalStrings("includes");
      optionalStrings("excludes");
      if (check.includes === undefined && check.excludes === undefined) fail('an "answer" check needs "includes" or "excludes"');
      break;
    case "answer-number":
      if (typeof check.value !== "number" || !Number.isFinite(check.value)) fail('"value" must be a number');
      if (check.tolerance !== undefined && (typeof check.tolerance !== "number" || check.tolerance < 0)) fail('"tolerance" must be a number ≥ 0');
      break;
    case "file-exists":
    case "file-absent":
      needPath();
      break;
    case "text-file":
      needPath();
      if (!strings(check.includes)) fail('"includes" must be a list of non-empty strings');
      break;
    case "docx":
      needPath();
      optionalStrings("headings");
      optionalStrings("includes");
      break;
    case "pptx":
      needPath();
      optionalStrings("includes");
      if (check.slides !== undefined && (typeof check.slides !== "number" || !Number.isInteger(check.slides) || check.slides < 1)) fail('"slides" must be a positive integer');
      break;
    case "tool-called":
      if (typeof check.tool !== "string" || check.tool === "") fail('"tool" must name a tool');
      break;
    case "program": {
      if (check.copy !== undefined && (!Array.isArray(check.copy) || !check.copy.every(relative))) fail('"copy" must list relative paths under hidden/');
      if (!Array.isArray(check.steps) || check.steps.length === 0) fail('"steps" must be a non-empty list');
      for (const step of check.steps as unknown[]) {
        if (typeof step !== "object" || step === null) fail("a step must be an object");
        const s = step as Record<string, unknown>;
        if ("run" in s) {
          if (!(PROGRAMS as readonly unknown[]).includes(s.run)) fail(`"run" must be one of ${PROGRAMS.join(", ")}`);
          if (!Array.isArray(s.args) || !s.args.every((arg) => typeof arg === "string")) fail('"args" must be a list of strings');
        } else if ("exec" in s) {
          if (!relative(s.exec)) fail('"exec" must be a relative path');
          if (s.args !== undefined && (!Array.isArray(s.args) || !s.args.every((arg) => typeof arg === "string"))) fail('"args" must be a list of strings');
        } else fail('a step has "run" or "exec"');
      }
      break;
    }
    default:
      fail(`unknown check kind ${JSON.stringify(check.kind)}`);
  }
  return check as unknown as Check;
}

export function parseTaskSpec(raw: unknown, file: string): TaskSpec {
  const fail = (message: string): never => {
    throw new Error(`${file}: ${message}`);
  };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("must be a JSON object");
  const spec = raw as Record<string, unknown>;
  if (typeof spec.id !== "string" || !TASK_ID.test(spec.id)) fail('"id" must look like "c2-word-report"');
  if (typeof spec.criterion !== "string" || !(spec.criterion in CRITERIA)) fail(`"criterion" must be one of ${Object.keys(CRITERIA).join(", ")}`);
  if ((spec.id as string).slice(0, 2) !== (spec.criterion as string).toLowerCase()) fail('"id" must start with its criterion, e.g. "c2-"');
  if (spec.level !== 1 && spec.level !== 2 && spec.level !== 3) fail('"level" must be 1, 2 or 3');
  if (typeof spec.prompt !== "string" || spec.prompt.trim() === "") fail('"prompt" must be a non-empty string');
  const timeout = spec.timeoutSeconds ?? 600;
  if (typeof timeout !== "number" || !Number.isInteger(timeout) || timeout <= 0) fail('"timeoutSeconds" must be a positive integer');
  const tags = spec.tags ?? [];
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) fail('"tags" must be a list of strings');
  const requires = spec.requires ?? [];
  if (!Array.isArray(requires) || !requires.every((name) => (TOOLCHAINS as readonly unknown[]).includes(name))) {
    fail(`"requires" may name only ${TOOLCHAINS.join(", ")}`);
  }
  if (spec.criterion === "C5" && typeof spec.language !== "string") fail('a C5 task names its "language"');
  if (!Array.isArray(spec.checks) || spec.checks.length === 0) fail('"checks" must be a non-empty list');
  const checks = (spec.checks as unknown[]).map((check, index) => parseCheck(check, `${file}: checks[${index}]`));
  return {
    id: spec.id as string,
    criterion: spec.criterion as Criterion,
    level: spec.level as 1 | 2 | 3,
    prompt: spec.prompt as string,
    timeoutSeconds: timeout as number,
    tags: tags as string[],
    requires: requires as Toolchain[],
    ...(typeof spec.language === "string" ? { language: spec.language } : {}),
    checks,
  };
}

export async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else if (entry.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

/**
 * A task's identity. Paths are hashed with forward slashes and text with CRLF folded to LF,
 * so a Windows checkout, where git may convert line endings, fingerprints a task exactly as
 * Linux and the published package do.
 */
export async function fingerprintDir(dir: string): Promise<string> {
  const hash = createHash("sha256");
  const files = (await listFiles(dir)).map((file) => file.split(path.sep).join("/")).sort();
  for (const file of files) {
    const bytes = await fs.readFile(path.join(dir, ...file.split("/")));
    const binary = bytes.includes(0);
    hash.update(`${file}\0`);
    hash.update(binary ? bytes : Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8"));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

export async function loadTask(dir: string): Promise<Task> {
  const file = path.join(dir, "task.json");
  const spec = parseTaskSpec(JSON.parse(await fs.readFile(file, "utf8")), file);
  if (spec.id !== path.basename(dir)) throw new Error(`${file}: "id" must match its folder name (${path.basename(dir)})`);
  return { ...spec, dir, fingerprint: await fingerprintDir(dir) };
}

/**
 * Where the tasks are: next to the bundle in the published package, bench/tasks in a checkout,
 * and beside a single executable, which carries no files of its own (docs/sea-packaging.md).
 * The first that exists wins, like the bundled skills (index.ts).
 */
export async function defaultTasksDir(): Promise<string> {
  const candidates = [
    path.resolve(import.meta.dirname, "bench-tasks"),
    path.resolve(import.meta.dirname, "../../../bench/tasks"),
    path.resolve(path.dirname(ownExecutable()), "bench-tasks"),
    path.join(besideDir() ?? import.meta.dirname, "bench-tasks"),
  ];
  for (const candidate of candidates) {
    if (await fs.stat(candidate).then((stat) => stat.isDirectory()).catch(() => false)) return candidate;
  }
  throw new Error(`no benchmark tasks found (looked in ${candidates.join(" and ")})`);
}

/**
 * The suite: the tasks of every folder in `roots`, sorted by id, then narrowed by `filter`.
 * Two folders may not hold the same id: results are keyed by it, so one would silently stand in
 * for the other.
 *
 * `filter` names ids, tags or criteria, comma-separated; "all" is every task. The "hard" tasks are
 * a suite apart: they come only when named by id or tag, never with a criterion nor by default, so
 * that adding one moves no ranking made without them.
 */
export async function loadTasks(roots: string | readonly string[], filter?: string): Promise<Task[]> {
  const wanted = filter?.split(",").map((part) => part.trim()).filter(Boolean);
  const byId = new Map<string, Task>();
  for (const root of typeof roots === "string" ? [roots] : roots) {
    const entries = (await fs.readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory());
    for (const entry of entries) {
      const task = await loadTask(path.join(root, entry.name));
      const clash = byId.get(task.id);
      if (clash) throw new Error(`task "${task.id}" is in both ${clash.dir} and ${task.dir}: give yours another id`);
      byId.set(task.id, task);
    }
  }
  return [...byId.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((task) => {
      const byDefault = !task.tags.includes("hard");
      if (!wanted) return byDefault;
      return wanted.some((want) => want === "all" || task.id === want || task.tags.includes(want) || (byDefault && task.criterion === want.toUpperCase()));
    });
}
