/**
 * One trial: one task, once, against one configuration.
 *
 * The agent is pi-outpost itself, started as `pi-outpost -p` — the same server, runtime,
 * sandbox, skills and tools as at the office, in a process of its own — with a fresh
 * workspace, a fresh agent directory that declares only the configuration under test, and a
 * pi-outpost configuration written for the trial. `--json` streams every message the server
 * sends its interface, which is where the tool calls and the answer are read from.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Target } from "./target.ts";
import { grade, type CheckResult, type ToolCall } from "./grading.ts";
import { installSearchTools, type SearchTools } from "./searchTools.ts";
import type { Task } from "./tasks.ts";
import { type Command, toolchainEnvironment, type Toolchains } from "./toolchains.ts";
import { removeTree } from "../removeTree.ts";

export interface TrialUsage {
  input: number;
  output: number;
  totalTokens: number;
}

export interface TurnResult {
  /** The text of the last assistant message. */
  answer: string;
  toolCalls: ToolCall[];
  /** Assistant messages in the turn. */
  assistantMessages: number;
  usage: TrialUsage;
  /** The provider's or the server's own failure, when the turn failed. */
  error?: string;
  /** The server's refusal the turn ended on: this trial says nothing of the model. */
  refused?: string;
}

interface Message {
  type: string;
  [key: string]: unknown;
}

/**
 * Whether `error` says the server would not serve this account or model, or is not there: no key, no credit, no
 * right, no such model, no answer. Every later trial would end the same way, and none would say anything of the
 * model. A busy or failing server (429, 5xx) is not that: it is how the deployment serves.
 */
