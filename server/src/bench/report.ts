/**
 * The ranking, rebuilt from the results every time: never written by hand.
 *
 * Only results of the current tasks count — a result whose task fingerprint differs was
 * measured on another version of that task and is reported as outdated, not mixed in.
 * Skipped trials (a toolchain missing on the machine) count for nothing.
 */
import type { ResultRecord } from "./results.ts";
import { pairedComparison, wilson } from "./stats.ts";
import { CRITERIA, type Criterion } from "./tasks.ts";

export interface Rate {
  passes: number;
  trials: number;
}

/** How many replies of the model a task took, over the trials it passed. */
export interface Turns extends Rate {
  /** Undefined when no trial passed: a quick failure is no sign of efficiency. */
  median?: number;
}

export interface ConfigSummary {
  id: string;
  record: ResultRecord["config"];
  /** The newest record's account of the server: context length and tool calls, as observed. */
  served?: ResultRecord["served"];
  byCriterion: Partial<Record<Criterion, Rate>>;
  byLanguage: Record<string, Rate>;
  /** Pass rate of each task over its trials. */
  taskRates: Map<string, number>;
  /** The model's replies on each task it was given. */
  taskTurns: Map<string, Turns>;
  /** Its replies over every trial, passed or not. */
  turns: number;
  /** The tokens it wrote over every trial, its reasoning included. */
  outputTokens: number;
  /** Tasks with at least one trial, and those where every trial passed. */
  tasks: number;
  consistent: number;
  toolCalls: number;
  toolErrors: number;
  medianDurationMs: number;
  outdated: number;
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
}

/** `8`, `5.5 (4/5)` where a trial failed, `✗ (0/5)` where all did, `—` where none ran. */
export function formatTurns(turns: Turns | undefined): string {
  if (!turns || turns.trials === 0) return "—";
  const passed = turns.passes === turns.trials ? "" : ` (${turns.passes}/${turns.trials})`;
  return `${turns.median ?? "✗"}${passed}`;
}

/**
 * What a success costs: `spent` over every trial, the failed ones included, shared over those passed, to one
 * decimal. A plain sum would make a model that gives up early look sparing.
 */
function perPass(summary: ConfigSummary, spent: number): Turns {
  const { passes, trials } = Object.values(summary.byCriterion).reduce<Rate>((sum, rate) => ({ passes: sum.passes + rate!.passes, trials: sum.trials + rate!.trials }), { passes: 0, trials: 0 });
  return { passes, trials, ...(passes ? { median: Math.round((spent / passes) * 10) / 10 } : {}) };
}

export const turnsPerPass = (summary: ConfigSummary): Turns => perPass(summary, summary.turns);
/** In thousands. Few turns may hide much writing: one model thinks at length then acts, another goes by small steps. */
export const outputPerPass = (summary: ConfigSummary): Turns => perPass(summary, summary.outputTokens / 1000);

/** Every task one of these was given, in order. */
export const tasksOf = (summaries: ConfigSummary[]): string[] => [...new Set(summaries.flatMap((s) => [...s.taskTurns.keys()]))].sort();

/** What a table of turns shows, said above it. */
export const TURNS_NOTE =
  "How many replies each model needed: the median over the trials it passed, with how many it passed when not all. Unlike the time, it does not depend on the server or the machine. A turn or two apart says nothing over a few trials.";

