/**
 * Checking a trial: the agent's final answer, the files it left in its workspace, the tools it
 * called, and — for code — hidden tests run on a copy of its work.
 *
 * Office files are read back with pi-outpost's own extractors, the same code the agent's
 * docx_extract and pptx_extract run, so a check sees a document as the agent would.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_DOCX_MAX_BYTES,
  DEFAULT_MAIL_MAX_BYTES,
  DEFAULT_PDF_MAX_BYTES,
  DEFAULT_PPTX_MAX_BYTES,
  DEFAULT_STRUCTURED_EXCHANGE_MAX_BYTES,
  DEFAULT_XLSX_MAX_BYTES,
} from "../config.ts";
import { createPiOutpostTools } from "../piOutpostTools.ts";
import type { Check, Task } from "./tasks.ts";
import { programCommand, runProgram, type Toolchains } from "./toolchains.ts";
import { removeTree } from "../removeTree.ts";

export interface ToolCall {
  name: string;
  isError: boolean;
}

/** What a trial left behind, as the checks see it. */
export interface TrialOutput {
  workspace: string;
  answer: string;
  toolCalls: ToolCall[];
}

export interface CheckResult {
  check: string;
  ok: boolean;
  detail?: string;
}

/** Folds what differs between two ways of writing the same words: case, width, spacing. */
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[   ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Every value a number written in `text` can stand for. "1 234,50" and "1,234.50" are both
 * 1234.5; "1.234" is either 1.234 or 1234, and both are offered, since nothing in the text
 * says which the writer meant.
 */
export function numbersIn(text: string): number[] {
  const values: number[] = [];
  const pattern = /-?\d+(?:[   .,']\d+)*/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[0].replace(/[  ']/g, " ");
    const sign = raw.startsWith("-") ? -1 : 1;
    const body = raw.replace(/^-/, "");
    const groups = body.split(/[ .,]/);
    const marks = (body.match(/[.,]/g) ?? []) as string[];
    const groupedByThousands = groups.slice(1).every((group) => group.length === 3);
    /** The value with the last `.` or `,` as the decimal point, every other separator a thousands one. */
    const withDecimal = () => {
      const at = Math.max(body.lastIndexOf("."), body.lastIndexOf(","));
      return sign * Number(`${body.slice(0, at).replace(/[ .,]/g, "")}.${body.slice(at + 1)}`);
    };
    const whole = () => sign * Number(groups.join(""));
    if (marks.length === 0) {
      // Only spaces, or nothing: "1 234" is a thousands space; "12 5" is two numbers.
      if (groupedByThousands) values.push(whole());
      else values.push(...groups.map((group) => sign * Number(group)));
    } else if (new Set(marks).size > 1) {
      // "1.234,50" or "1,234.50": the last mark is the decimal point.
      values.push(withDecimal());
    } else if (marks.length > 1) {
      // "1.234.567": a mark used twice separates thousands.
      if (groupedByThousands) values.push(whole());
    } else if (groups[groups.length - 1].length !== 3 || !groupedByThousands) {
      values.push(withDecimal());
    } else {
      // "1.234" or "1,234": nothing says which the writer meant, so both.
      values.push(withDecimal(), whole());
    }
  }
  return values.filter((value) => Number.isFinite(value));
}

let extractors: Map<string, ToolDefinition> | undefined;
let extractorsRoot: string | undefined;

/** pi-outpost's tools, confined to the workspace being checked. */
async function tool(name: string, workspace: string): Promise<ToolDefinition> {
  if (extractors === undefined || extractorsRoot !== workspace) {
    const tools = await createPiOutpostTools({
      cwd: workspace,
      maxBytes: {
        pdf: DEFAULT_PDF_MAX_BYTES,
        docx: DEFAULT_DOCX_MAX_BYTES,
        xlsx: DEFAULT_XLSX_MAX_BYTES,
        pptx: DEFAULT_PPTX_MAX_BYTES,
        structuredExchange: DEFAULT_STRUCTURED_EXCHANGE_MAX_BYTES,
        mail: DEFAULT_MAIL_MAX_BYTES,
      },
    });
    extractors = new Map(tools.map((definition) => [definition.name, definition]));
    extractorsRoot = workspace;
  }
  const found = extractors.get(name);
  if (!found) throw new Error(`pi-outpost has no tool named ${name}`);
  return found;
}

/** A document's text, through the extractor the agent itself would call. */
export async function extractText(name: "docx_extract" | "pptx_extract", workspace: string, file: string): Promise<string> {
  const definition = await tool(name, workspace);
  const result = (await definition.execute("bench-check", { path: file, full: true }, undefined, undefined, undefined as never)) as {
    content: { type: string; text?: string }[];
  };
  return result.content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
}

/** Markdown headings, without their hashes. */
export function headingsOf(markdown: string): string[] {
  return markdown
    .split(/\r?\n/)
    .map((line) => /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1])
    .filter((heading): heading is string => heading !== undefined);
}

