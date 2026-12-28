/**
 * `pi-outpost bench`: the local-model benchmark.
 *
 *   bench list                        the tasks, with their criterion, level and needs
 *   bench check <config.json>         what the server does, then each smoke task once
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
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { starterConfig } from "../cli.ts";
import { type BenchConfig, loadConfig } from "./config.ts";
import { prepareTarget, type Prepared, type Target } from "./target.ts";
import { renderHtmlReport } from "./html.ts";
import { renderComparison, renderReport, summarize } from "./report.ts";
import { appendResult, publicConfig, readResults, type ResultRecord } from "./results.ts";
import { findSearchTools, type SearchTools } from "./searchTools.ts";
import { CRITERIA, defaultTasksDir, loadTasks, type Task } from "./tasks.ts";
import { type Command, detectToolchains, runProgram, type Toolchains } from "./toolchains.ts";
import { runTrial } from "./trial.ts";
import { isStandaloneExecutable, ownExecutable } from "../standalone.ts";

export interface BenchContext {
  version: string;
  /** Where relative paths given on the command line resolve. */
  launchDir: string;
  out(text: string): void;
  err(text: string): void;
  /** How to start a trial's pi-outpost. Default: this same pi-outpost (tests start it from source). */
  self?: Command;
  /** The toolchains on this machine. Default: detected (tests stand in for the machine). */
  detectToolchains?: (cwd: string) => Promise<Toolchains>;
}

