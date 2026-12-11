/**
 * `pi-outpost bench`: the local-model benchmark.
 *
 *   bench list                        the tasks, with their criterion, level and needs
 *   bench check <config.json>         the endpoint answers, then each smoke task once
 *   bench run <config.json>           every task, until each has --trials results
 *   bench report                      the ranking, from every results file
 *   bench compare <id> <id>           two configurations, task by task
 *
 * `run` tops up rather than repeats: a task that already has its trials for the current
 * version of the task is not run again. An interrupted campaign resumes where it stopped, and
 * raising --trials adds only the difference.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { starterConfig } from "../cli.ts";
import { type BenchConfig, loadConfig } from "./config.ts";
import { renderComparison, renderReport, summarize } from "./report.ts";
import { appendResult, publicConfig, readResults, type ResultRecord } from "./results.ts";
import { CRITERIA, defaultTasksDir, loadTasks, type Task } from "./tasks.ts";
import { type Command, detectToolchains, type Toolchains } from "./toolchains.ts";
import { runTrial } from "./trial.ts";

export interface BenchContext {
  version: string;
  /** Where relative paths given on the command line resolve. */
  launchDir: string;
  out(text: string): void;
  err(text: string): void;
}

export const BENCH_HELP = `pi-outpost bench — rank local models on office and code tasks

Usage
  pi-outpost bench list                     list the tasks
  pi-outpost bench check <config.json>      check the endpoint, then run each smoke task once
  pi-outpost bench run <config.json>        run every task until each has --trials results
  pi-outpost bench report                   print the ranking built from the results
  pi-outpost bench compare <id> <id>        compare two configurations task by task

Options
  --results <dir>      where results are kept (default: ./bench-results)
  --tasks <list>       only these task ids, tags or criteria, comma-separated (C5,smoke,c1-mail-total)
  --trials <n>         results wanted per task (run; default 5)
  --pi-config <file>   the pi-outpost configuration each trial starts from (default: the one
                       "pi-outpost init --global" writes). Its sandbox decides what the agent's
                       shell may do, so use the office's.
  --tasks-dir <dir>    read the tasks from there instead of the ones shipped with pi-outpost
  --out <file>         write the report or comparison there instead of printing it
  --keep               keep each trial's temporary folder

See docs/local-model-bench.md.`;

class UsageError extends Error {}

/**
 * Node's own flags for the child, with every `--import` made absolute. In a checkout this
 * process runs under `--import tsx`, a bare name node resolves from the working directory —
 * and a trial's working directory is its fresh workspace, where tsx cannot be found.
 */
export function childExecArgv(execArgv: readonly string[], resolve: (specifier: string) => string): string[] {
  const out: string[] = [];
  const absolute = (specifier: string) => (/^(\.{0,2}\/|[a-zA-Z]:[\\/]|file:|node:|data:)/.test(specifier) ? specifier : resolve(specifier));
  for (let i = 0; i < execArgv.length; i++) {
    const arg = execArgv[i];
    if ((arg === "--import" || arg === "--loader" || arg === "--experimental-loader") && i + 1 < execArgv.length) {
      out.push(arg, absolute(execArgv[++i]));
    } else if (/^--(import|loader|experimental-loader)=/.test(arg)) {
      const at = arg.indexOf("=");
      out.push(`${arg.slice(0, at)}=${absolute(arg.slice(at + 1))}`);
    } else out.push(arg);
  }
  return out;
}

function self(): Command {
  // A single executable is its own entry point; node is given its script and its flags
  // (tsx in a checkout), so the child runs exactly what this process runs.
  const sea = process.argv[1] === undefined || path.resolve(process.argv[1]) === path.resolve(process.execPath);
  if (sea) return { command: process.execPath, prefix: [] };
  return { command: process.execPath, prefix: [...childExecArgv(process.execArgv, (specifier) => import.meta.resolve(specifier)), path.resolve(process.argv[1])] };
}