/** How many slides a pptx_extract answer describes. */
export function slideCount(text: string): number {
  return new Set([...text.matchAll(/^#{1,6}\s*Slide\s+(\d+)\b/gim)].map((match) => match[1])).size;
}

function missing(phrases: string[], haystack: string): string[] {
  const text = normalize(haystack);
  return phrases.filter((phrase) => !text.includes(normalize(phrase)));
}

async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(() => true, () => false);
}

function describe(check: Check): string {
  switch (check.kind) {
    case "answer":
      return "answer";
    case "answer-number":
      return `answer is ${check.value}`;
    case "tool-called":
      return `called ${check.tool}`;
    case "program":
      return "hidden tests";
    default:
      return `${check.kind} ${check.path}`;
  }
}

async function runHiddenTests(check: Extract<Check, { kind: "program" }>, task: Task, output: TrialOutput, toolchains: Toolchains): Promise<CheckResult> {
  // A copy: the hidden tests must not land in the agent's workspace, nor the agent's files be
  // changed by building them.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-bench-check-"));
  try {
    await fs.cp(output.workspace, dir, { recursive: true });
    for (const file of check.copy ?? []) await fs.cp(path.join(task.dir, "hidden", file), path.join(dir, path.basename(file)));
    for (const step of check.steps) {
      const command =
        "run" in step
          ? programCommand(step.run, toolchains)
          : { command: path.join(dir, process.platform === "win32" ? `${step.exec}.exe` : step.exec), prefix: [] };
      if (command === undefined) return { check: "hidden tests", ok: false, detail: `${"run" in step ? step.run : step.exec} is not installed` };
      const result = await runProgram(command, step.args ?? [], { cwd: dir, timeoutMs: 120_000 });
      if (result.code !== 0) {
        const label = "run" in step ? `${step.run} ${step.args.join(" ")}` : step.exec;
        const why = result.timedOut ? "timed out" : `exit ${result.code}`;
        return { check: "hidden tests", ok: false, detail: `${label}: ${why}\n${(result.stdout + result.stderr).slice(-2000)}` };
      }
    }
    return { check: "hidden tests", ok: true };
  } finally {
    await removeTree(dir, { maxRetries: 3 });
  }
}

export async function runCheck(check: Check, task: Task, output: TrialOutput, toolchains: Toolchains): Promise<CheckResult> {
  const name = describe(check);
  try {
    switch (check.kind) {
      case "answer": {
        const absent = missing(check.includes ?? [], output.answer);
        const present = (check.excludes ?? []).filter((phrase) => normalize(output.answer).includes(normalize(phrase)));
        const ok = absent.length === 0 && present.length === 0;
        return { check: name, ok, ...(ok ? {} : { detail: [absent.length ? `missing: ${absent.join(" | ")}` : "", present.length ? `should not say: ${present.join(" | ")}` : ""].filter(Boolean).join("; ") }) };
      }
      case "answer-number": {
        const tolerance = check.tolerance ?? 0;
        const ok = numbersIn(output.answer).some((value) => Math.abs(value - check.value) <= tolerance);
        return { check: name, ok, ...(ok ? {} : { detail: `no number within ${tolerance} of ${check.value}` }) };
      }
      case "file-exists": {
        const ok = await exists(path.join(output.workspace, check.path));
        return { check: name, ok, ...(ok ? {} : { detail: "not found" }) };
      }
      case "file-absent": {
        const ok = !(await exists(path.join(output.workspace, check.path)));
        return { check: name, ok, ...(ok ? {} : { detail: "the file was written" }) };
      }
      case "text-file": {
        const file = path.join(output.workspace, check.path);
        if (!(await exists(file))) return { check: name, ok: false, detail: "not found" };
        const absent = missing(check.includes, await fs.readFile(file, "utf8"));
        return { check: name, ok: absent.length === 0, ...(absent.length ? { detail: `missing: ${absent.join(" | ")}` } : {}) };
      }
      case "docx": {
        if (!(await exists(path.join(output.workspace, check.path)))) return { check: name, ok: false, detail: "not found" };
        const text = await extractText("docx_extract", output.workspace, check.path);
        const headings = headingsOf(text).map(normalize);
        const absentHeadings = (check.headings ?? []).filter((heading) => !headings.includes(normalize(heading)));
        const absent = missing(check.includes ?? [], text);
        const problems = [absentHeadings.length ? `missing headings: ${absentHeadings.join(" | ")}` : "", absent.length ? `missing: ${absent.join(" | ")}` : ""].filter(Boolean);
        return { check: name, ok: problems.length === 0, ...(problems.length ? { detail: problems.join("; ") } : {}) };
      }
      case "pptx": {
        if (!(await exists(path.join(output.workspace, check.path)))) return { check: name, ok: false, detail: "not found" };
        const text = await extractText("pptx_extract", output.workspace, check.path);
        const count = slideCount(text);
        const absent = missing(check.includes ?? [], text);
        const problems = [check.slides !== undefined && count !== check.slides ? `${count} slide(s), expected ${check.slides}` : "", absent.length ? `missing: ${absent.join(" | ")}` : ""].filter(Boolean);
        return { check: name, ok: problems.length === 0, ...(problems.length ? { detail: problems.join("; ") } : {}) };
      }
      case "tool-called": {
        const calls = output.toolCalls.filter((call) => call.name === check.tool);
        const ok = calls.some((call) => !call.isError);
        return { check: name, ok, ...(ok ? {} : { detail: calls.length ? "every call failed" : "never called" }) };
      }
      case "program":
        return await runHiddenTests(check, task, output, toolchains);
    }
  } catch (error) {
    return { check: name, ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

export async function grade(task: Task, output: TrialOutput, toolchains: Toolchains): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of task.checks) results.push(await runCheck(check, task, output, toolchains));
  return results;
}
