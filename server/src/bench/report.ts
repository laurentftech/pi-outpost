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

export interface ConfigSummary {
  id: string;
  record: ResultRecord["config"];
  /** The newest record's account of the server: context length and tool calls, as observed. */
  served?: ResultRecord["served"];
  byCriterion: Partial<Record<Criterion, Rate>>;
  byLanguage: Record<string, Rate>;
  /** Pass rate of each task over its trials. */
  taskRates: Map<string, number>;
  /** Tasks with at least one trial, and those where every trial passed. */
  tasks: number;
  consistent: number;
  toolCalls: number;
  toolErrors: number;
  medianDurationMs: number;
  outdated: number;
}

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
    let toolCalls = 0;
    let toolErrors = 0;
    for (const record of live) {
      const pass = record.status === "pass" ? 1 : 0;
      const add = (rate: Rate | undefined): Rate => ({ passes: (rate?.passes ?? 0) + pass, trials: (rate?.trials ?? 0) + 1 });
      byCriterion[record.criterion] = add(byCriterion[record.criterion]);
      if (record.language) byLanguage[record.language] = add(byLanguage[record.language]);
      perTask.set(record.task, add(perTask.get(record.task)));
      toolCalls += record.tools.calls;
      toolErrors += record.tools.errors;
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
    `Pass rate per criterion, with its 95 % interval, over the ${suiteSize} current tasks. "Consistent": tasks passed on every trial.`,
    "",
    `| Configuration | Model | Quantization | Hardware | ${criteria.map((c) => `${c} ${CRITERIA[c]}`).join(" | ")} | Tasks | Consistent | Tool errors | Median time |`,
    `| --- | --- | --- | --- | ${criteria.map(() => "---").join(" | ")} | --- | --- | --- | --- |`,
  ];
  for (const s of summaries) {
    lines.push(
      `| ${s.id} | ${s.record.model} | ${s.record.quantization} | ${s.record.serving?.hardware ?? "—"} | ${criteria.map((c) => formatRate(s.byCriterion[c])).join(" | ")} | ${s.tasks}/${suiteSize} | ${s.tasks ? percent(s.consistent / s.tasks) : "—"} | ${s.toolCalls ? percent(s.toolErrors / s.toolCalls) : "—"} | ${seconds(s.medianDurationMs)} |`,
    );
  }
  const languages = [...new Set(summaries.flatMap((s) => Object.keys(s.byLanguage)))].sort();
  if (languages.length > 0) {
    lines.push("", "## C5 Code, by language", "", `| Configuration | ${languages.join(" | ")} |`, `| --- | ${languages.map(() => "---").join(" | ")} |`);
    for (const s of summaries) lines.push(`| ${s.id} | ${languages.map((language) => formatRate(s.byLanguage[language])).join(" | ")} |`);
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
  ].join("\n");
}