/** Records of the current task versions, by configuration. */
export function summarize(records: ResultRecord[], current: Map<string, string>): ConfigSummary[] {
  const byConfig = new Map<string, ResultRecord[]>();
  for (const record of records) byConfig.set(record.config.id, [...(byConfig.get(record.config.id) ?? []), record]);
  const summaries: ConfigSummary[] = [];
  for (const [id, all] of byConfig) {
    const live = all.filter((record) => current.get(record.task) === record.fingerprint && record.status !== "skipped");
    const outdated = all.filter((record) => current.has(record.task) && current.get(record.task) !== record.fingerprint).length;
    const byCriterion: ConfigSummary["byCriterion"] = {};
    const byLanguage: Record<string, Rate> = {};
    const perTask = new Map<string, Rate>();
    const repliesWhenPassed = new Map<string, number[]>();
    let toolCalls = 0;
    let toolErrors = 0;
    let turns = 0;
    let outputTokens = 0;
    for (const record of live) {
      const pass = record.status === "pass" ? 1 : 0;
      const add = (rate: Rate | undefined): Rate => ({ passes: (rate?.passes ?? 0) + pass, trials: (rate?.trials ?? 0) + 1 });
      byCriterion[record.criterion] = add(byCriterion[record.criterion]);
      if (record.language) byLanguage[record.language] = add(byLanguage[record.language]);
      perTask.set(record.task, add(perTask.get(record.task)));
      if (pass) repliesWhenPassed.set(record.task, [...(repliesWhenPassed.get(record.task) ?? []), record.assistantMessages]);
      toolCalls += record.tools.calls;
      toolErrors += record.tools.errors;
      turns += record.assistantMessages;
      outputTokens += record.usage.output;
    }
    const durations = live.map((record) => record.durationMs).sort((a, b) => a - b);
    const taskRates = new Map([...perTask].map(([task, rate]) => [task, rate.passes / rate.trials]));
    summaries.push({
      id,
      // The newest record describes the configuration: a correction to its label shows at once.
      record: all[all.length - 1].config,
      served: [...all].reverse().find((record) => record.served)?.served,
      byCriterion,
      byLanguage,
      taskRates,
      taskTurns: new Map([...perTask].map(([task, rate]) => [task, { ...rate, median: median(repliesWhenPassed.get(task) ?? []) }])),
      turns,
      outputTokens,
      tasks: perTask.size,
      consistent: [...perTask.values()].filter((rate) => rate.passes === rate.trials).length,
      toolCalls,
      toolErrors,
      medianDurationMs: durations.length ? durations[Math.floor((durations.length - 1) / 2)] : 0,
      outdated,
    });
  }
  return summaries.sort((a, b) => a.id.localeCompare(b.id));
}

const percent = (value: number) => `${Math.round(value * 100)} %`;

export function formatRate(rate: Rate | undefined): string {
  if (!rate || rate.trials === 0) return "—";
  const { low, high } = wilson(rate.passes, rate.trials);
  return `${percent(rate.passes / rate.trials)} (${Math.round(low * 100)}–${Math.round(high * 100)})`;
}

const seconds = (ms: number) => (ms === 0 ? "—" : `${Math.round(ms / 1000)} s`);

