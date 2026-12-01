/**
 * `run_outside_sandbox` (`run-outside-the-sandbox`): which commands a rule on a prefix may cover,
 * the rule kept and revoked, the request the broker puts to the user, and the tool between them —
 * driven through the real broker, a client answering as the interface does, and the real store.
 * The last block runs it for real: a confined shell under landstrip refused a write the same
 * command makes once approved to run outside the sandbox.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { SandboxGrantDecision, SandboxGrantRequest, ServerMessage } from "@pi-outpost/shared";
import type { SandboxConfig } from "../src/config.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { SandboxGrantBroker } from "../src/sandboxGrantBroker.ts";
import { prefixCovers, rulePrefix, simpleCommandWords } from "../src/sandboxOutsideCommand.ts";
import { createRunOutsideSandboxToolDefinition, RUN_OUTSIDE_SANDBOX_TOOL } from "../src/sandboxOutsideTool.ts";
import { commandDecision, SandboxRulesStore } from "../src/sandboxRules.ts";

type Execute = (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Array<{ type: string; text?: string }> }>;

/** A context whose session's latest user message is `request`. */
const inRequest = (request: string) => ({
  sessionManager: { getBranch: () => [{ id: request, type: "message", message: { role: "user" } }] },
});

describe("what a rule on a prefix may cover", () => {
  test("only a simple command: its words, with no shell syntax of bash's or PowerShell's", () => {
    assert.deepEqual(simpleCommandWords("  git push origin main "), ["git", "push", "origin", "main"]);
    for (const chained of ["git push; rm -rf build", "git push && x", "git push | tee log", "git push > out", "git push $(curl x)", "git push `id`", "git push @(1)", "git push\nrm x", 'git commit -m "x"', "git push origin {a}"]) {
      assert.equal(simpleCommandWords(chained), undefined, chained);
    }
  });

  // openlore: scenario=ABroadPrefixIsNotOffered spec=sandbox-approved-grants
  test("ABroadPrefixIsNotOffered: a prefix of two words or more, no interpreter first, and the command's own first words", () => {
    assert.equal(rulePrefix("git push origin main", "git  push"), "git push");
    assert.equal(rulePrefix("git push origin main", "git"), undefined, "one word");
    assert.equal(rulePrefix("python build.py --all", "python build.py"), undefined, "an interpreter");
    assert.equal(rulePrefix("pwsh -File x.ps1", "pwsh -File"), undefined);
    assert.equal(rulePrefix("git push origin main", "git pull"), undefined, "not the command's own words");
    assert.equal(rulePrefix("git push; rm -rf build", "git push"), undefined, "a command no rule may cover offers none");
    assert.equal(rulePrefix("git push origin main", undefined), undefined);
  });

  test("a rule's prefix covers the commands that start with its words, the program's name without case", () => {
    assert.ok(prefixCovers("git push", "git push origin main"));
    assert.ok(prefixCovers("git push", "Git push"));
    assert.ok(!prefixCovers("git push", "git pushx"));
    assert.ok(!prefixCovers("git push", "git"));
    assert.ok(!prefixCovers("git push", "git push; rm -rf build"));
  });

  test("refusal wins, and a command with shell syntax is no rule's", () => {
    const rules = [
      { id: "1", createdAt: "", kind: "command" as const, target: "git push", decision: "allow" as const },
      { id: "2", createdAt: "", kind: "command" as const, target: "git push --force", decision: "refuse" as const },
    ];
    assert.equal(commandDecision(rules, "git push origin main"), "allow");
    assert.equal(commandDecision(rules, "git push --force origin main"), "refuse");
    assert.equal(commandDecision(rules, "git push origin main; rm x"), undefined);
    assert.equal(commandDecision(rules, "npm publish"), undefined);
  });
});