async function readJson(file: string): Promise<Record<string, unknown>> {
  try {
    const value = JSON.parse(await fs.readFile(file, "utf8")) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("not a JSON object");
    return value as Record<string, unknown>;
  } catch (error) {
    throw new UsageError(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function resolveKey(key: string | undefined): string | undefined {
  if (key === undefined || key === "EMPTY") return undefined;
  return key.startsWith("$") ? process.env[key.slice(1)] : key;
}

/** The endpoint's own account of itself: which models it serves, and how much context. */
export async function probeEndpoint(config: BenchConfig, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; lines: string[] }> {
  const key = resolveKey(config.endpoint.apiKey);
  let response: Response;
  try {
    response = await fetchImpl(`${config.endpoint.baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    return { ok: false, lines: [`${config.endpoint.baseUrl} does not answer: ${error instanceof Error ? error.message : String(error)}`] };
  }
  if (!response.ok) return { ok: false, lines: [`${config.endpoint.baseUrl}/models answered ${response.status}${response.status === 401 ? " — check endpoint.apiKey" : ""}`] };
  const body = (await response.json().catch(() => ({}))) as { data?: { id?: string; max_model_len?: number }[] };
  const served = body.data ?? [];
  const model = served.find((entry) => entry.id === config.endpoint.modelId);
  if (!model) {
    return { ok: false, lines: [`the endpoint does not serve "${config.endpoint.modelId}"; it serves: ${served.map((entry) => entry.id).join(", ") || "nothing"}`] };
  }
  const lines = [`the endpoint serves ${config.endpoint.modelId}`];
  // vLLM reports its --max-model-len here; other servers may not.
  if (typeof model.max_model_len === "number") {
    lines.push(`server context length ${model.max_model_len} tokens, configuration plans with ${config.contextWindow}`);
    if (config.contextWindow > model.max_model_len) {
      return { ok: false, lines: [...lines, '"contextWindow" exceeds what the server accepts: lower it, or restart vLLM with a larger --max-model-len'] };
    }
  }
  return { ok: true, lines };
}

function missingToolchain(task: Task, toolchains: Toolchains): string | undefined {
  return task.requires.find((name) => toolchains[name] === undefined);
}

async function runTasks(
  tasks: Task[],
  config: BenchConfig,
  options: { trials: number; topUp: boolean; resultsDir: string; baseConfig: Record<string, unknown>; keep: boolean },
  context: BenchContext,
): Promise<{ passes: number; fails: number; skipped: number }> {
  const toolchains = await detectToolchains(context.launchDir);
  const found = Object.entries(toolchains).map(([name, toolchain]) => `${name} (${toolchain!.version})`);
  context.err(`[bench] toolchains: ${found.join(", ") || "none"}\n`);
  const existing = await readResults(options.resultsDir, (message) => context.err(`[bench] ${message}\n`));
  const counts = { passes: 0, fails: 0, skipped: 0 };
  for (const task of tasks) {
    const done = existing.filter((record) => record.config.id === config.id && record.task === task.id && record.fingerprint === task.fingerprint && record.status !== "skipped").length;
    const wanted = options.topUp ? Math.max(0, options.trials - done) : options.trials;
    if (wanted === 0) {
      context.err(`[bench] ${task.id}: ${done} result(s) already, nothing to run\n`);
      continue;
    }
    const base = {
      schema: 1 as const,
      config: publicConfig(config),
      piOutpost: context.version,
      platform: `${process.platform}-${process.arch}`,
      task: task.id,
      fingerprint: task.fingerprint,
      criterion: task.criterion,
      level: task.level,
      ...(task.language ? { language: task.language } : {}),
    };
    const absent = missingToolchain(task, toolchains);
    if (absent) {
      context.err(`[bench] ${task.id}: skipped, ${absent} is not installed on this machine\n`);
      await appendResult(options.resultsDir, {
        ...base,
        at: new Date().toISOString(),
        trial: done + 1,
        status: "skipped",
        reason: `${absent} is not installed`,
        checks: [],
        durationMs: 0,
        tools: { calls: 0, errors: 0, names: [] },
        assistantMessages: 0,
        usage: { input: 0, output: 0, totalTokens: 0 },
      });
      counts.skipped += 1;
      continue;
    }
    for (let i = 1; i <= wanted; i++) {
      const trial = done + i;
      context.err(`[bench] ${task.id} trial ${trial} …\n`);
      const outcome = await runTrial(task, trial, {
        config,
        baseConfig: options.baseConfig,
        self: self(),
        toolchains,
        transcriptsDir: path.join(options.resultsDir, "transcripts"),
        keep: options.keep,
      });
      const toolchain = task.requires.map((name) => toolchains[name]?.version).filter(Boolean).join("; ");
      const record: ResultRecord = {
        ...base,
        at: new Date().toISOString(),
        trial,
        status: outcome.status,
        ...(outcome.turn.error ? { reason: outcome.turn.error } : {}),
        checks: outcome.checks,
        durationMs: outcome.durationMs,
        tools: {
          calls: outcome.turn.toolCalls.length,
          errors: outcome.turn.toolCalls.filter((call) => call.isError).length,
          names: [...new Set(outcome.turn.toolCalls.map((call) => call.name))],
        },
        assistantMessages: outcome.turn.assistantMessages,
        usage: outcome.turn.usage,
        ...(toolchain ? { toolchain } : {}),
      };
      await appendResult(options.resultsDir, record);
      if (outcome.status === "pass") counts.passes += 1;
      else counts.fails += 1;
      const failed = outcome.checks.filter((check) => !check.ok).map((check) => `${check.check}${check.detail ? ` (${check.detail.split("\n")[0]})` : ""}`);
      context.err(
        `[bench] ${task.id} trial ${trial}: ${outcome.status} in ${Math.round(outcome.durationMs / 1000)} s` +
          `${outcome.turn.error ? ` — ${outcome.turn.error}` : ""}${failed.length ? ` — ${failed.join("; ")}` : ""}\n`,
      );
    }
  }
  return counts;
}

export async function runBenchCommand(argv: string[], context: BenchContext): Promise<number> {
  try {
    return await bench(argv, context);
  } catch (error) {
    context.err(`[bench] ${error instanceof Error ? error.message : String(error)}\n`);
    return error instanceof UsageError ? 2 : 1;
  }
}

async function bench(argv: string[], context: BenchContext): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        results: { type: "string" },
        tasks: { type: "string" },
        "tasks-dir": { type: "string" },
        trials: { type: "string" },
        "pi-config": { type: "string" },
        out: { type: "string" },
        keep: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    throw new UsageError(`${error instanceof Error ? error.message.split(". ")[0] : String(error)} — see "pi-outpost bench --help"`);
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    context.out(`${BENCH_HELP}\n`);
    return values.help ? 0 : 2;
  }
  const at = (file: string) => path.resolve(context.launchDir, file);
  const resultsDir = at(values.results ?? "bench-results");
  const tasksDir = values["tasks-dir"] ? at(values["tasks-dir"]) : await defaultTasksDir();
  const expect = (count: number, usage: string) => {
    if (rest.length !== count) throw new UsageError(`usage: pi-outpost bench ${usage}`);
  };
  const write = async (text: string) => {
    if (values.out) {
      await fs.writeFile(at(values.out), text);
      context.err(`[bench] wrote ${at(values.out)}\n`);
    } else context.out(text);
  };

  switch (command) {
    case "list": {
      expect(0, "list");
      const tasks = await loadTasks(tasksDir, values.tasks);
      context.out("| Task | Criterion | Level | Needs | Tags | Fingerprint |\n| --- | --- | --- | --- | --- | --- |\n");
      for (const task of tasks) {
        context.out(`| ${task.id} | ${task.criterion} ${CRITERIA[task.criterion]}${task.language ? ` (${task.language})` : ""} | N${task.level} | ${task.requires.join(", ") || "—"} | ${task.tags.join(", ") || "—"} | ${task.fingerprint} |\n`);
      }
      return 0;
    }
    case "check":
    case "run": {
      expect(1, `${command} <config.json>`);
      const config = await loadConfig(at(rest[0])).catch((error: Error) => {
        throw new UsageError(error.message);
      });
      const trials = Number(values.trials ?? (command === "check" ? 1 : 5));
      if (!Number.isInteger(trials) || trials < 1 || trials > 100) throw new UsageError('"--trials" must be a whole number from 1 to 100');
      if (command === "check" && values.trials !== undefined) throw new UsageError('"--trials" belongs to "pi-outpost bench run"');
      const baseConfig = values["pi-config"] ? await readJson(at(values["pi-config"])) : starterConfig(true);
      const probe = await probeEndpoint(config);
      for (const line of probe.lines) context.err(`[bench] ${line}\n`);
      if (!probe.ok) return 1;
      const tasks = await loadTasks(tasksDir, command === "check" ? (values.tasks ?? "smoke") : values.tasks);
      if (tasks.length === 0) throw new UsageError(`no task matches "${values.tasks ?? "smoke"}"`);
      const counts = await runTasks(tasks, config, { trials, topUp: command === "run", resultsDir, baseConfig, keep: values.keep }, context);
      context.err(`[bench] ${counts.passes} passed, ${counts.fails} failed, ${counts.skipped} skipped — results in ${resultsDir}\n`);
      if (command === "check") {
        context.err(
          counts.fails === 0
            ? "[bench] the configuration is ready for a full run\n"
            : "[bench] a smoke task failed: look at its transcript before a full run. A tool call that never happens often means vLLM was started without the tool-call parser this model needs.\n",
        );
        return counts.fails === 0 ? 0 : 1;
      }
      return 0;
    }
    case "report": {
      expect(0, "report");
      const tasks = await loadTasks(tasksDir);
      const records = await readResults(resultsDir, (message) => context.err(`[bench] ${message}\n`));
      const summaries = summarize(records, new Map(tasks.map((task) => [task.id, task.fingerprint])));
      await write(renderReport(summaries, tasks.length));
      return 0;
    }
    case "compare": {
      expect(2, "compare <config id> <config id>");
      const tasks = await loadTasks(tasksDir);
      const records = await readResults(resultsDir, (message) => context.err(`[bench] ${message}\n`));
      const summaries = summarize(records, new Map(tasks.map((task) => [task.id, task.fingerprint])));
      const [a, b] = rest.map((id) => summaries.find((summary) => summary.id === id) ?? (() => {
        throw new UsageError(`no results for "${id}" in ${resultsDir}`);
      })());
      await write(renderComparison(a, b, records));
      return 0;
    }
    default:
      throw new UsageError(`unknown bench command "${command}" — see "pi-outpost bench --help"`);
  }
}
