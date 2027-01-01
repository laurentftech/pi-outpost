/**
 * `pi-outpost bench`: the parts that decide a score — configuration, tasks and their
 * fingerprints, grading, the print-mode stream, statistics and the report. The trial itself
 * (a model answering) needs an endpoint; these tests stand in for it where it matters.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { childExecArgv, runBenchCommand } from "../src/bench/command.ts";
import { endpointModelsJson, parseConfig, type BenchConfig } from "../src/bench/config.ts";
import { prepareTarget, resolveSecret } from "../src/bench/target.ts";
import { grade, headingsOf, normalize, numbersIn, runCheck, slideCount, type TrialOutput } from "../src/bench/grading.ts";
import { renderHtmlReport } from "../src/bench/html.ts";
import { renderComparison, renderReport, summarize } from "../src/bench/report.ts";
import { publicConfig, readResults, appendResult, type ResultRecord } from "../src/bench/results.ts";
import { pairedComparison, signTest, wilson } from "../src/bench/stats.ts";
import { fingerprintDir, loadTask, loadTasks, parseCheck, parseTaskSpec, type Task } from "../src/bench/tasks.ts";
import { detectToolchains, programCommand, runProgram, type RunResult, toolchainEnvironment, type Toolchains } from "../src/bench/toolchains.ts";
import { findSearchTools } from "../src/bench/searchTools.ts";
import { isRefusal, lineSplitter, readTurn, runTrial, trialConfig } from "../src/bench/trial.ts";
import { starterConfig } from "../src/cli.ts";

const REPO = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const TASKS = path.join(REPO, "bench", "tasks");
const REFERENCES = path.join(REPO, "bench", "references");

const rawConfig = {
  id: "gemma-4-31b-awq",
  model: "Gemma 4 31B",
  quantization: "AWQ int4",
  serving: { engine: "vllm", engineVersion: "0.14.1", hardware: "A100 80GB" },
  endpoint: { baseUrl: "http://gpu-box:8000/v1/", modelId: "google/gemma-4-31b-it", apiKey: "$VLLM_KEY" },
  contextWindow: 65536,
  maxTokens: 8192,
};

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "bench-test-"));
}

function record(overrides: Partial<ResultRecord>): ResultRecord {
  return {
    schema: 1,
    at: "2026-12-01T10:00:00.000Z",
    config: publicConfig(parseConfig(rawConfig)),
    piOutpost: "0.75.1",
    platform: "linux-x64",
    task: "c1-a",
    fingerprint: "f1",
    criterion: "C1",
    level: 1,
    trial: 1,
    status: "pass",
    checks: [],
    durationMs: 1000,
    tools: { calls: 1, errors: 0, names: ["read"] },
    assistantMessages: 2,
    usage: { input: 10, output: 5, totalTokens: 15 },
    ...overrides,
  };
}

describe("bench configuration", () => {
  test("an endpoint configuration is declared to pi under the bench provider", () => {
    const config = parseConfig(rawConfig);
    assert.equal(config.endpoint?.baseUrl, "http://gpu-box:8000/v1");
    const models = endpointModelsJson(config, 65536, 8192) as { providers: { bench: Record<string, unknown> & { models: Record<string, unknown>[] } } };
    assert.equal(models.providers.bench.api, "openai-completions");
    assert.equal(models.providers.bench.apiKey, "$VLLM_KEY");
    assert.deepEqual(models.providers.bench.compat, { supportsDeveloperRole: false, supportsReasoningEffort: false });
    assert.equal(models.providers.bench.models[0].id, "google/gemma-4-31b-it");
    assert.equal(models.providers.bench.models[0].contextWindow, 65536);
  });

  test("a production configuration names a model declared to pi, and needs nothing about the server", () => {
    const config = parseConfig({ id: "gemma-prod", model: "Gemma 4 31B", quantization: "unknown", production: { model: "office-vllm/gemma-4-31b" } });
    assert.deepEqual(config.production, { model: "office-vllm/gemma-4-31b" });
    assert.equal(config.serving, undefined);
    assert.equal(config.contextWindow, undefined);
  });

  test("a configuration error names its field", () => {
    const production = { id: "p", model: "M", quantization: "q", production: { model: "office/m" } };
    assert.throws(() => parseConfig({ ...rawConfig, id: "Gemma 4" }), /"id"/);
    assert.throws(() => parseConfig({ ...rawConfig, maxTokens: 70000 }), /maxTokens/);
    assert.throws(() => parseConfig({ ...rawConfig, endpoint: { ...rawConfig.endpoint, baseUrl: "gpu-box:8000" } }), /baseUrl/);
    assert.throws(() => parseConfig({ ...rawConfig, serving: { engine: 5 } }), /serving\.engine/);
    assert.throws(() => parseConfig({ ...rawConfig, ...production }), /either "production"/);
    assert.throws(() => parseConfig({ ...production, production: { model: "no-provider" } }), /production\.model/);
    assert.throws(() => parseConfig({ ...production, contextWindow: 32768 }), /contextWindow/);
  });

  test("results keep neither the endpoint's address nor its key, nor a local agent directory", () => {
    const shared = JSON.stringify(publicConfig(parseConfig({ ...rawConfig, endpoint: { ...rawConfig.endpoint, apiKey: "sk-literal" } })));
    assert.doesNotMatch(shared, /gpu-box|sk-literal/);
    assert.match(shared, /google\/gemma-4-31b-it/);
    const production = JSON.stringify(publicConfig(parseConfig({ id: "p", model: "M", quantization: "q", production: { model: "office/m", agentDir: "C:/Users/me/.pi/agent" } })));
    assert.doesNotMatch(production, /Users/);
    assert.match(production, /office\/m/);
  });
});

describe("bench tasks", () => {
  test("every shipped task loads, and each criterion and language has tasks", async () => {
    const tasks = await loadTasks(TASKS);
    assert.ok(tasks.length >= 15);
    assert.deepEqual([...new Set(tasks.map((task) => task.criterion))].sort(), ["C1", "C2", "C3", "C4", "C5", "C6"]);
    assert.deepEqual([...new Set(tasks.filter((task) => task.criterion === "C5").map((task) => task.language))].sort(), ["cpp", "fortran", "java", "javascript", "python"]);
    assert.ok(tasks.filter((task) => task.tags.includes("smoke")).length >= 3);
    for (const task of tasks) assert.match(task.fingerprint, /^[0-9a-f]{16}$/);
  });

  test("filters select by id, tag or criterion", async () => {
    assert.deepEqual((await loadTasks(TASKS, "c1-mail-total")).map((task) => task.id), ["c1-mail-total"]);
    assert.ok((await loadTasks(TASKS, "smoke")).every((task) => task.tags.includes("smoke")));
    assert.ok((await loadTasks(TASKS, "C5")).every((task) => task.criterion === "C5"));
  });

  // openlore: scenario=HardTasksComeOnlyWhenNamed spec=local-model-bench
  test("HardTasksComeOnlyWhenNamed: by tag or id, never by default nor with a criterion", async () => {
    const every = await loadTasks(TASKS, "all");
    const hard = every.filter((task) => task.tags.includes("hard")).map((task) => task.id);
    assert.ok(hard.length >= 8 && hard.some((id) => id.startsWith("c5-")), hard.join(" "));
    const ids = async (filter?: string) => (await loadTasks(TASKS, filter)).map((task) => task.id);
    assert.deepEqual(await ids(), every.map((task) => task.id).filter((id) => !hard.includes(id)));
    for (const criterion of ["C2", "C3", "C4", "C5", "C6"]) {
      assert.deepEqual(await ids(criterion), every.filter((task) => task.criterion === criterion && !hard.includes(task.id)).map((task) => task.id));
    }
    assert.deepEqual(await ids("hard"), hard);
    assert.deepEqual(await ids(hard[0]), [hard[0]]);
    assert.deepEqual(await ids("c1-mail-total,hard"), ["c1-mail-total", ...hard]);
  });

  test("a task spec error names the task file and its field", () => {
    const base = { id: "c1-x", criterion: "C1", level: 1, prompt: "Lis.", checks: [{ kind: "answer", includes: ["a"] }] };
    assert.equal(parseTaskSpec(base, "task.json").timeoutSeconds, 600);
    assert.throws(() => parseTaskSpec({ ...base, id: "x1" }, "task.json"), /task\.json/);
    assert.throws(() => parseTaskSpec({ ...base, id: "c5-x", criterion: "C5" }, "task.json"), /language/);
    assert.throws(() => parseTaskSpec({ ...base, checks: [] }, "task.json"), /check/);
    assert.throws(() => parseCheck({ kind: "file-exists", path: "../escape" }, "check 1"), /check 1/);
    assert.throws(() => parseCheck({ kind: "program", steps: [{ run: "bash", args: [] }] }, "check 1"), /check 1/);
    assert.throws(() => parseCheck({ kind: "guess" }, "check 1"), /check 1/);
  });

  test("a fingerprint ignores line endings and follows any change to a file or its name", async () => {
    const dir = await tempDir();
    try {
      await fs.writeFile(path.join(dir, "a.md"), "un\ndeux\n");
      const lf = await fingerprintDir(dir);
      await fs.writeFile(path.join(dir, "a.md"), "un\r\ndeux\r\n");
      assert.equal(await fingerprintDir(dir), lf);
      await fs.writeFile(path.join(dir, "a.md"), "un\ntrois\n");
      assert.notEqual(await fingerprintDir(dir), lf);
      await fs.writeFile(path.join(dir, "a.md"), "un\ndeux\n");
      await fs.rename(path.join(dir, "a.md"), path.join(dir, "b.md"));
      assert.notEqual(await fingerprintDir(dir), lf);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("bench grading", () => {
  test("text is compared without case, width or spacing differences", () => {
    assert.equal(normalize("  Inès\u00a0BENALI\n"), "inès benali");
    assert.equal(normalize("l’échéance"), "l'échéance");
  });

  test("numbers are read in French and English writing", () => {
    assert.ok(numbersIn("Total TTC : 14 976,00 €").includes(14976));
    assert.ok(numbersIn("Total: 14,976.00 EUR").includes(14976));
    assert.ok(numbersIn("environ 65\u202f400 €").includes(65400));
    const ambiguous = numbersIn("1.234");
    assert.ok(ambiguous.includes(1234) && ambiguous.includes(1.234));
    assert.ok(numbersIn("recul de -5 semaines").includes(-5));
  });

  test("headings and slides are counted in the extractors' output", () => {
    assert.deepEqual(headingsOf("# Titre\ntexte\n## Décisions\n### Actions"), ["Titre", "Décisions", "Actions"]);
    assert.equal(slideCount("## Slide 1 — A\n…\n## Slide 2 — B\n…\n## Slide 3"), 3);
  });

  // No workspace by default: answer checks never read it, and a shared folder is no place to read files from.
  const output = (answer: string, workspace = path.join(TASKS, "c1-mail-total", "files"), toolCalls: TrialOutput["toolCalls"] = []): TrialOutput => ({ answer, workspace, toolCalls });

  test("answer checks: phrases, excluded phrases, numbers and tool calls", async () => {
    const task = (await loadTasks(TASKS, "c1-mail-total"))[0];
    const ok = await grade(task, output("Le total TTC est de 14 976,00 €."), {});
    assert.ok(ok.every((result) => result.ok));
    const wrong = await grade(task, output("Le total HT est de 12 480 €."), {});
    assert.ok(wrong.some((result) => !result.ok));
    const excluded = await runCheck({ kind: "answer", excludes: ["pénalité"] }, task, output("Pénalités : 5 %"), {});
    assert.equal(excluded.ok, false);
    const tool = { kind: "tool-called", tool: "pptx_extract" } as const;
    assert.equal((await runCheck(tool, task, output("", undefined, [{ name: "pptx_extract", isError: true }]), {})).ok, false);
    assert.equal((await runCheck(tool, task, output("", undefined, [{ name: "pptx_extract", isError: false }]), {})).ok, true);
  });

  test("Word and PowerPoint checks read documents as the agent's extractors do", async () => {
    const word = (await loadTasks(TASKS, "c1-word-deadline"))[0];
    const deck = (await loadTasks(TASKS, "c4-deck-question"))[0];
    const wordOk = await runCheck({ kind: "docx", path: "comite-pilotage.docx", includes: ["Inès Benali"] }, word, output("", path.join(word.dir, "files")), {});
    assert.ok(wordOk.ok, wordOk.detail);
    const wordMissing = await runCheck({ kind: "docx", path: "comite-pilotage.docx", headings: ["Annexe introuvable"] }, word, output("", path.join(word.dir, "files")), {});
    assert.equal(wordMissing.ok, false);
    const deckOk = await runCheck({ kind: "pptx", path: "revue-trimestrielle.pptx", slides: 4, includes: ["automatisation du picking"] }, deck, output("", path.join(deck.dir, "files")), {});
    assert.ok(deckOk.ok, deckOk.detail);
    const deckWrong = await runCheck({ kind: "pptx", path: "revue-trimestrielle.pptx", slides: 5 }, deck, output("", path.join(deck.dir, "files")), {});
    assert.equal(deckWrong.ok, false);
    const absent = await runCheck({ kind: "docx", path: "nope.docx" }, word, output("", path.join(word.dir, "files")), {});
    assert.equal(absent.detail, "not found");
  });

  test("the C5 hidden tests fail on the shipped code and pass on a reference solution", async (t) => {
    const toolchains: Toolchains = await detectToolchains(REPO);
    for (const task of await loadTasks(TASKS, "C5")) {
      if (task.requires.some((name) => !toolchains[name])) {
        t.diagnostic(`${task.id}: ${task.requires.join(", ")} not installed, not checked`);
        continue;
      }
      const workspace = await tempDir();
      try {
        await fs.cp(path.join(task.dir, "files"), workspace, { recursive: true });
        const before = await grade(task, output("", workspace), toolchains);
        assert.ok(before.some((result) => !result.ok), `${task.id}: the hidden tests pass on the unsolved task`);
        await fs.cp(path.join(REFERENCES, task.id), workspace, { recursive: true });
        const after = await grade(task, output("", workspace), toolchains);
        assert.ok(after.every((result) => result.ok), `${task.id}: ${after.map((result) => result.detail).join("\n")}`);
        // The hidden tests ran on a copy: none of them is left in the agent's workspace.
        const hidden = await fs.readdir(path.join(task.dir, "hidden"));
        for (const file of hidden) await assert.rejects(fs.stat(path.join(workspace, file)));
      } finally {
        await fs.rm(workspace, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  });

  // openlore: scenario=EveryHardTaskHasAReferenceAnswer spec=local-model-bench
  test("EveryHardTaskHasAReferenceAnswer: the checks refuse the files given, and accept the reference", async (t) => {
    const toolchains = await detectToolchains(REPO);
    for (const task of await loadTasks(TASKS, "hard")) {
      assert.equal(task.level, 3, task.id);
      if (task.requires.some((name) => !toolchains[name])) {
        t.diagnostic(`${task.id}: ${task.requires.join(", ")} not installed, not checked`);
        continue;
      }
      const workspace = await tempDir();
      try {
        await fs.cp(path.join(task.dir, "files"), workspace, { recursive: true });
        const before = await grade(task, output("", workspace), toolchains);
        assert.ok(before.some((result) => result.check === "hidden tests" && !result.ok), `${task.id}: the hidden tests pass on the unsolved task`);
        await fs.cp(path.join(REFERENCES, task.id), workspace, { recursive: true });
        // What a solution must also remove, or say.
        for (const check of task.checks) if (check.kind === "file-absent") await fs.rm(path.join(workspace, check.path), { force: true });
        const answer = await fs.readFile(path.join(workspace, "answer.txt"), "utf8").catch(() => "");
        const after = await grade(task, output(answer, workspace), toolchains);
        assert.ok(after.every((result) => result.ok), `${task.id}: ${after.map((result) => result.detail).join("\n")}`);
      } finally {
        await fs.rm(workspace, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  });
});

// openlore: scenario=TheMachinesClassPathIsLeftOut spec=local-model-bench
describe("a CLASSPATH set on the machine", () => {
  const own = process.env.CLASSPATH;
  before(() => void (process.env.CLASSPATH = path.join(os.tmpdir(), "old.jar")));
  after(() => void (own === undefined ? delete process.env.CLASSPATH : (process.env.CLASSPATH = own)));

  test("TheMachinesClassPathIsLeftOut: a check's program does not get it, and gets the rest", async () => {
    const { stdout } = await runProgram({ command: process.execPath, prefix: [] }, ["-p", "JSON.stringify([process.env.CLASSPATH ?? null, Boolean(process.env.PATH)])"], { cwd: REPO, timeoutMs: 30_000 });
    assert.deepEqual(JSON.parse(stdout), [null, true]);
  });

  test("TheMachinesClassPathIsLeftOut: the Java task's reference solution passes", async (t) => {
    const toolchains = await detectToolchains(REPO);
    if (!toolchains.java) return t.skip("no JDK on this machine");
    const task = await loadTask(path.join(TASKS, "c5-java-roman"));
    const workspace = await tempDir();
    try {
      await fs.cp(path.join(REFERENCES, task.id), workspace, { recursive: true });
      const [hidden] = await grade(task, { answer: "", workspace, toolCalls: [] }, toolchains);
      assert.ok(hidden.ok, hidden.detail);
    } finally {
      await fs.rm(workspace, { recursive: true, force: true, maxRetries: 3 });
    }
  });
});

describe("bench trial stream", () => {
  const stream = [
    { type: "tool_start", toolCallId: "t1", toolName: "read", args: { path: "devis.eml" } },
    { type: "tool_end", toolCallId: "t1", isError: false, text: "…" },
    { type: "tool_start", toolCallId: "t2", toolName: "pptx_extract", args: {} },
    { type: "tool_end", toolCallId: "t2", isError: true, text: "not found" },
    { type: "assistant_end", item: { kind: "assistant", blocks: [{ type: "text", text: "Le total est 14 976 €." }], usage: { input: 100, output: 20, totalTokens: 120 } } },
    { type: "assistant_end", item: { kind: "assistant", blocks: [{ type: "toolCall" }], usage: { input: 50, output: 5, totalTokens: 55 } } },
    { type: "agent_end" },
  ].map((message) => JSON.stringify(message));

  test("the answer, tool calls and usage are read from print mode's JSON", () => {
    const turn = readTurn(["not json", "", ...stream]);
    assert.equal(turn.answer, "Le total est 14 976 €.");
    assert.deepEqual(turn.toolCalls, [{ name: "read", isError: false }, { name: "pptx_extract", isError: true }]);
    assert.equal(turn.assistantMessages, 2);
    assert.deepEqual(turn.usage, { input: 150, output: 25, totalTokens: 175 });
    assert.equal(turn.error, undefined);
    assert.equal(readTurn([JSON.stringify({ type: "error", message: "model not found" })]).error, "model not found");
  });

  test("lines are split on LF only, across chunks and multi-byte characters", () => {
    const lines: string[] = [];
    const split = lineSplitter((line) => lines.push(line));
    const bytes = Buffer.from('{"text":"a\u2028b é"}\r\n{"x":1}\n{"tail":true}');
    for (let i = 0; i < bytes.length; i += 3) split.write(bytes.subarray(i, i + 3));
    split.end();
    assert.deepEqual(lines, ['{"text":"a\u2028b é"}', '{"x":1}', '{"tail":true}']);
  });

  test("a trial's pi-outpost configuration points at its own workspace", () => {
    const workspace = path.resolve("trial", "workspace");
    const config = trialConfig({ cwd: "C:/work", workspaces: ["C:/a"], token: "secret", agentDir: "x", sandbox: { mode: "auto", root: "C:/work" }, theme: "dark" }, workspace);
    assert.deepEqual(config, { cwd: workspace, sandbox: { mode: "auto", root: workspace }, theme: "dark" });
  });

  test("the child's node loaders are resolved absolutely, since it runs in another directory", () => {
    const resolve = (specifier: string) => `file:///repo/node_modules/${specifier}/index.mjs`;
    assert.deepEqual(childExecArgv(["--import", "tsx", "--no-warnings", "--import=./local.mjs", "--loader=ts-node"], resolve), [
      "--import",
      "file:///repo/node_modules/tsx/index.mjs",
      "--no-warnings",
      "--import=./local.mjs",
      "--loader=file:///repo/node_modules/ts-node/index.mjs",
    ]);
  });
});

describe("bench statistics and report", () => {
  test("Wilson interval and exact sign test", () => {
    const { low, high } = wilson(8, 10);
    assert.ok(Math.abs(low - 0.4902) < 0.001 && Math.abs(high - 0.9433) < 0.001);
    assert.deepEqual(wilson(0, 0), { low: 0, high: 1 });
    assert.ok(Math.abs(signTest(10, 0) - 0.001953125) < 1e-9);
    assert.equal(signTest(0, 0), 1);
    assert.equal(signTest(3, 3), 1);
  });

  test("a paired comparison counts only the tasks both configurations ran", () => {
    const comparison = pairedComparison(new Map([["a", 1], ["b", 0.2], ["c", 0.5], ["only-a", 1]]), new Map([["a", 0.4], ["b", 0.2], ["c", 0.6]]));
    assert.equal(comparison.tasks, 3);
    assert.equal(comparison.p, 1);
    assert.equal(comparison.wins, 1);
    assert.equal(comparison.losses, 1);
    assert.equal(comparison.ties, 1);
  });

  test("the report counts current task versions only, and no skipped trial", () => {
    const records = [
      record({ task: "c1-a", status: "pass" }),
      record({ task: "c1-a", trial: 2, status: "fail" }),
      record({ task: "c1-a", fingerprint: "old", status: "pass" }),
      record({ task: "c5-b", criterion: "C5", language: "fortran", status: "skipped", reason: "fortran not installed" }),
      record({ task: "c5-c", criterion: "C5", language: "python", status: "pass", durationMs: 3000, served: { model: "office/gemma", contextWindow: 131072, observed: { maxModelLen: 32768, toolCalls: "as-text" } } }),
    ];
    const [summary] = summarize(records, new Map([["c1-a", "f1"], ["c5-b", "f1"], ["c5-c", "f1"]]));
    assert.deepEqual(summary.byCriterion.C1, { passes: 1, trials: 2 });
    assert.deepEqual(summary.byCriterion.C5, { passes: 1, trials: 1 });
    assert.equal(summary.byLanguage.fortran, undefined);
    assert.equal(summary.outdated, 1);
    assert.equal(summary.tasks, 2);
    assert.equal(summary.consistent, 1);
    const report = renderReport([summary], 3);
    assert.match(report, /gemma-4-31b-awq/);
    assert.match(report, /50 %/);
    // What the deployment did is part of the result, shown beside it.
    assert.match(report, /\| gemma-4-31b-awq \| office\/gemma \| 131072 \/ 32768 \| as-text \|/);
  });

  test("a comparison report names both configurations and the sign test", () => {
    const other = { ...publicConfig(parseConfig({ ...rawConfig, id: "qwen-3-8-27b-fp8" })) };
    const records = ["t1", "t2", "t3"].flatMap((task) => [
      record({ task, status: "pass" }),
      record({ task, status: "fail", config: other }),
    ]);
    const current = new Map(["t1", "t2", "t3"].map((task) => [task, "f1"]));
    const [a, b] = summarize(records, current);
    const text = renderComparison(a, b, records);
    assert.match(text, /gemma-4-31b-awq/);
    assert.match(text, /qwen-3-8-27b-fp8/);
    assert.match(text, /0\.25/);
  });

  test("results are appended per configuration and read back, a damaged line reported", async () => {
    const dir = await tempDir();
    try {
      await appendResult(dir, record({}));
      await appendResult(dir, record({ trial: 2 }));
      await fs.appendFile(path.join(dir, "gemma-4-31b-awq.jsonl"), "{broken\n");
      const warnings: string[] = [];
      const read = await readResults(dir, (message) => warnings.push(message));
      assert.deepEqual(read.map((entry) => entry.trial), [1, 2]);
      assert.equal(warnings.length, 1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("bench endpoint and machine", () => {
  const config: BenchConfig = parseConfig(rawConfig);
  const unbounded = parseConfig({ ...rawConfig, contextWindow: undefined, maxTokens: undefined });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  /** A server: what /models lists, and how the model answers the tool-call probe. */
  const server = (models: Response | Error, chat: Response | Error = json({ choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "get_time", arguments: "{}" } }] } }] })) => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      const answer = url.endsWith("/models") ? models : chat;
      if (answer instanceof Error) throw answer;
      return answer.clone();
    }) as typeof fetch;
    return { fetchImpl, seen };
  };
  const gemma = (maxModelLen?: number) => json({ data: [{ id: "google/gemma-4-31b-it", ...(maxModelLen ? { max_model_len: maxModelLen } : {}) }] });

  test("keys and header values resolve as pi resolves them", () => {
    const env = { KEY: "s3cret", OTHER: "x" };
    assert.equal(resolveSecret("$KEY", env), "s3cret");
    assert.equal(resolveSecret("Bearer ${KEY}", env), "Bearer s3cret");
    assert.equal(resolveSecret("a$$b", env), "a$b");
    assert.equal(resolveSecret("literal", env), "literal");
    assert.equal(resolveSecret("!cat key.txt", env), undefined);
    assert.equal(resolveSecret("$!x", env), "!x");
  });

  test("the server's context length is observed, and used when the configuration gives none", async () => {
    const { fetchImpl, seen } = server(gemma(32768));
    const prepared = await prepareTarget(unbounded, { fetchImpl });
    assert.equal(prepared.ok, true, prepared.lines.join("\n"));
    assert.equal(prepared.observed.maxModelLen, 32768);
    assert.equal(prepared.observed.toolCalls, "structured");
    assert.equal(prepared.target?.contextWindow, 32768);
    assert.equal(prepared.target?.maxTokens, 8192);
    assert.equal(prepared.target?.model, "bench/google/gemma-4-31b-it");
    assert.deepEqual(seen.map((request) => request.url), ["http://gpu-box:8000/v1/models", "http://gpu-box:8000/v1/chat/completions"]);
  });

  test("a deployment that differs from the declaration is measured as it is, not refused", async () => {
    const small = await prepareTarget(config, { fetchImpl: server(gemma(32768)).fetchImpl });
    assert.equal(small.ok, true);
    assert.equal(small.target?.contextWindow, 65536);
    assert.match(small.lines.join("\n"), /fails here as it would in production/);
    assert.doesNotMatch(small.lines.join("\n"), /restart|lower it/);
    const asText = await prepareTarget(config, { fetchImpl: server(gemma(131072), json({ choices: [{ message: { content: '<tool_call>{"name": "get_time"}</tool_call>' } }] })).fetchImpl });
    assert.equal(asText.ok, true);
    assert.equal(asText.observed.toolCalls, "as-text");
    const none = await prepareTarget(config, { fetchImpl: server(gemma(131072), json({ choices: [{ message: { content: "Il est midi." } }] })).fetchImpl });
    assert.equal(none.ok, true);
    assert.equal(none.observed.toolCalls, "none");
    const gateway = await prepareTarget(config, { fetchImpl: server(json({}, 404)).fetchImpl });
    assert.equal(gateway.ok, true);
    assert.equal(gateway.observed.maxModelLen, undefined);
  });

  test("it stops only when nothing could run", async () => {
    const other = await prepareTarget(config, { fetchImpl: server(json({ data: [{ id: "qwen/qwen3.8-27b" }] })).fetchImpl });
    assert.equal(other.ok, false);
    assert.match(other.lines.join("\n"), /qwen\/qwen3\.8-27b/);
    assert.equal((await prepareTarget(config, { fetchImpl: server(json({}, 401)).fetchImpl })).ok, false);
    const down = await prepareTarget(config, { fetchImpl: server(new Error("ECONNREFUSED")).fetchImpl });
    assert.match(down.lines.join("\n"), /ECONNREFUSED/);
    const broken = await prepareTarget(config, { fetchImpl: server(gemma(), json({ error: "boom" }, 500)).fetchImpl });
    assert.equal(broken.ok, false);
    const unknown = await prepareTarget(unbounded, { fetchImpl: server(json({}, 404)).fetchImpl });
    assert.equal(unknown.ok, false);
    assert.match(unknown.lines.join("\n"), /contextWindow/);
  });

  test("a production model runs with production's own declaration, keys and stored credentials", async () => {
    const agentDir = await tempDir();
    try {
      const declaration = {
        providers: {
          "office-vllm": {
            baseUrl: "http://llm.office:8000/v1/",
            api: "openai-completions",
            apiKey: "$BENCH_TEST_OFFICE_KEY",
            headers: { "x-team": "${BENCH_TEST_TEAM}" },
            compat: { supportsDeveloperRole: false },
            models: [{ id: "google/gemma-4-31b-it", contextWindow: 131072, maxTokens: 16384, inputLimits: { images: { maxPerRequest: 4 } } }],
          },
        },
      };
      await fs.writeFile(path.join(agentDir, "models.json"), JSON.stringify(declaration));
      await fs.writeFile(path.join(agentDir, "auth.json"), "{}");
      process.env.BENCH_TEST_OFFICE_KEY = "office-key";
      process.env.BENCH_TEST_TEAM = "bench";
      const production = parseConfig({ id: "gemma-prod", model: "Gemma 4 31B", quantization: "unknown", production: { model: "office-vllm/google/gemma-4-31b-it" } });
      const { fetchImpl, seen } = server(gemma(65536));
      const prepared = await prepareTarget(production, { agentDir, fetchImpl });
      assert.equal(prepared.ok, true, prepared.lines.join("\n"));
      assert.equal(prepared.target?.model, "office-vllm/google/gemma-4-31b-it");
      assert.equal(prepared.target?.contextWindow, 131072);
      assert.deepEqual(Object.keys(prepared.target?.agentFiles ?? {}).sort(), ["auth.json", "models.json"]);
      assert.deepEqual(JSON.parse(prepared.target!.agentFiles["models.json"]), declaration);
      assert.equal(seen[0].url, "http://llm.office:8000/v1/models");
      assert.equal(seen[0].headers.authorization, "Bearer office-key");
      assert.equal(seen[0].headers["x-team"], "bench");
      assert.match(prepared.lines.join("\n"), /fails here as it would in production/);
      const missing = await prepareTarget(parseConfig({ ...production, production: { model: "office-vllm/qwen" } }), { agentDir, fetchImpl });
      assert.equal(missing.ok, false);
      assert.match(missing.lines.join("\n"), /google\/gemma-4-31b-it/);
      const noProvider = await prepareTarget(parseConfig({ ...production, production: { model: "lab/qwen" } }), { agentDir, fetchImpl });
      assert.match(noProvider.lines.join("\n"), /office-vllm/);
    } finally {
      delete process.env.BENCH_TEST_OFFICE_KEY;
      delete process.env.BENCH_TEST_TEAM;
      await fs.rm(agentDir, { recursive: true, force: true });
    }
  });

  test("toolchains are found in order, and Java needs both javac and java", async () => {
    const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });
    const no: RunResult = { code: 1, stdout: "", stderr: "", timedOut: false };
    const found = await detectToolchains(REPO, async (command) => {
      if (command.command === "python3") return no;
      if (command.command === "python") return ok("Python 3.12.1");
      if (command.command === "javac") return { ...ok(""), stderr: "Picked up JAVA_TOOL_OPTIONS: -Xmx1g\njavac 21.0.2" };
      if (command.command === "java") return no;
      if (command.command === "g++") return ok("g++ 13.3.0");
      return no;
    });
    assert.equal(found.python?.version, "Python 3.12.1");
    assert.equal(found.java, undefined);
    assert.equal(found.cpp?.version, "g++ 13.3.0");
    assert.equal(found.fortran, undefined);
  });

  // openlore: scenario=EveryHardTaskHasAReferenceAnswer spec=local-model-bench
  test("on Windows, g++ links libstdc++ statically, so a hidden test that counts allocations counts them all", () => {
    const found = { cpp: { command: { command: "g++", prefix: [] }, version: "g++ 15.2.0" } } as unknown as Toolchains;
    assert.deepEqual(programCommand("g++", found, "win32"), { command: "g++", prefix: ["-static-libstdc++", "-static-libgcc"] });
    assert.deepEqual(programCommand("g++", found, "linux"), { command: "g++", prefix: [] });
    assert.deepEqual(programCommand("g++", found, "darwin"), { command: "g++", prefix: [] });
    assert.equal(programCommand("g++", {} as Toolchains, "win32"), undefined);
  });

  describe("a java older than javac", () => {
    const ok = (stderr: string): RunResult => ({ code: 0, stdout: "", stderr, timedOut: false });
    const no: RunResult = { code: 1, stdout: "", stderr: "", timedOut: false };
    const home = path.join(os.tmpdir(), "scoop", "openjdk", "27");
    const own = path.join(home, "bin", "java");
    /** javac 27 by scoop, behind the java of `onPath`; `beside` is what the JDK's own java says. */
    const machine = (onPath: string, beside = ok('openjdk version "27" 2026-09-15')) => async (command: { command: string }, args: string[]) => {
      if (command.command === "javac") return args.length > 1 ? ok(`Property settings:\n    java.class.version = 71.0\n    java.home = ${home}\n    java.io.tmpdir = x\njavac 27`) : ok("javac 27");
      if (command.command === "java") return ok(onPath);
      return command.command === own ? beside : no;
    };

    // openlore: scenario=JavaRunsWhatJavacCompiles spec=local-model-bench
    test("JavaRunsWhatJavacCompiles: the JDK's own java is taken, first on the PATH of the agent and of the hidden tests", async () => {
      const found = await detectToolchains(REPO, machine('java version "1.8.0_431"'));
      assert.equal(found.java?.pathFirst, path.join(home, "bin"));
      assert.deepEqual(programCommand("java", found), { command: own, prefix: [] });
      assert.deepEqual(toolchainEnvironment({ Path: "old", OTHER: "1" }, found), { Path: `${path.join(home, "bin")}${path.delimiter}old`, OTHER: "1" });
    });

    test("JavaRunsWhatJavacCompiles: a java as recent, or newer, is left where it is", async () => {
      for (const version of ['openjdk version "27" 2026-09-15', 'openjdk version "28-ea" 2027-03-16', "a java that says nothing of its version"]) {
        const found = await detectToolchains(REPO, machine(version));
        assert.equal(found.java?.version, "javac 27");
        assert.equal(found.java?.pathFirst, undefined, version);
        assert.deepEqual(programCommand("java", found), { command: "java", prefix: [] });
        const env = { PATH: "old" };
        assert.equal(toolchainEnvironment(env, found), env);
      }
    });

    // openlore: scenario=AnUnusableJavaIsSkippedWithItsReason spec=local-model-bench
    test("AnUnusableJavaIsSkippedWithItsReason: with no java to run it, Java is absent, and both versions are named", async () => {
      const said: string[] = [];
      const found = await detectToolchains(REPO, machine('java version "1.8.0_431"', no), (name, why) => void said.push(`${name}: ${why}`));
      assert.equal(found.java, undefined);
      assert.deepEqual(said, ['java: javac 27 compiles what the java first on the PATH cannot run (java version "1.8.0_431")']);
    });
  });
});