/** The ranking as Markdown: one row per configuration, one column per criterion. */
export function renderReport(summaries: ConfigSummary[], suiteSize: number): string {
  const criteria = Object.keys(CRITERIA) as Criterion[];
  const lines = [
    "# Local model benchmark",
    "",
    `Pass rate per criterion, with its 95 % interval, over the ${suiteSize} current tasks. "Consistent": tasks passed on every trial. "Turns per pass": the model's replies over every trial, failed ones included, for each trial passed; the same for the tokens it wrote, reasoning included.`,
    "",
    `| Configuration | Model | Quantization | Hardware | ${criteria.map((c) => `${c} ${CRITERIA[c]}`).join(" | ")} | Tasks | Consistent | Tool errors | Turns per pass | Output tokens per pass | Median time |`,
    `| --- | --- | --- | --- | ${criteria.map(() => "---").join(" | ")} | --- | --- | --- | --- | --- | --- |`,
  ];
  for (const s of summaries) {
    const output = outputPerPass(s).median;
    lines.push(
      `| ${s.id} | ${s.record.model} | ${s.record.quantization} | ${s.record.serving?.hardware ?? "—"} | ${criteria.map((c) => formatRate(s.byCriterion[c])).join(" | ")} | ${s.tasks}/${suiteSize} | ${s.tasks ? percent(s.consistent / s.tasks) : "—"} | ${s.toolCalls ? percent(s.toolErrors / s.toolCalls) : "—"} | ${turnsPerPass(s).median ?? "—"} | ${output === undefined ? "—" : `${output}k`} | ${seconds(s.medianDurationMs)} |`,
    );
  }
  const languages = [...new Set(summaries.flatMap((s) => Object.keys(s.byLanguage)))].sort();
  if (languages.length > 0) {
    lines.push("", "## C5 Code, by language", "", `| Configuration | ${languages.join(" | ")} |`, `| --- | ${languages.map(() => "---").join(" | ")} |`);
    for (const s of summaries) lines.push(`| ${s.id} | ${languages.map((language) => formatRate(s.byLanguage[language])).join(" | ")} |`);
  }
  const tasks = tasksOf(summaries);
  if (tasks.length > 0) {
    lines.push("", "## Turns", "", TURNS_NOTE, "", `| Task | ${summaries.map((s) => s.id).join(" | ")} |`, `| --- | ${summaries.map(() => "---").join(" | ")} |`);
    for (const task of tasks) lines.push(`| ${task} | ${summaries.map((s) => formatTurns(s.taskTurns.get(task))).join(" | ")} |`);
  }
  lines.push(
    "",
    "## As served",
    "",
    "What each server showed of itself before its latest run: these are properties of the deployment, measured as they are.",
    "",
    "| Configuration | Model as run | Context (pi / server) | Tool calls |",
    "| --- | --- | --- | --- |",
  );
  for (const s of summaries) {
    const served = s.served;
    const context = served ? `${served.contextWindow ?? "—"} / ${served.observed.maxModelLen ?? "unknown"}` : "—";
    lines.push(`| ${s.id} | ${served?.model ?? "—"} | ${context} | ${served?.observed.toolCalls ?? "—"} |`);
  }
  const outdated = summaries.filter((s) => s.outdated > 0);
  if (outdated.length > 0) {
    lines.push("", `Left out, measured on an earlier version of a task: ${outdated.map((s) => `${s.id} (${s.outdated})`).join(", ")}.`);
  }
  return `${lines.join("\n")}\n`;
}

/** A against B, task by task on the tasks both ran, overall and per criterion. */
export function renderComparison(a: ConfigSummary, b: ConfigSummary, records: ResultRecord[]): string {
  const criterionOf = new Map(records.map((record) => [record.task, record.criterion]));
  const rows: string[] = [];
  const row = (label: string, keep: (task: string) => boolean) => {
    const pick = (rates: Map<string, number>) => new Map([...rates].filter(([task]) => keep(task)));
    const result = pairedComparison(pick(a.taskRates), pick(b.taskRates));
    if (result.tasks === 0) return;
    const verdict = result.p < 0.05 ? (result.wins > result.losses ? `${a.id} ahead` : `${b.id} ahead`) : "no significant difference";
    rows.push(`| ${label} | ${result.tasks} | ${result.wins} | ${result.losses} | ${result.ties} | ${result.p.toFixed(3)} | ${verdict} |`);
  };
  row("All", () => true);
  for (const criterion of Object.keys(CRITERIA) as Criterion[]) row(`${criterion} ${CRITERIA[criterion]}`, (task) => criterionOf.get(task) === criterion);
  return [
    `# ${a.id} against ${b.id}`,
    "",
    `Task by task, on the current tasks both ran. "${a.id} better": tasks it passed more often. p: exact two-sided sign test.`,
    "",
    `| Scope | Common tasks | ${a.id} better | ${b.id} better | Equal | p | Verdict |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "## Turns",
    "",
    TURNS_NOTE,
    "",
    `| Task | ${a.id} | ${b.id} |`,
    "| --- | --- | --- |",
    ...tasksOf([a, b])
      .filter((task) => a.taskTurns.has(task) && b.taskTurns.has(task))
      .map((task) => `| ${task} | ${formatTurns(a.taskTurns.get(task))} | ${formatTurns(b.taskTurns.get(task))} |`),
    "",
  ].join("\n");
}