export const BENCH_HELP = `pi-outpost bench — rank local models on office and code tasks

Usage
  pi-outpost bench list                     list the tasks
  pi-outpost bench check <config.json>      see what the server does, then run each smoke task once
  pi-outpost bench run <config.json>        run every task until each has --trials results
  pi-outpost bench report [--html]          print the ranking built from the results (--html: a page with charts)
  pi-outpost bench compare <id> <id>        compare two configurations task by task

Options
  --results <dir>      where results are kept (default: ./bench-results)
  --tasks <list>       only these task ids, tags or criteria, comma-separated (C5,smoke,c1-mail-total).
                       The "hard" tasks are a suite apart: run, report and compare leave them out
                       unless told --tasks hard. "all" is every task.
  --trials <n>         results wanted per task (run; default 5)
  --pi-config <file>   the pi-outpost configuration each trial starts from: use production's.
                       Its sandbox decides what the agent's shell may do, and its agentDir holds
                       the models.json a "production" configuration names. Default: the one
                       "pi-outpost init --global" writes.
  --tasks-dir <dir>    also run your own tasks from that folder, next to the shipped ones
                       (repeatable). Give report and compare the same folders.
  --html               with report: a self-contained HTML page with charts, instead of Markdown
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
  const sea = isStandaloneExecutable() || process.argv[1] === undefined || path.resolve(process.argv[1]) === path.resolve(ownExecutable());
  if (sea) return { command: ownExecutable(), prefix: [] };
  return { command: ownExecutable(), prefix: [...childExecArgv(process.execArgv, (specifier) => import.meta.resolve(specifier)), path.resolve(process.argv[1])] };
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

function missingToolchain(task: Task, toolchains: Toolchains): string | undefined {
  return task.requires.find((name) => toolchains[name] === undefined);
}

async function runTasks(
  tasks: Task[],
  config: BenchConfig,
  prepared: { target: Target; observed: Prepared["observed"] },
  options: { trials: number; topUp: boolean; resultsDir: string; baseConfig: Record<string, unknown>; searchTools: SearchTools; keep: boolean },
  context: BenchContext,
): Promise<{ passes: number; fails: number; skipped: number; refused?: string }> {
  const unusable = new Map<string, string>();
  const toolchains = await (context.detectToolchains?.(context.launchDir) ?? detectToolchains(context.launchDir, runProgram, (name, why) => void unusable.set(name, why)));
  const found = Object.entries(toolchains).map(([name, toolchain]) => `${name} (${toolchain!.version})`);
  context.err(`[bench] toolchains: ${found.join(", ") || "none"}\n`);
  for (const toolchain of Object.values(toolchains)) {
    if (toolchain?.pathFirst) context.err(`[bench] ${toolchain.version}: ${toolchain.pathFirst} goes first on the PATH, whose java is older\n`);
  }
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
      served: {
        model: prepared.target.model,
        ...(prepared.target.contextWindow === undefined ? {} : { contextWindow: prepared.target.contextWindow }),
        ...(prepared.target.maxTokens === undefined ? {} : { maxTokens: prepared.target.maxTokens }),
        observed: prepared.observed,
      },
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
      const reason = unusable.get(absent) ?? `${absent} is not installed`;
      context.err(`[bench] ${task.id}: skipped, ${reason} on this machine\n`);
      await appendResult(options.resultsDir, {
        ...base,
        at: new Date().toISOString(),
        trial: done + 1,
        status: "skipped",
        reason,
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
        configId: config.id,
        target: prepared.target,
        baseConfig: options.baseConfig,
        self: context.self ?? self(),
        toolchains,
        searchTools: options.searchTools,
        transcriptsDir: path.join(options.resultsDir, "transcripts"),
        keep: options.keep,
      });
      if (outcome.turn.refused !== undefined) {
        // Not recorded: a refusal is neither a pass nor a failure of the model, and the next run takes it up again.
        return { ...counts, refused: `${task.id} trial ${trial}: ${outcome.turn.refused.split("\n")[0]!.slice(0, 300)}` };
      }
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
        "tasks-dir": { type: "string", multiple: true },
        trials: { type: "string" },
        "pi-config": { type: "string" },
        out: { type: "string" },
        keep: { type: "boolean", default: false },
        html: { type: "boolean", default: false },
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
  // Your folders come next to the shipped tasks. A single executable without its bench-tasks
  // folder still runs your own tasks alone.
  const ownTasks = (values["tasks-dir"] ?? []).map(at);
  const tasksDir = [...(await defaultTasksDir().then((dir) => [dir], (error: unknown) => (ownTasks.length > 0 ? [] : Promise.reject(error)))), ...ownTasks];
  const expect = (count: number, usage: string) => {
    if (rest.length !== count) throw new UsageError(`usage: pi-outpost bench ${usage}`);
  };
  const write = async (text: string) => {
    if (values.out) {
      await fs.writeFile(at(values.out), text);
      context.err(`[bench] wrote ${at(values.out)}\n`);
    } else context.out(text);
  };

  // The results, ranked against the suite. A result for a task the suite does not hold would be
  // dropped without a word: say so, since it usually means a --tasks-dir was forgotten.
  const measured = async () => {
    const tasks = await loadTasks(tasksDir, values.tasks);
    if (tasks.length === 0) throw new UsageError(`no task matches "${values.tasks}"`);
    const records = await readResults(resultsDir, (message) => context.err(`[bench] ${message}\n`));
    const every = await loadTasks(tasksDir, "all");
    const known = new Set(every.map((task) => task.id));
    const hard = new Set(every.filter((task) => task.tags.includes("hard")).map((task) => task.id));
    if (values.tasks === undefined && records.some((record) => hard.has(record.task))) context.err("[bench] the hard tasks' results are apart: add --tasks hard\n");
    const unknown = [...new Set(records.filter((record) => !known.has(record.task)).map((record) => record.task))].sort();
    if (unknown.length > 0) {
      context.err(`[bench] left out, no such task here: ${unknown.join(", ")} — give the --tasks-dir they were measured with\n`);
    }
    return { tasks, records, summaries: summarize(records, new Map(tasks.map((task) => [task.id, task.fingerprint]))) };
  };

  switch (command) {
    case "list": {
      expect(0, "list");
      const tasks = await loadTasks(tasksDir, values.tasks ?? "all");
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
      const piConfigFile = values["pi-config"] ? at(values["pi-config"]) : undefined;
      const baseConfig = piConfigFile ? await readJson(piConfigFile) : starterConfig(true);
      // Production's models are declared in the agent directory production's configuration names.
      const agentDir = piConfigFile && typeof baseConfig.agentDir === "string" ? path.resolve(path.dirname(piConfigFile), baseConfig.agentDir) : undefined;
      // A usage mistake is said before the server is asked anything.
      const tasks = await loadTasks(tasksDir, command === "check" ? (values.tasks ?? "smoke") : values.tasks);
      if (tasks.length === 0) throw new UsageError(`no task matches "${values.tasks ?? "smoke"}"`);
      const prepared = await prepareTarget(config, { agentDir });
      for (const line of prepared.lines) context.err(`[bench] ${line}\n`);
      if (!prepared.ok || !prepared.target) return 1;
      const searchTools = await findSearchTools([config.production?.agentDir, agentDir, getAgentDir()].filter((dir) => dir !== undefined));
      for (const line of searchTools.missing) context.err(`[bench] ${line}\n`);
      const counts = await runTasks(tasks, config, { target: prepared.target, observed: prepared.observed }, { trials, topUp: command === "run", resultsDir, baseConfig, searchTools, keep: values.keep }, context);
      context.err(`[bench] ${counts.passes} passed, ${counts.fails} failed, ${counts.skipped} skipped — results in ${resultsDir}\n`);
      if (counts.refused !== undefined) {
        context.err(`[bench] stopped, the server no longer serves this model: ${counts.refused}\n[bench] that trial is not recorded. Check the key, the credit, the model's name and the server, then run the same command: it resumes there\n`);
        return 1;
      }
      if (command === "check") {
        context.err(
          counts.fails === 0
            ? "[bench] the configuration is ready for a full run\n"
            : `[bench] a smoke task failed: its transcript says why${prepared.observed.toolCalls === "structured" ? "" : " (this deployment returned no structured tool call when asked for one)"}. A full run measures the deployment as it is all the same.\n`,
        );
        return counts.fails === 0 ? 0 : 1;
      }
      return 0;
    }
    case "report": {
      expect(0, "report");
      const { tasks, summaries } = await measured();
      await write(values.html ? renderHtmlReport(summaries, tasks.length, new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC") : renderReport(summaries, tasks.length));
      return 0;
    }
    case "compare": {
      expect(2, "compare <config id> <config id>");
      const { records, summaries } = await measured();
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