describe("bench command", () => {
  const run = async (argv: string[]) => {
    let out = "";
    let err = "";
    const code = await runBenchCommand(argv, { version: "test", launchDir: REPO, out: (text) => void (out += text), err: (text) => void (err += text) });
    return { code, out, err };
  };

  test("list shows the shipped tasks", async () => {
    const { code, out } = await run(["list"]);
    assert.equal(code, 0);
    assert.match(out, /c1-mail-total/);
    assert.match(out, /c5-fortran-modernize/);
  });

  test("your own tasks run next to the shipped ones, and the report says which results it could not place", async () => {
    const dir = await tempDir();
    const own = path.join(dir, "own");
    const results = path.join(dir, "results");
    const write = async (root: string, id: string, criterion = "C3") => {
      await fs.mkdir(path.join(root, id), { recursive: true });
      await fs.writeFile(path.join(root, id, "task.json"), JSON.stringify({ id, criterion, level: 2, tags: ["office"], prompt: "Résume ventes.csv.", checks: [{ kind: "answer", includes: ["Nord"] }] }));
    };
    try {
      await write(own, "c3-own-sales");
      const shipped = (await loadTasks(TASKS)).length;
      const inventory = (await loadTasks(TASKS, "all")).length;
      const list = await run(["list", "--tasks-dir", own]);
      assert.equal(list.code, 0, list.err);
      assert.match(list.out, /c1-mail-total/);
      assert.match(list.out, /\| c3-own-sales \| C3 Structuring and synthesis \| N2 \|/);
      assert.equal((list.out.match(/^\| c\d-/gm) ?? []).length, inventory + 1);
      // A filter reaches your tasks by tag like any other.
      assert.deepEqual((await loadTasks([TASKS, own], "office")).map((task) => task.id), ["c3-own-sales"]);

      // A result for your task, read without the folder it came from, is named rather than silently dropped.
      const task = await loadTask(path.join(own, "c3-own-sales"));
      await appendResult(results, record({ task: task.id, fingerprint: task.fingerprint, criterion: "C3" }));
      const blind = await run(["report", "--results", results]);
      assert.equal(blind.code, 0);
      assert.match(blind.err, /left out, no such task here: c3-own-sales — give the --tasks-dir/);
      assert.match(blind.out, new RegExp(`over the ${shipped} current tasks`));
      const seen = await run(["report", "--results", results, "--tasks-dir", own]);
      assert.equal(seen.code, 0);
      assert.doesNotMatch(seen.err, /left out/);
      assert.match(seen.out, new RegExp(`over the ${shipped + 1} current tasks`));
      assert.match(seen.out, new RegExp(`\\| — \\| — \\| 100 % \\(21–100\\) \\| — \\| — \\| — \\| 1/${shipped + 1} \\|`));

      // An id that is already shipped would mix two tasks' results: refused, both folders named.
      await write(own, "c1-mail-total", "C1");
      const clash = await run(["list", "--tasks-dir", own]);
      assert.equal(clash.code, 1);
      assert.ok(clash.err.includes(path.join(TASKS, "c1-mail-total")) && clash.err.includes(path.join(own, "c1-mail-total")), clash.err);
      assert.match(clash.err, /give yours another id/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  // openlore: scenario=HardResultsAreRankedApart spec=local-model-bench
  test("HardResultsAreRankedApart: the usual ranking leaves them out and says so; --tasks hard ranks them alone", async () => {
    const results = await tempDir();
    try {
      const [usual, hard] = [await loadTask(path.join(TASKS, "c1-mail-total")), await loadTask(path.join(TASKS, "c6-energy-gaps"))];
      for (const id of ["one", "two"]) {
        const config = { ...record({}).config, id };
        await appendResult(results, record({ config, task: usual.id, fingerprint: usual.fingerprint, criterion: "C1", status: "pass" }));
        await appendResult(results, record({ config, task: hard.id, fingerprint: hard.fingerprint, criterion: "C6", status: "fail" }));
      }
      const suite = (await loadTasks(TASKS)).length;
      const plain = await run(["report", "--results", results]);
      assert.match(plain.out, new RegExp(`over the ${suite} current tasks`));
      assert.match(plain.out, new RegExp(`^\\| one \\|.* 1/${suite} \\|`, "m"));
      assert.doesNotMatch(plain.out, /0 % \(0/);
      assert.match(plain.err, /hard tasks' results are apart: add --tasks hard/);
      assert.doesNotMatch(plain.err, /no such task/);
      const apart = await run(["report", "--results", results, "--tasks", "hard"]);
      const count = (await loadTasks(TASKS, "hard")).length;
      assert.match(apart.out, new RegExp(`over the ${count} current tasks`));
      assert.match(apart.out, new RegExp(`^\\| one \\|.* — \\| 0 % \\(0–79\\) \\| 1/${count} \\|`, "m"));
      assert.doesNotMatch(apart.out, /100 %/);
      assert.equal(apart.err, "");
      // Comparing follows the same rule, and a filter that names nothing is a usage error.
      assert.match((await run(["compare", "one", "two", "--results", results])).out, /\| All \| 1 \|[^]*C1/);
      assert.doesNotMatch((await run(["compare", "one", "two", "--results", results, "--tasks", "hard"])).out, /C1/);
      assert.equal((await run(["report", "--results", results, "--tasks", "nothing-such"])).code, 2);
    } finally {
      await fs.rm(results, { recursive: true, force: true });
    }
  });

  test("usage errors exit 2 and say what is wrong", async () => {
    assert.equal((await run(["frobnicate"])).code, 2);
    assert.equal((await run(["check", "x.json", "--trials", "3"])).code, 2);
    assert.equal((await run(["run"])).code, 2);
  });

  test("a production configuration reads models.json from the agent directory --pi-config names", async () => {
    const dir = await tempDir();
    try {
      await fs.writeFile(path.join(dir, "pi.json"), JSON.stringify({ agentDir: "office-agent" }));
      await fs.writeFile(path.join(dir, "gemma.json"), JSON.stringify({ id: "gemma-prod", model: "Gemma", quantization: "q", production: { model: "office/gemma" } }));
      const { code, err } = await run(["check", path.join(dir, "gemma.json"), "--pi-config", path.join(dir, "pi.json"), "--results", path.join(dir, "results")]);
      assert.equal(code, 1);
      assert.ok(err.includes(path.join(dir, "office-agent", "models.json")), err);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("report and compare are rebuilt from a results folder", async () => {
    const dir = await tempDir();
    try {
      const task: Task = await loadTask(path.join(TASKS, "c1-mail-total"));
      const other = publicConfig(parseConfig({ ...rawConfig, id: "qwen-3-8-27b-fp8" }));
      await appendResult(dir, record({ task: task.id, fingerprint: task.fingerprint }));
      await appendResult(dir, record({ task: task.id, fingerprint: task.fingerprint, config: other, status: "fail" }));
      const report = await run(["report", "--results", dir]);
      assert.equal(report.code, 0, report.err);
      assert.match(report.out, /gemma-4-31b-awq/);
      assert.match(report.out, /qwen-3-8-27b-fp8/);
      const compare = await run(["compare", "gemma-4-31b-awq", "qwen-3-8-27b-fp8", "--results", dir]);
      assert.equal(compare.code, 0, compare.err);
      assert.match(compare.out, /qwen-3-8-27b-fp8/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

/**
 * A stand-in for vLLM: OpenAI chat completions, streamed. Asked anything, it reads devis.eml with
 * pi's `read` tool, then answers with the total it holds.
 */
async function fakeVllm(refuseAfter: { turns: number; status: number; body: string } | undefined = undefined): Promise<{ baseUrl: string; requests: { tools: string[]; stream: boolean; authorization?: string }[]; close(): Promise<void> }> {
  const requests: { tools: string[]; stream: boolean; authorization?: string }[] = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "fake/model", object: "model", max_model_len: 32768 }] }));
      return;
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    const request = JSON.parse(body) as { stream?: boolean; tools?: { function?: { name?: string } }[]; messages: { role: string }[] };
    requests.push({ tools: (request.tools ?? []).map((tool) => String(tool.function?.name)), stream: request.stream === true, authorization: req.headers.authorization });
    if (!request.stream) {
      // The benchmark's own probe: does this deployment return structured tool calls?
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "p", type: "function", function: { name: "get_time", arguments: '{"city":"Paris"}' } }] } }] }));
      return;
    }
    if (refuseAfter && requests.filter((entry) => entry.stream).length > refuseAfter.turns) {
      res.writeHead(refuseAfter.status, { "content-type": "application/json" });
      res.end(refuseAfter.body);
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish?: string, usage?: unknown) =>
      res.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 0, model: "fake/model", choices: [{ index: 0, delta, finish_reason: finish ?? null }], ...(usage ? { usage } : {}) })}\n\n`);
    if (request.messages.at(-1)?.role === "tool") {
      send({ role: "assistant", content: "Le total TTC du devis est de 14 976,00 €." });
      send({}, "stop", { prompt_tokens: 900, completion_tokens: 20, total_tokens: 920 });
    } else {
      send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "read", arguments: "" } }] });
      send({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify({ path: "devis.eml" }) } }] });
      send({}, "tool_calls", { prompt_tokens: 800, completion_tokens: 12, total_tokens: 812 });
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, requests, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

describe("bench trial against an endpoint", () => {
  test("JavaRunsWhatJavacCompiles: the agent is started with the JDK's folder first on its PATH", async () => {
    const dir = await tempDir();
    try {
      const said = path.join(dir, "path.txt");
      const script = path.join(dir, "agent.mjs");
      await fs.writeFile(script, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(said)}, process.env.PATH);`);
      const jdk = path.join(dir, "jdk", "bin");
      const toolchains: Toolchains = { java: { command: { command: "javac", prefix: [] }, version: "javac 27", pathFirst: jdk } };
      const target = { model: "x/y", modelId: "y", agentFiles: {} };
      await runTrial(await loadTask(path.join(TASKS, "c5-java-roman")), 1, { configId: "fake", target, baseConfig: starterConfig(true), self: { command: process.execPath, prefix: [script] }, toolchains, searchTools: { files: [], missing: [] }, transcriptsDir: path.join(dir, "transcripts"), keep: false });
      assert.deepEqual((await fs.readFile(said, "utf8")).split(path.delimiter), [jdk, ...process.env.PATH!.split(path.delimiter)]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  test("a trial is a real pi-outpost turn with production's declaration: the model's tool call runs in the task's workspace and the answer is graded", async () => {
    const endpoint = await fakeVllm();
    const results = await tempDir();
    const agentDir = await tempDir();
    try {
      // Production's agent directory: the model as a deployment declares it, key from the environment.
      await fs.writeFile(
        path.join(agentDir, "models.json"),
        JSON.stringify({ providers: { office: { baseUrl: endpoint.baseUrl, api: "openai-completions", apiKey: "$BENCH_TEST_KEY", compat: { supportsDeveloperRole: false, supportsReasoningEffort: false }, models: [{ id: "fake/model", contextWindow: 32768, maxTokens: 4096 }] } } }),
      );
      process.env.BENCH_TEST_KEY = "office-key";
      const config = parseConfig({ id: "fake", model: "Fake", quantization: "none", production: { model: "office/fake/model", agentDir } });
      const prepared = await prepareTarget(config);
      assert.equal(prepared.ok, true, prepared.lines.join("\n"));
      assert.equal(prepared.observed.toolCalls, "structured");
      assert.equal(prepared.observed.maxModelLen, 32768);
      const task = await loadTask(path.join(TASKS, "c1-mail-total"));
      // This pi-outpost, from source, as `pi-outpost bench` starts itself in a checkout.
      const self = { command: process.execPath, prefix: [...childExecArgv(["--import", "tsx"], (specifier) => import.meta.resolve(specifier)), path.join(REPO, "server", "src", "index.ts")] };
      const outcome = await runTrial(task, 1, { configId: config.id, target: prepared.target!, baseConfig: starterConfig(true), self, toolchains: {}, searchTools: { files: [], missing: [] }, transcriptsDir: path.join(results, "transcripts"), keep: false });
      assert.equal(outcome.turn.error, undefined, outcome.turn.error);
      assert.equal(outcome.status, "pass", JSON.stringify(outcome.checks));
      assert.deepEqual(outcome.turn.toolCalls, [{ name: "read", isError: false }]);
      assert.equal(outcome.turn.answer, "Le total TTC du devis est de 14 976,00 €.");
      assert.equal(outcome.turn.usage.totalTokens, 812 + 920);
      // The agent's requests carried production's key and pi-outpost's own tools; the transcript is kept.
      const turns = endpoint.requests.filter((request) => request.stream);
      assert.ok(turns.length >= 2);
      assert.ok(turns.every((request) => request.authorization === "Bearer office-key"));
      assert.ok(turns[0].tools.includes("read"));
      assert.ok(turns[0].tools.includes("tool_search"));
      assert.match(await fs.readFile(outcome.transcript, "utf8"), /"tool_start"/);
    } finally {
      delete process.env.BENCH_TEST_KEY;
      await endpoint.close();
      await fs.rm(results, { recursive: true, force: true, maxRetries: 3 });
      await fs.rm(agentDir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
});

// openlore: scenario=FindWorksInATrial spec=local-model-bench
describe("the agent's find and grep in a trial", () => {
  const exe = (name: string) => (process.platform === "win32" ? `${name}.exe` : name);

  test("FindWorksInATrial: a trial's agent directory holds the fd and rg this machine's pi has", async () => {
    const dir = await tempDir();
    try {
      const pi = path.join(dir, "pi");
      await fs.mkdir(path.join(pi, "bin"), { recursive: true });
      for (const name of ["fd", "rg"]) await fs.writeFile(path.join(pi, "bin", exe(name)), `the ${name} of this machine`);
      const searchTools = await findSearchTools([path.join(dir, "none"), pi], () => false);
      assert.deepEqual(searchTools.missing, []);
      // Stands in for pi-outpost: answers with what its agent directory's bin holds.
      const script = path.join(dir, "self.mjs");
      await fs.writeFile(
        script,
        `import fs from "node:fs"; import path from "node:path";
const bin = path.join(process.argv[process.argv.indexOf("--agent-dir") + 1], "bin");
const text = fs.readdirSync(bin).map((name) => name + "=" + fs.readFileSync(path.join(bin, name), "utf8")).join("; ");
console.log(JSON.stringify({ type: "assistant_end", item: { kind: "assistant", blocks: [{ type: "text", text }], usage: { input: 1, output: 1, totalTokens: 2 } } }));
console.log(JSON.stringify({ type: "agent_end" }));`,
      );
      const target = { model: "fake/m", modelId: "m", agentFiles: {} };
      const outcome = await runTrial(await loadTask(path.join(TASKS, "c1-mail-total")), 1, { configId: "fake", target, baseConfig: starterConfig(true), self: { command: process.execPath, prefix: [script] }, toolchains: {}, searchTools, transcriptsDir: path.join(dir, "transcripts"), keep: false });
      assert.equal(outcome.turn.answer, `${exe("fd")}=the fd of this machine; ${exe("rg")}=the rg of this machine`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  test("FindWorksInATrial: on the PATH nothing is copied; found nowhere, the run says which tool will fail", async () => {
    const dir = await tempDir();
    try {
      assert.deepEqual(await findSearchTools([dir], (program) => program === "fdfind" || program === "rg"), { files: [], missing: [] });
      const { files, missing } = await findSearchTools([dir], (program) => program === "rg");
      assert.deepEqual(files, []);
      assert.equal(missing.length, 1);
      assert.match(missing[0]!, /^fd is not installed: the agent's "find" tool will fail on every call/);
      assert.ok(missing[0]!.endsWith(path.join(dir, "bin")), missing[0]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("bench check and run", () => {
  // This pi-outpost from source, as `pi-outpost bench` starts itself in a checkout.
  const fromSource = { command: process.execPath, prefix: [...childExecArgv(["--import", "tsx"], (specifier) => import.meta.resolve(specifier)), path.join(REPO, "server", "src", "index.ts")] };
  const machine = async (): Promise<Toolchains> => ({ node: { command: { command: process.execPath, prefix: [] }, version: process.version } });

  async function office(baseUrl: string) {
    const dir = await tempDir();
    await fs.mkdir(path.join(dir, "agent"));
    await fs.writeFile(
      path.join(dir, "agent", "models.json"),
      JSON.stringify({ providers: { office: { baseUrl, api: "openai-completions", apiKey: "office-key", compat: { supportsDeveloperRole: false, supportsReasoningEffort: false }, models: [{ id: "fake/model", contextWindow: 32768, maxTokens: 4096 }] } } }),
    );
    await fs.writeFile(path.join(dir, "pi-outpost.json"), JSON.stringify({ ...starterConfig(true), agentDir: "agent" }));
    await fs.writeFile(path.join(dir, "fake.json"), JSON.stringify({ id: "fake-office", model: "Fake", quantization: "as deployed", production: { model: "office/fake/model" } }));
    return dir;
  }

  async function run(argv: string[]) {
    let out = "";
    let err = "";
    const code = await runBenchCommand(argv, { version: "test", launchDir: REPO, out: (text) => void (out += text), err: (text) => void (err += text), self: fromSource, detectToolchains: machine });
    return { code, out, err };
  }

  test("run tops up each task to --trials, records what the server showed, and skips what this machine cannot build", async () => {
    const endpoint = await fakeVllm();
    const dir = await office(endpoint.baseUrl);
    const results = path.join(dir, "results");
    try {
      const base = [path.join(dir, "fake.json"), "--pi-config", path.join(dir, "pi-outpost.json"), "--results", results];
      const first = await run(["run", ...base, "--tasks", "c1-mail-total,c5-fortran-modernize", "--trials", "2"]);
      assert.equal(first.code, 0, first.err);
      assert.match(first.err, /c5-fortran-modernize: skipped, fortran is not installed/);
      assert.match(first.err, /2 passed, 0 failed, 1 skipped/);
      const records = await readResults(results);
      const passes = records.filter((entry) => entry.task === "c1-mail-total");
      assert.deepEqual(passes.map((entry) => [entry.trial, entry.status]), [[1, "pass"], [2, "pass"]]);
      assert.deepEqual(passes[0].served, { model: "office/fake/model", contextWindow: 32768, maxTokens: 4096, observed: { maxModelLen: 32768, toolCalls: "structured" } });
      assert.deepEqual(passes[0].tools, { calls: 1, errors: 0, names: ["read"] });
      assert.equal(records.find((entry) => entry.task === "c5-fortran-modernize")?.status, "skipped");
      await fs.access(path.join(results, "transcripts", "fake-office", "c1-mail-total", "2.jsonl"));
      // Run again: nothing left to do for the task that has its trials.
      const again = await run(["run", ...base, "--tasks", "c1-mail-total", "--trials", "2"]);
      assert.equal(again.code, 0, again.err);
      assert.match(again.err, /c1-mail-total: 2 result\(s\) already, nothing to run/);
      assert.equal((await readResults(results)).length, records.length);
      // check runs one trial of each smoke task, and says when one failed: this fake model only ever reads devis.eml.
      const check = await run(["check", ...base, "--tasks", "c1-mail-total,c2-word-report"]);
      assert.equal(check.code, 1);
      assert.match(check.err, /c2-word-report trial 1: fail/);
      assert.match(check.err, /a smoke task failed: its transcript says why/);
    } finally {
      await endpoint.close();
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  // openlore: scenario=ARefusalIsNotAFailure spec=local-model-bench
  test("ARefusalIsNotAFailure: the run stops at once, records nothing for that trial, and resumes there", async () => {
    // Two replies make a trial. The credit runs out in the middle of the second one.
    const broke = await fakeVllm({ turns: 3, status: 402, body: JSON.stringify({ object: "error", message: "Monthly API limit reached." }) });
    const dir = await office(broke.baseUrl);
    const results = path.join(dir, "results");
    const base = [path.join(dir, "fake.json"), "--pi-config", path.join(dir, "pi-outpost.json"), "--results", results];
    try {
      const stopped = await run(["run", ...base, "--tasks", "c1-mail-total,c1-word-deadline", "--trials", "3"]);
      assert.equal(stopped.code, 1, stopped.err);
      assert.match(stopped.err, /stopped, the server no longer serves this model: c1-mail-total trial 2: .*402.*Monthly API limit reached/);
      assert.match(stopped.err, /1 passed, 0 failed, 0 skipped/);
      assert.doesNotMatch(stopped.err, /trial 3|c1-word-deadline/);
      assert.deepEqual((await readResults(results)).map((entry) => [entry.task, entry.trial, entry.status]), [["c1-mail-total", 1, "pass"]]);
    } finally {
      await broke.close();
    }
    // The credit is back: the same command takes up the trial that was refused.
    const back = await fakeVllm();
    try {
      const models = path.join(dir, "agent", "models.json");
      await fs.writeFile(models, (await fs.readFile(models, "utf8")).replace(broke.baseUrl, back.baseUrl));
      const resumed = await run(["run", ...base, "--tasks", "c1-mail-total", "--trials", "2"]);
      assert.equal(resumed.code, 0, resumed.err);
      assert.deepEqual((await readResults(results)).map((entry) => [entry.trial, entry.status]), [[1, "pass"], [2, "pass"]]);
    } finally {
      await back.close();
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  test("ARefusalIsNotAFailure: what is a refusal, and what stays the deployment's own failure", () => {
    for (const error of ['Mistral API error (402): {"message":"Monthly API limit reached."}', "401: Incorrect API key provided", "403 status code (no body)", "404: The model `x` does not exist", "Connection error.", "fetch failed", "connect ECONNREFUSED 127.0.0.1:8000"]) assert.ok(isRefusal(error), error);
    for (const error of ["Mistral API error (429): slow down", "500: out of memory near 402", "503 status code (no body)", "400: maximum context length is 32768 tokens", "terminated", "no answer within 900 s"]) assert.ok(!isRefusal(error), error);
    const said = (errorMessage?: string) => JSON.stringify({ type: "assistant_end", item: { kind: "assistant", blocks: [{ type: "text", text: "Oui." }], ...(errorMessage ? { errorMessage } : {}) } });
    // One the agent got over is not how the turn ended.
    assert.equal(readTurn([said("Connection error."), said()]).refused, undefined);
    assert.equal(readTurn([said(), said("402: no credit")]).refused, "402: no credit");
  });

  test("check stops before any task when nothing could run", async () => {
    const dir = await office("http://127.0.0.1:9/v1");
    try {
      const { code, err } = await run(["check", path.join(dir, "fake.json"), "--pi-config", path.join(dir, "pi-outpost.json"), "--results", path.join(dir, "results")]);
      assert.equal(code, 1);
      assert.match(err, /does not answer/);
      assert.doesNotMatch(err, /trial 1/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("help, and every usage error, say what is wrong", async () => {
    const dir = await tempDir();
    try {
      await fs.writeFile(path.join(dir, "bad.json"), "{ not json");
      await fs.writeFile(path.join(dir, "ok.json"), JSON.stringify(rawConfig));
      const help = await run(["--help"]);
      assert.equal(help.code, 0);
      assert.match(help.out, /pi-outpost bench check <config.json>/);
      assert.equal((await run([])).code, 2);
      const cases: [string[], RegExp][] = [
        [["run", path.join(dir, "bad.json")], /bad\.json/],
        [["run", path.join(dir, "ok.json"), "--trials", "0"], /--trials/],
        [["run", path.join(dir, "ok.json"), "--pi-config", path.join(dir, "bad.json")], /bad\.json/],
        [["run", path.join(dir, "ok.json"), "--tasks", "nothing-matches"], /no task matches/],
        [["list", "extra"], /usage: pi-outpost bench list/],
        [["compare", "a", "b", "--results", dir], /no results for "a"/],
        [["report", "--bogus"], /bench --help/],
      ];
      for (const [argv, message] of cases) {
        const { code, err } = await run(argv);
        assert.equal(code, 2, argv.join(" "));
        assert.match(err, message, argv.join(" "));
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("report --out writes the file it names", async () => {
    const dir = await tempDir();
    try {
      const task = await loadTask(path.join(TASKS, "c1-mail-total"));
      await appendResult(dir, record({ task: task.id, fingerprint: task.fingerprint }));
      const { code, err } = await run(["report", "--results", dir, "--out", path.join(dir, "ranking.md")]);
      assert.equal(code, 0);
      assert.match(err, /wrote/);
      assert.match(await fs.readFile(path.join(dir, "ranking.md"), "utf8"), /gemma-4-31b-awq/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("bench turns", () => {
  const as = (id: string, task: string, ...trials: [status: "pass" | "fail", replies: number][]) =>
    trials.map(([status, assistantMessages], index) => record({ config: { ...record({}).config, id }, task, trial: index + 1, status, assistantMessages }));
  const records = [
    ...as("steady", "c1-a", ["pass", 8], ["pass", 2], ["pass", 5]),
    ...as("steady", "c1-b", ["pass", 4], ["pass", 5], ["fail", 1]),
    ...as("quick", "c1-a", ["pass", 3]),
    ...as("quick", "c1-b", ["fail", 1], ["fail", 2]),
    ...as("quick", "c1-c", ["pass", 6]),
  ];
  const current = new Map([["c1-a", "f1"], ["c1-b", "f1"], ["c1-c", "f1"]]);
  const summaries = summarize(records, current);

  // openlore: scenario=TurnsAreCountedOnPassedTrials spec=local-model-bench
  test("TurnsAreCountedOnPassedTrials: the median of those passed, with how many; a task never passed has none", () => {
    const rows = renderReport(summaries, 3).split("\n").filter((line) => line.startsWith("| c1-"));
    assert.deepEqual(rows, ["| c1-a | 3 | 5 |", "| c1-b | ✗ (0/2) | 4.5 (2/3) |", "| c1-c | 6 | — |"]);
    const html = decoded(renderHtmlReport(summaries, 3, "now"));
    assert.match(html, /<th>Task<\/th><th>steady<\/th><th>quick<\/th>/, "in the page's order, best first");
    assert.match(html, /<td>c1-b<\/td><td>4\.5 \(2\/3\)<\/td><td>✗ \(0\/2\)<\/td>/);
  });

  test("TurnsAreCountedOnPassedTrials: a comparison shows them on the tasks both were given", () => {
    const [quick, steady] = summaries;
    const rows = renderComparison(quick!, steady!, records).split("\n").filter((line) => line.startsWith("| c1-"));
    assert.deepEqual(rows, ["| c1-a | 3 | 5 |", "| c1-b | ✗ (0/2) | 4.5 (2/3) |"]);
  });

  /** The marks of one task's panel, by configuration: how long its bar is, and what is written beside it. */
  const marksOf = (html: string, task: string) => {
    const svg = html.slice(html.indexOf(`aria-label="Turns, ${task}"`)).split("</svg>")[0]!;
    return Object.fromEntries(svg.split('<g class="row"').slice(1).map((row) => {
      const end = /class="bar" d="M150 [\d.]+H([\d.]+)a([\d.]+)/.exec(row);
      return [/data-config="([^"]+)"/.exec(row)![1], { bar: end ? Math.round(Number(end[1]) + Number(end[2]) - 150) : 0, said: row.slice(row.indexOf('class="value')).replace(/^[^>]*>/, "").replace(/<[^>]*>/g, "|") }];
    }));
  };

  // openlore: scenario=TurnsAreDrawnOnOneScale spec=local-model-bench
  test("TurnsAreDrawnOnOneScale: a bar as long as its turns in every panel, none for a task never passed", () => {
    const html = decoded(renderHtmlReport(summarize([...records, ...as("slow", "c1-c", ["pass", 30])], current), 3, "now"));
    const a = marksOf(html, "c1-a");
    const b = marksOf(html, "c1-b");
    const c = marksOf(html, "c1-c");
    // 164 units hold 0 to 30.
    assert.deepEqual([a.steady!.bar, a.quick!.bar, c.quick!.bar, c.slow!.bar], [27, 16, 33, 164]);
    assert.equal(b.quick!.bar, 0);
    assert.match(b.quick!.said, /^✗ never passed/);
    assert.match(b.steady!.said, /^4\.5\|2\/3/);
    assert.match(a.slow!.said, /^—/, "not run");
  });

  // openlore: scenario=AFailureCostsTurnsToo spec=local-model-bench
  test("AFailureCostsTurnsToo: overall, the turns of every trial are shared over those passed", () => {
    // steady: 8 + 2 + 5 + 4 + 5 + 1 = 25 replies for 5 passes; quick: 3 + 1 + 2 + 6 = 12 for 2, though its passes took 9.
    const overall = marksOf(decoded(renderHtmlReport(summaries, 3, "now")), "Turns per passed trial");
    assert.match(overall.steady!.said, /^5\|5\/6/);
    assert.match(overall.quick!.said, /^6\|2\/4/);
    assert.match(renderHtmlReport(summaries, 3, "now"), /data-tip="6 turns\|quick\|2 of 4 trials passed\|12 turns in all"/);
    const row = (id: string) => renderReport(summaries, 3).split("\n").find((line) => line.startsWith(`| ${id} |`))!.split(" | ");
    assert.deepEqual([row("steady").at(-3), row("quick").at(-3)], ["5", "6"]);
  });

  // openlore: scenario=WhatAModelWritesIsShownBesideItsTurns spec=local-model-bench
  test("WhatAModelWritesIsShownBesideItsTurns: few turns and much writing, against many turns and little", () => {
    const wrote = (id: string, replies: number, ...output: number[]) =>
      output.map((tokens, index) => record({ config: { ...record({}).config, id }, task: "c1-a", trial: index + 1, status: index === 0 ? "pass" : "fail", assistantMessages: replies, usage: { input: 1, output: tokens, totalTokens: tokens + 1 } }));
    const both = summarize([...wrote("thinker", 2, 20_000, 1_500), ...wrote("stepper", 9, 3_000, 250)], current);
    const html = decoded(renderHtmlReport(both, 3, "now"));
    const written = marksOf(html, "Thousand tokens written per passed trial");
    assert.match(written.thinker!.said, /^21\.5\|/);
    assert.match(written.stepper!.said, /^3\.3\|/);
    assert.match(html, /data-tip="21\.5k tokens\|thinker\|1 of 2 trials passed\|22k tokens in all"/);
    const cells = renderReport(both, 3).split("\n").filter((line) => /^\| (?:stepper|thinker) \|/.test(line)).slice(0, 2).map((line) => line.split(" | ").slice(-3, -1));
    assert.deepEqual(cells, [["18", "3.3k"], ["4", "21.5k"]]);
  });

  // openlore: scenario=AnUnfinishedRunIsSaid spec=local-model-bench
  test("AnUnfinishedRunIsSaid: configurations that did not run every task are named, and not when all did", () => {
    assert.match(decoded(renderHtmlReport(summaries, 3, "now")), /Not every task run:<\/strong> steady \(2 of 3\)\. /);
    assert.doesNotMatch(renderHtmlReport(summaries.filter((s) => s.id === "quick"), 3, "now"), /Not every task run/);
  });

  test("pairs the sign test tells apart come first, the others folded", () => {
    const tasks = Array.from({ length: 6 }, (_, index) => `t${index}`);
    const of = (id: string, status: "pass" | "fail") => tasks.flatMap((task) => as(id, task, [status, 2]));
    const html = renderHtmlReport(summarize([...of("good", "pass"), ...of("fine", "pass"), ...of("poor", "fail")], new Map(tasks.map((task) => [task, "f1"]))), 6, "now");
    const [open, folded] = html.slice(html.indexOf("<h2>Task by task")).split("<details>");
    assert.equal(open!.match(/ ahead<\/td>/g)?.length, 2);
    assert.match(folded!, /1 pair with no significant difference/);
  });

  test("a report with no result has no table of turns", () => {
    assert.doesNotMatch(renderReport([], 3), /## Turns/);
    assert.doesNotMatch(renderHtmlReport([], 3, "now"), /<h2>Turns/);
  });
});

/** A page as a browser reads it: the characters its codes stand for. */
const decoded = (html: string) => html.replace(/&#(\d+);/g, (_code, point: string) => String.fromCodePoint(Number(point)));

describe("bench HTML report", () => {
  test("the HTML report draws one panel per criterion and language, each with its table, and fetches nothing", () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const config = publicConfig(parseConfig({ ...rawConfig, model: hostile }));
    const other = publicConfig(parseConfig({ ...rawConfig, id: "qwen-3-8-27b-fp8" }));
    const served = { model: "office/gemma", contextWindow: 131072, observed: { maxModelLen: 32768, toolCalls: "as-text" as const } };
    const records = ["c1-a", "c5-b"].flatMap((task, index) => [
      record({ task, config, served, status: "pass", ...(index ? { criterion: "C5" as const, language: "fortran" } : {}) }),
      record({ task, config: other, status: "fail", ...(index ? { criterion: "C5" as const, language: "fortran" } : {}) }),
    ]);
    const summaries = summarize(records, new Map([["c1-a", "f1"], ["c5-b", "f1"]]));
    const html = decoded(renderHtmlReport(summaries, 2, "2026-12-11 08:00 UTC"));
    // Seven panels — all tasks, then C1 to C6 — and one per language, each with its table twin; then the
    // turns and the tokens overall, and the turns one per task, with one table for the tasks.
    assert.equal((html.match(/<figure class="panel">/g) ?? []).length, 1 + 6 + 1 + 2 + 2);
    assert.equal((html.match(/<details><summary>Table<\/summary>/g) ?? []).length, 8 + 1);
    assert.match(html, /<figcaption>fortran<\/figcaption>/);
    // Best overall first in every panel; a criterion without trials shows a dash, not a bar.
    assert.ok(html.indexOf('data-config="gemma-4-31b-awq"') < html.indexOf('data-config="qwen-3-8-27b-fp8"'));
    assert.match(html, /1 of 1 trials passed\|95 % interval 21–100 %/);
    // What the server showed, and the paired comparison, travel with the charts.
    assert.match(html, /<td>131072 \/ 32768<\/td><td>as-text<\/td>/);
    assert.match(html, /<td>gemma-4-31b-awq<\/td><td>qwen-3-8-27b-fp8<\/td><td>2<\/td><td>2<\/td><td>0<\/td>/);
    // Names are data: escaped, never markup. And nothing is loaded from anywhere.
    assert.ok(!html.includes(hostile));
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(html, /\b(?:src|href)=["']?(?:https?:)?\/\//);
    assert.doesNotMatch(html, /@import|url\(/);
    // A configuration with nothing run yet, and one served without a known context, still get a row.
    const empty = { ...summaries[1], id: "nothing-yet", tasks: 0, toolCalls: 0, byCriterion: {}, byLanguage: {} };
    const unknown = { ...summaries[0], id: "unknown-context", served: { model: "office/x", observed: { toolCalls: "none" as const } } };
    const sparse = decoded(renderHtmlReport([...summaries, empty, unknown] as typeof summaries, 2, "now"));
    assert.match(sparse, /<td>nothing-yet<\/td>(?:<td>[^<]*<\/td>){6}<td>0 \/ 2<\/td><td>—<\/td><td>—<\/td>/);
    assert.match(sparse, /<td>— \/ unknown<\/td><td>none<\/td>/);
  });

  // openlore: scenario=TheHtmlReportSurvivesARedirection spec=local-model-bench
  test("TheHtmlReportSurvivesARedirection: the page is ASCII alone, and says the same once read", () => {
    const summaries = summarize([{ ...record({}), config: { ...record({}).config, id: "modèle-é", model: "Modèle 🚀" } }], new Map([["c1-a", "f1"]]));
    const html = renderHtmlReport(summaries, 1, "now");
    assert.doesNotMatch(html, /\P{ASCII}/u);
    const read = decoded(html);
    for (const said of ["modèle-é", "Modèle 🚀", "95 % interval 21–100 %", "“structured”"]) assert.ok(read.includes(said), said);
    // Not decoded in the style nor in the script: no code may land there.
    for (const element of ["style", "script"]) {
      const raw = html.slice(html.indexOf(`<${element}>`), html.indexOf(`</${element}>`));
      assert.ok(raw.length > 100, element);
      assert.doesNotMatch(raw, /&#\d+;/);
    }
  });

  test("bench report --html writes the page", async () => {
    const dir = await tempDir();
    try {
      const task = await loadTask(path.join(TASKS, "c1-mail-total"));
      await appendResult(dir, record({ task: task.id, fingerprint: task.fingerprint }));
      let out = "";
      const code = await runBenchCommand(["report", "--html", "--results", dir], { version: "test", launchDir: REPO, out: (text) => void (out += text), err: () => {} });
      assert.equal(code, 0);
      assert.match(out, /^<!DOCTYPE html>/);
      assert.match(out, /<figcaption>C1 Reading documents<\/figcaption>/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
