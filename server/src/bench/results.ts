/**
 * Results: one line per trial, appended, never rewritten.
 *
 * Each configuration has its own file, `<results>/<config id>.jsonl`, so results measured
 * months apart, on machines that never saw each other, are merged by copying files into one
 * folder. Each line carries everything that changes a score — the configuration as served, the
 * task's fingerprint, the pi-outpost version — so a report can tell what is comparable.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BenchConfig } from "./config.ts";
import type { CheckResult } from "./grading.ts";
import type { Criterion } from "./tasks.ts";
import type { TrialUsage } from "./trial.ts";

export const RESULT_SCHEMA = 1;

export interface ResultRecord {
  schema: typeof RESULT_SCHEMA;
  /** When the trial ended, ISO 8601. */
  at: string;
  config: Omit<BenchConfig, "endpoint"> & { endpoint: { modelId: string } };
  piOutpost: string;
  platform: string;
  task: string;
  fingerprint: string;
  criterion: Criterion;
  level: 1 | 2 | 3;
  language?: string;
  trial: number;
  status: "pass" | "fail" | "skipped";
  /** Why it was skipped, or why the turn failed. */
  reason?: string;
  checks: CheckResult[];
  durationMs: number;
  tools: { calls: number; errors: number; names: string[] };
  assistantMessages: number;
  usage: TrialUsage;
  /** The toolchain a code task ran with, as it reported its version. */
  toolchain?: string;
}

/**
 * What of a configuration is safe to keep in a file people share: the endpoint's address and
 * key stay out, since the key may be a literal one.
 */
export function publicConfig(config: BenchConfig): ResultRecord["config"] {
  const { endpoint, ...rest } = config;
  return { ...rest, endpoint: { modelId: endpoint.modelId } };
}

export function resultsFile(dir: string, configId: string): string {
  return path.join(dir, `${configId}.jsonl`);
}

export async function appendResult(dir: string, record: ResultRecord): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(resultsFile(dir, record.config.id), `${JSON.stringify(record)}\n`);
}

/** Every record in the folder. A line that does not parse is reported, not silently dropped. */
export async function readResults(dir: string, warn: (message: string) => void = () => {}): Promise<ResultRecord[]> {
  const entries = await fs.readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] as string[];
    throw error;
  });
  const records: ResultRecord[] = [];
  for (const name of entries.filter((entry) => entry.endsWith(".jsonl")).sort()) {
    const lines = (await fs.readFile(path.join(dir, name), "utf8")).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.trim() === "") return;
      try {
        const record = JSON.parse(line) as ResultRecord;
        if (record.schema !== RESULT_SCHEMA) {
          warn(`${name}:${index + 1}: results schema ${String(record.schema)}, this pi-outpost reads ${RESULT_SCHEMA}`);
          return;
        }
        records.push(record);
      } catch {
        warn(`${name}:${index + 1}: not a JSON line, ignored`);
      }
    });
  }
  return records;
}