describe("run_outside_sandbox through the broker and the store", () => {
  let base: string;
  before(async () => {
    base = await realpath(await mkdtemp(path.join(tmpdir(), "outside-tool-")));
  });
  after(() => rm(base, { recursive: true, force: true }));

  /** The tool, a broker a client answers with `answers` in turn (none: nobody connected), and the commands it ran. */
  function setup(name: string, answers: SandboxGrantDecision[] | null) {
    const store = new SandboxRulesStore({ agentDir: path.join(base, "agent"), root: path.join(base, name) });
    const requests: SandboxGrantRequest[] = [];
    const logs: string[] = [];
    let broker!: SandboxGrantBroker;
    broker = new SandboxGrantBroker({
      announce: (message: ServerMessage) => {
        if (message.type !== "sandbox_grant_request") return;
        requests.push(message.request);
        const decision = answers?.shift();
        if (decision) queueMicrotask(() => broker.answer(message.request.id, decision));
      },
      hasClients: () => answers !== null,
      graceMs: 20,
      log: (line) => logs.push(line),
      makeRule: async () => {},
      makeCommandRule: async (prefix, decision) => void (await store.setRule({ kind: "command", target: prefix, decision })),
    });
    const ran: string[] = [];
    const tool = createRunOutsideSandboxToolDefinition({
      broker,
      shellTool: "bash",
      rules: () => store.rules(),
      run: async (params) => (ran.push(params.command), { content: [{ type: "text", text: "ran" }], details: undefined }),
    });
    return { store, requests, logs, ran, execute: tool.execute as unknown as Execute };
  }

  // openlore: scenario=ACommandRunsOutsideOnceApproved spec=sandbox-approved-grants
  test("ACommandRunsOutsideOnceApproved (the question): once approved it runs; asked again, it is asked again", async () => {
    const s = setup("once", ["once", "once"]);
    const params = { command: "git push origin main", reason: "the credential manager is outside the sandbox", prefix: "git push" };
    const result = await s.execute("c1", params, undefined, undefined, inRequest("u1"));
    assert.deepEqual(s.ran, ["git push origin main"]);
    assert.equal(result.content[0].text, "Ran outside the sandbox with the user's approval, for this command only.");
    assert.equal(s.requests[0].kind, "outside");
    assert.equal(s.requests[0].prefix, "git push");
    assert.equal(s.requests[0].offersRules, true);
    assert.deepEqual(s.requests[0].grant, { hosts: [], directories: [] });
    await s.execute("c2", params, undefined, undefined, inRequest("u1"));
    assert.equal(s.requests.length, 2, "a once approval lasts one command");
    assert.ok(s.logs.every((line) => line.includes("outside the sandbox")), s.logs.join("\n"));
  });

  // openlore: scenario=NothingRunsWithoutTheUser spec=sandbox-approved-grants
  test("NothingRunsWithoutTheUser: refused, nothing runs and it is not asked again in the request; nobody there, nothing runs", async () => {
    const s = setup("refused", ["refuse"]);
    const params = { command: "git push origin main", reason: "r" };
    await assert.rejects(s.execute("c1", params, undefined, undefined, inRequest("u1")), /The user refused to run it outside the sandbox\. The command did not run\. Do not ask again in this request/);
    await assert.rejects(s.execute("c2", params, undefined, undefined, inRequest("u1")), /Not asked again: the user already refused this command in this request/);
    assert.equal(s.requests.length, 1);
    assert.deepEqual(s.ran, []);
    const nobody = setup("nobody", null);
    await assert.rejects(nobody.execute("c1", params, undefined, undefined, inRequest("u1")), /No one was connected to approve it\. The command did not run\./);
    assert.deepEqual(nobody.ran, []);
    assert.equal(nobody.requests.length, 0);
  });

  // openlore: scenario=ARuleRunsTheNextPushWithoutAsking spec=sandbox-approved-grants
  test("ARuleRunsTheNextPushWithoutAsking: an always answer runs it, makes the rule, and the next push is not asked about until it is revoked", async () => {
    const s = setup("rule", ["always-allow", "once"]);
    const first = await s.execute("c1", { command: "git push origin main", reason: "r", prefix: "git push" }, undefined, undefined, inRequest("u1"));
    assert.match(first.content[0].text!, /from now on for commands starting with "git push"/);
    const rules = await s.store.rules();
    assert.deepEqual(rules.map((rule) => [rule.kind, rule.target, rule.decision]), [["command", "git push", "allow"]]);
    const second = await s.execute("c2", { command: "git push origin feature", reason: "r" }, undefined, undefined, inRequest("u2"));
    assert.equal(second.content[0].text, "Ran outside the sandbox under a rule of the user's.");
    assert.equal(s.requests.length, 1, "the rule answered");
    assert.deepEqual(s.ran, ["git push origin main", "git push origin feature"]);
    await s.store.revoke(rules[0].id);
    await s.execute("c3", { command: "git push origin feature", reason: "r" }, undefined, undefined, inRequest("u3"));
    assert.equal(s.requests.length, 2, "revoked, it is asked again");
  });

  // openlore: scenario=AChainedCommandIsAskedAbout spec=sandbox-approved-grants
  test("AChainedCommandIsAskedAbout: a rule on git push does not cover git push; rm, and no always is offered for it", async () => {
    const s = setup("chained", ["once"]);
    await s.store.setRule({ kind: "command", target: "git push", decision: "allow" });
    await s.execute("c1", { command: "git push; rm -rf build", reason: "r", prefix: "git push" }, undefined, undefined, inRequest("u1"));
    assert.equal(s.requests.length, 1, "asked");
    assert.equal(s.requests[0].prefix, undefined);
    assert.equal(s.requests[0].offersRules, undefined);
  });

  test("a refuse rule answers without asking; an always or session answer the request does not offer is no answer", async () => {
    const s = setup("refuse-rule", []);
    await s.store.setRule({ kind: "command", target: "git push", decision: "refuse" });
    await assert.rejects(s.execute("c1", { command: "git push origin main", reason: "r" }, undefined, undefined, inRequest("u1")), /a rule of the user's always refuses this command/);
    assert.equal(s.requests.length, 0);

    const requests: SandboxGrantRequest[] = [];
    const broker = new SandboxGrantBroker({ announce: (m) => void (m.type === "sandbox_grant_request" && requests.push(m.request)), hasClients: () => true, log: () => {}, makeRule: async () => {}, makeCommandRule: async () => {} });
    const asked = broker.ask({ kind: "outside", command: "git push; x", grant: { hosts: [], directories: [] }, reason: "r", overridesReadOnly: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(broker.answer(requests[0].id, "always-allow"), false, "no prefix was offered: always is refused");
    assert.equal(broker.answer(requests[0].id, "session"), false, "nothing outside the sandbox lasts for the session");
    assert.equal(broker.answer(requests[0].id, "once"), true);
    assert.equal(await asked, "approved-once");
  });

  test("the tool says when to use it and what it does", () => {
    const tool = createRunOutsideSandboxToolDefinition({ broker: {} as never, shellTool: "powershell", run: async () => ({ content: [], details: undefined }) });
    assert.equal(tool.name, RUN_OUTSIDE_SANDBOX_TOOL);
    assert.match(tool.description, /with all of their rights, environment and credentials/);
    assert.match(tool.description, /only when powershell failed because of the sandbox/);
  });
});

describe("where the tool is offered", () => {
  let root: string;
  before(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "outside-offered-")));
  });
  after(() => rm(root, { recursive: true, force: true }));
  const broker = () => new SandboxGrantBroker({ announce: () => {}, hasClients: () => true, log: () => {} });
  const names = async (extra: Partial<SandboxConfig>) =>
    (
      await createSandboxedTools(
        { root, allowWrite: true, allowBash: true, bashRunner: "landstrip", readExceptions: [], ...extra } as SandboxConfig,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, {},
        broker(),
      )
    ).map((tool) => tool.name);

  // openlore: scenario=TheSettingRemovesTheTool spec=sandbox-approved-grants
  test("TheSettingRemovesTheTool: beside run_with_grant by default; not under outsideCommands or grants \"never\", nor with an unconfined shell", async () => {
    assert.ok((await names({})).includes(RUN_OUTSIDE_SANDBOX_TOOL));
    const off = await names({ outsideCommands: "never" });
    assert.ok(!off.includes(RUN_OUTSIDE_SANDBOX_TOOL));
    assert.ok(off.includes("run_with_grant"), "the grants stay");
    assert.ok(!(await names({ grants: "never" })).includes(RUN_OUTSIDE_SANDBOX_TOOL));
    assert.ok(!(await names({ bashRunner: undefined })).includes(RUN_OUTSIDE_SANDBOX_TOOL), "an unconfined shell has nothing to leave");
  });
});

