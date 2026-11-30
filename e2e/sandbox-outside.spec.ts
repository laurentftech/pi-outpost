/**
 * Running a command outside the sandbox, in the running app (`run-outside-the-sandbox`): the agent
 * asks, the dialog says the command runs as the user, nothing runs before the answer; an "always"
 * answer makes a rule the shell's lock lists and revokes; then a pass that tries to break it — a
 * reload while the question waits, a double click on the answer, a chained command after a rule.
 *
 * The provider and the broker are real; node stands in for the sandbox runner (as in
 * `sandbox-rules.spec.ts`), so a confined command runs node, and a command run outside the sandbox
 * runs the machine's own shell — which is the point: what it writes is on disk to read back.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { readFile, realpath, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";
import { SandboxRulesStore } from "../server/src/sandboxRules.ts";

const provider = fileURLToPath(new URL("../server/test/fixtures/bash-call-provider.mjs", import.meta.url));
const doctor = fileURLToPath(new URL("../server/test/fixtures/fake-runner-doctor.cjs", import.meta.url));
const model = { provider: "bash-call-test", id: "bash-call-test" };
const runner = `const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const [shell, script] = args.slice(args.indexOf("--") + 1);
spawn(shell, [script], {stdio:"inherit",env:process.env}).on("exit", code => process.exit(code ?? 1));`;

test.describe.configure({ timeout: 120_000 });
test.skip(process.platform === "win32", "the command run outside the sandbox is a POSIX shell's");

type Step = { tool: string; args: Record<string, unknown> };

async function start(steps: (paths: { root: string; beside: string }) => Step[]) {
  const root = await realpath(await makeWorkspace({ run: runner }));
  const beside = `${root}-beside`;
  const store = new SandboxRulesStore({ agentDir: path.join(root, ".pi-agent"), root });
  const log = path.join(root, "results.json");
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: true, bashRunner: process.execPath, bashShell: process.execPath }, extensionPaths: [provider], allowedModels: [model] },
    { env: { BASH_CALL_LOG: log, BASH_CALL_STEPS: JSON.stringify(steps({ root, beside })), NODE_OPTIONS: `--require "${doctor.replaceAll("\\", "/")}"` } },
  );
  const client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  return {
    root,
    beside,
    server,
    client,
    store,
    async go() {
      client.send({ type: "set_model", ...model });
      await client.waitFor("model_changed");
      client.send({ type: "prompt", text: "Go." });
    },
    async results(): Promise<string[]> {
      for (let i = 0; i < 300; i++) {
        const text = await readFile(log, "utf8").catch(() => undefined);
        if (text) return (JSON.parse(text) as Array<{ content: Array<{ text?: string }> }>).map((r) => r.content.map((c) => c.text ?? "").join(""));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error("the agent never finished");
    },
    async stop() {
      client.close();
      await server.stop();
      await rm(beside, { recursive: true, force: true });
    },
  };
}

const requests = (client: { received: Array<{ type: string }> }) => client.received.filter((m) => m.type === "sandbox_grant_request");

// openlore: scenario=ACommandRunsOutsideOnceApproved spec=sandbox-approved-grants
// openlore: scenario=NothingRunsWithoutTheUser spec=sandbox-approved-grants
test("the agent asks, the dialog says it runs as you; run once writes beside the project, the same command is asked again and refused", async ({ page }) => {
  const app = await start(({ beside }) => {
    const step = { tool: "run_outside_sandbox", args: { command: `mkdir -p '${beside}' && echo outside > '${beside}/out.txt'`, reason: "write beside the project" } };
    return [step, step];
  });
  try {
    await page.goto(`${app.server.base}/?token=${encodeURIComponent(app.server.token)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await app.go();

    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveAttribute("data-kind", "outside");
    await expect(dialog.getByRole("heading")).toHaveText("The agent asks to run a command outside the sandbox");
    await expect(dialog.getByTestId("sandbox-grant-outside")).toContainText("It runs with no sandbox: as you");
    await expect(dialog.getByRole("button", { name: /^Always/ })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Allow for this session" })).toHaveCount(0);
    expect(existsSync(path.join(app.beside, "out.txt")), "nothing ran before the answer").toBe(false);
    // Twice, fast: one answer.
    await dialog.getByRole("button", { name: "Run once" }).dblclick();

    // The same command again: asked again, and refused.
    await expect(page.getByTestId("sandbox-grant-dialog")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => requests(app.client).length).toBe(2);
    await page.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Refuse" }).click();
    await expect(page.getByTestId("sandbox-grant-dialog")).toHaveCount(0);

    const results = await app.results();
    expect(results[0]).toMatch(/^Ran outside the sandbox with the user's approval, for this command only\./);
    expect((await readFile(path.join(app.beside, "out.txt"), "utf8")).trim()).toBe("outside");
    expect(results[1]).toMatch(/The user refused to run it outside the sandbox\. The command did not run\./);
  } finally {
    await app.stop();
  }
});

// openlore: scenario=ARuleRunsTheNextPushWithoutAsking spec=sandbox-approved-grants
// openlore: scenario=AChainedCommandIsAskedAbout spec=sandbox-approved-grants
test("always for a prefix: the next command runs unasked, the lock lists and revokes the rule; a chained command is still asked about", async ({ page }) => {
  const app = await start(({ beside }) => {
    const touch = (name: string) => ({ tool: "run_outside_sandbox", args: { command: `touch ${beside}/${name}`, reason: "mark it beside the project", prefix: `touch ${beside}/${name}` } });
    return [
      { tool: "run_outside_sandbox", args: { command: `mkdir -p ${beside}`, reason: "make the folder beside the project", prefix: `mkdir -p` } },
      { tool: "run_outside_sandbox", args: { command: `mkdir -p ${beside}/again`, reason: "and another" } },
      touch("a"),
      { tool: "run_outside_sandbox", args: { command: `mkdir -p ${beside}/x; touch ${beside}/chained`, reason: "chained", prefix: "mkdir -p" } },
    ];
  });
  try {
    await page.goto(`${app.server.base}/?token=${encodeURIComponent(app.server.token)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await app.go();

    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    // A reload while the question waits: the question is still there, and still answers.
    await page.reload();
    await expect(page.getByTestId("sandbox-grant-dialog")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Always for mkdir -p" }).click();

    // mkdir -p again: the rule answers. Then touch: asked (no rule), run once.
    await expect.poll(() => requests(app.client).length, { timeout: 30_000 }).toBe(2);
    await page.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Run once" }).click();
    // The chained command: asked, though it starts with mkdir -p, and offered no always.
    await expect.poll(() => requests(app.client).length, { timeout: 30_000 }).toBe(3);
    const chained = page.getByTestId("sandbox-grant-dialog");
    await expect(chained.getByTestId("sandbox-grant-command")).toContainText("; touch");
    await expect(chained.getByRole("button", { name: /^Always/ })).toHaveCount(0);
    await chained.getByRole("button", { name: "Refuse" }).click();

    const results = await app.results();
    expect(results[0]).toMatch(/from now on for commands starting with "mkdir -p"/);
    expect(results[1]).toMatch(/^Ran outside the sandbox under a rule of the user's\./);
    expect(existsSync(path.join(app.beside, "again"))).toBe(true);
    expect(existsSync(path.join(app.beside, "a"))).toBe(true);
    expect(results[3]).toMatch(/The user refused/);
    expect(existsSync(path.join(app.beside, "chained"))).toBe(false);

    // The lock lists the rule, as the store holds it, and revokes it.
    await page.getByTestId("sandbox-rules-toggle").click();
    const list = page.getByTestId("sandbox-rules-list");
    await expect(list).toContainText("Always run outside the sandbox: commands starting with mkdir -p");
    expect(await app.store.rules()).toMatchObject([{ kind: "command", target: "mkdir -p", decision: "allow" }]);
    await list.getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByTestId("sandbox-rules-none")).toBeVisible();
    expect(await app.store.rules()).toEqual([]);
  } finally {
    await app.stop();
  }
});

test("break it: two tabs show the question, one answers, the other's closes and the command runs once", async ({ page, context }) => {
  const app = await start(({ beside }) => [{ tool: "run_outside_sandbox", args: { command: `mkdir -p ${beside} && echo x >> ${beside}/count.txt`, reason: "append a line" } }]);
  try {
    const url = `${app.server.base}/?token=${encodeURIComponent(app.server.token)}`;
    const other = await context.newPage();
    await page.goto(url);
    await other.goto(url);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await app.go();
    await expect(page.getByTestId("sandbox-grant-dialog")).toBeVisible({ timeout: 30_000 });
    await expect(other.getByTestId("sandbox-grant-dialog")).toBeVisible({ timeout: 30_000 });
    // Both at once. The first answer decides, and removes the other tab's button under its click:
    // each click may find nothing left to press, which is the race under test. (A background tab
    // draws no frames, so it answers by the event itself rather than a pointer click.)
    await page.bringToFront();
    const answered = await Promise.allSettled([
      page.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Run once" }).click({ timeout: 5_000 }),
      other.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Run once" }).dispatchEvent("click", undefined, { timeout: 5_000 }),
    ]);
    expect(answered.some((outcome) => outcome.status === "fulfilled"), "one of the two answers landed").toBe(true);
    await expect(page.getByTestId("sandbox-grant-dialog")).toHaveCount(0);
    await expect(other.getByTestId("sandbox-grant-dialog")).toHaveCount(0);
    const results = await app.results();
    expect(results[0]).toMatch(/^Ran outside the sandbox with the user's approval/);
    expect((await readFile(path.join(app.beside, "count.txt"), "utf8")).split("\n").filter(Boolean)).toHaveLength(1);
  } finally {
    await app.stop();
  }
});