export function isRefusal(error: string): boolean {
  // Pi writes "Mistral API error (402): …", "402: …" or "402 status code (no body)": the status comes first.
  const status = /^(?:[^(:\n]{0,60}\((\d{3})\)|(\d{3})\b)/.exec(error.trim());
  if (status) return ["401", "402", "403", "404"].includes(status[1] ?? status[2]!);
  return /^(?:connection error|fetch failed)|\b(?:ECONNREFUSED|ENOTFOUND|EHOSTUNREACH)\b/i.test(error.trim());
}

/**
 * Reads the `--json` stream of `pi-outpost -p`: one server message per line.
 *
 * Exported for its tests: it is the contract between the benchmark and print mode.
 */
export function readTurn(lines: Iterable<string>): TurnResult {
  const names = new Map<string, string>();
  const toolCalls: ToolCall[] = [];
  const usage: TrialUsage = { input: 0, output: 0, totalTokens: 0 };
  let answer = "";
  let assistantMessages = 0;
  let error: string | undefined;
  /** The error the turn ended on, rather than one it got over. */
  let last: string | undefined;
  for (const line of lines) {
    if (line.trim() === "") continue;
    let message: Message;
    try {
      message = JSON.parse(line) as Message;
    } catch {
      continue;
    }
    if (message.type === "tool_start") names.set(String(message.toolCallId), String(message.toolName));
    else if (message.type === "tool_end") {
      toolCalls.push({ name: names.get(String(message.toolCallId)) ?? "(unknown)", isError: message.isError === true });
    } else if (message.type === "assistant_end") {
      const item = message.item as { kind?: string; blocks?: { type: string; text?: string }[]; errorMessage?: string; usage?: Partial<TrialUsage> };
      if (item?.kind !== "assistant") continue;
      assistantMessages += 1;
      const text = (item.blocks ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("");
      // The answer is the last message that said something: a closing message with only a
      // tool call, or an error, does not erase it.
      if (text.trim() !== "") answer = text;
      if (item.errorMessage) error = item.errorMessage;
      last = item.errorMessage;
      usage.input += item.usage?.input ?? 0;
      usage.output += item.usage?.output ?? 0;
      usage.totalTokens += item.usage?.totalTokens ?? 0;
    } else if (message.type === "error" && typeof message.message === "string") {
      error ??= message.message;
    }
  }
  return { answer, toolCalls, assistantMessages, usage, ...(error === undefined ? {} : { error }), ...(last !== undefined && isRefusal(last) ? { refused: last } : {}) };
}

/** Splits a byte stream into lines on LF alone, as print mode's JSON is framed. */
export function lineSplitter(onLine: (line: string) => void): { write(chunk: Buffer): void; end(): void } {
  const decoder = new StringDecoder("utf8");
  let buffer = "";
  const flush = (text: string) => {
    buffer += text;
    let at: number;
    while ((at = buffer.indexOf("\n")) !== -1) {
      onLine(buffer.slice(0, at).replace(/\r$/, ""));
      buffer = buffer.slice(at + 1);
    }
  };
  return {
    write: (chunk) => flush(decoder.write(chunk)),
    end: () => {
      flush(decoder.end());
      if (buffer !== "") onLine(buffer);
      buffer = "";
    },
  };
}

/**
 * The pi-outpost configuration a trial runs with: the base the user gave (or the starter
 * configuration `pi-outpost init` writes), pointed at the trial's workspace.
 */
export function trialConfig(base: Record<string, unknown>, workspace: string): Record<string, unknown> {
  const { cwd: _cwd, workspaces: _workspaces, token: _token, agentDir: _agentDir, ...rest } = base;
  const sandbox = rest.sandbox;
  return {
    ...rest,
    cwd: workspace,
    ...(typeof sandbox === "object" && sandbox !== null ? { sandbox: { ...sandbox, root: workspace } } : {}),
  };
}

export interface TrialSetup {
  /** The configuration's id: transcripts are kept under it. */
  configId: string;
  /** The model, and the agent-directory files that declare it to pi. */
  target: Target;
  /** The pi-outpost configuration each trial starts from. */
  baseConfig: Record<string, unknown>;
  /** How to start this same pi-outpost: node and its entry point, or the executable. */
  self: Command;
  toolchains: Toolchains;
  /** fd and ripgrep, for the agent's find and grep. */
  searchTools: SearchTools;
  /** Where the raw stream of each trial is kept. */
  transcriptsDir: string;
  /** Keep the trial's temporary folder for inspection. */
  keep: boolean;
}

export interface TrialOutcome {
  status: "pass" | "fail";
  checks: CheckResult[];
  turn: TurnResult;
  durationMs: number;
  timedOut: boolean;
  transcript: string;
}

export async function runTrial(task: Task, trial: number, setup: TrialSetup): Promise<TrialOutcome> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-bench-"));
  const workspace = path.join(root, "workspace");
  const agentDir = path.join(root, "agent");
  const configFile = path.join(root, "pi-outpost.config.json");
  await fs.mkdir(workspace);
  await fs.mkdir(agentDir);
  const files = path.join(task.dir, "files");
  if (await fs.stat(files).then((stat) => stat.isDirectory(), () => false)) await fs.cp(files, workspace, { recursive: true });
  // models.json and auth.json may hold keys: readable by this account alone, removed with the trial.
  for (const [name, content] of Object.entries(setup.target.agentFiles)) await fs.writeFile(path.join(agentDir, name), content, { mode: 0o600 });
  await installSearchTools(setup.searchTools, agentDir);
  await fs.writeFile(configFile, JSON.stringify(trialConfig(setup.baseConfig, workspace), null, 2));

  const transcriptDir = path.join(setup.transcriptsDir, setup.configId, task.id);
  await fs.mkdir(transcriptDir, { recursive: true });
  const transcript = path.join(transcriptDir, `${trial}.jsonl`);
  const out = await fs.open(transcript, "w");
  const errFile = await fs.open(path.join(transcriptDir, `${trial}.stderr.log`), "w");

  const lines: string[] = [];
  const started = Date.now();
  let timedOut = false;
  let exitCode: number | null = null;
  let stderrTail = "";
  try {
    await new Promise<void>((resolve) => {
      const args = [
        ...setup.self.prefix,
        "-p",
        "-",
        "--json",
        "--config",
        configFile,
        "--agent-dir",
        agentDir,
        "--model",
        setup.target.model,
        "--grants",
        "refuse",
        "--offline",
      ];
      // INIT_CWD would make the child look for its project where `npm run` was typed.
      const { INIT_CWD: _initCwd, ...env } = process.env;
      const child = spawn(setup.self.command, args, {
        cwd: workspace,
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...toolchainEnvironment(env, setup.toolchains), PI_OFFLINE: "1" },
      });
      const split = lineSplitter((line) => lines.push(line));
      const writes: Promise<unknown>[] = [];
      child.stdout.on("data", (chunk: Buffer) => {
        split.write(chunk);
        writes.push(out.write(chunk));
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString("utf8")).slice(-4000);
        writes.push(errFile.write(chunk));
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, task.timeoutSeconds * 1000);
      const done = () => {
        clearTimeout(timer);
        split.end();
        void Promise.allSettled(writes).then(() => resolve());
      };
      child.on("error", (error) => {
        lines.push(JSON.stringify({ type: "error", message: `could not start pi-outpost: ${error.message}` }));
        done();
      });
      child.on("close", (code) => {
        exitCode = code;
        done();
      });
      // The prompt goes in on stdin ("-p -"): no command-line length or quoting limit, on Windows either.
      child.stdin.end(task.prompt);
    });
  } finally {
    await out.close();
    await errFile.close();
  }
  const durationMs = Date.now() - started;
  const turn = readTurn(lines);
  if (timedOut) turn.error = `no answer within ${task.timeoutSeconds} s`;
  else if (turn.assistantMessages === 0 && turn.error === undefined) {
    // pi-outpost stopped before the model said anything: its own last words say why.
    const last = stderrTail.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-3).join(" | ");
    turn.error = `pi-outpost exited (${exitCode ?? "killed"}) before any answer${last ? `: ${last}` : ""}`;
  }
  const checks = await grade(task, { workspace, answer: turn.answer, toolCalls: turn.toolCalls }, setup.toolchains);
  if (!setup.keep) await removeTree(root, { maxRetries: 3 });
  const status = !timedOut && checks.every((check) => check.ok) ? "pass" : "fail";
  return { status, checks, turn, durationMs, timedOut, transcript };
}