const LANDSTRIP = process.platform === "linux" ? process.env.LANDSTRIP_BIN : undefined;
describe("for real, under landstrip", { skip: !LANDSTRIP && "LANDSTRIP_BIN is not set (CI's Linux job sets it)" }, () => {
  // openlore: scenario=ACommandRunsOutsideOnceApproved spec=sandbox-approved-grants
  test("ACommandRunsOutsideOnceApproved: the shell is refused a write beside its root; approved to run outside, the same command writes it", async () => {
    const base = await realpath(await mkdtemp(path.join(tmpdir(), "outside-real-")));
    try {
      const root = path.join(base, "project");
      const agentDir = path.join(base, "agent");
      await mkdir(root);
      await mkdir(agentDir);
      const target = path.join(base, "beside.txt");
      let broker!: SandboxGrantBroker;
      broker = new SandboxGrantBroker({
        announce: (message) => {
          if (message.type === "sandbox_grant_request") queueMicrotask(() => broker.answer(message.request.id, "once"));
        },
        hasClients: () => true,
        log: () => {},
      });
      const tools = await createSandboxedTools(
        { root, allowWrite: true, allowBash: true, bashRunner: LANDSTRIP!, readExceptions: [] } as SandboxConfig,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { agentDir },
        broker,
      );
      const ctx = { cwd: root, sessionManager: { getSessionId: () => "outside-real", getSessionFile: () => undefined, getBranch: () => [] } };
      const command = `echo outside > '${target}'`;
      const shell = tools.find((tool) => tool.name === "bash")!.execute as unknown as Execute;
      await shell("c0", { command }, undefined, undefined, ctx).catch(() => undefined);
      assert.equal(existsSync(target), false, "the confined shell could not write beside its root");
      const outside = tools.find((tool) => tool.name === RUN_OUTSIDE_SANDBOX_TOOL)!.execute as unknown as Execute;
      const result = await outside("c1", { command, reason: "write beside the project" }, undefined, undefined, ctx);
      assert.equal((await readFile(target, "utf8")).trim(), "outside", JSON.stringify(result.content));
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
