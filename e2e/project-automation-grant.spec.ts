/**
 * The project's automation held read-only, in the running app (`project-automation-paths-held-read-only`):
 * every command's policy holds `.vscode` and the rest; the agent asks for a write grant on `.vscode`,
 * the dialog says what that opens, and once allowed that one command — and only it — may write there.
 * Then a pass that tries to break it: a refusal, and `.vscode` deleted while the dialog is open.
 *
 * The provider and the broker are real; node stands in for the sandbox runner, as in
 * `sandbox-rules.spec.ts`, and prints the write denials each launch was handed.
 */
import { fileURLToPath } from "node:url";
import { mkdir, readFile, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/bash-call-provider.mjs", import.meta.url));
const doctor = fileURLToPath(new URL("../server/test/fixtures/fake-runner-doctor.cjs", import.meta.url));
const model = { provider: "bash-call-test", id: "bash-call-test" };

// Prints what the launch may not write, then runs the "shell" (node) on the command's script.
const runner = `const fs = require("node:fs");
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const policy = JSON.parse(fs.readFileSync(args[args.indexOf("-p") + 1], "utf8"));
process.stdout.write("denyWrite=" + JSON.stringify(policy.filesystem.denyWrite ?? []) + "\\n");
const [shell, script] = args.slice(args.indexOf("--") + 1);
spawn(shell, [script], {stdio:"inherit",env:process.env}).on("exit", code => process.exit(code ?? 1));`;

const ran = `console.log("ran")`;
const slash = (p: string) => p.replaceAll("\\", "/").toLowerCase();
const denied = (text: string) => (JSON.parse(/denyWrite=(\[.*\])/.exec(text)?.[1] ?? "[]") as string[]).map(slash);
const bashStep = { tool: "bash", args: { command: ran } };
const grantStep = (dir: string) => ({ tool: "run_with_grant", args: { command: ran, reason: "set up the VS Code build task you asked for", directories: [{ path: dir, access: "write" }] } });

test.describe.configure({ timeout: 120_000 });

async function start() {
  const root = await realpath(await makeWorkspace({ run: runner }));
  await mkdir(path.join(root, ".vscode"), { recursive: true });
  const log = path.join(root, "results.json");
  const steps = [bashStep, grantStep(path.join(root, ".vscode")), bashStep];
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: true, bashRunner: process.execPath, bashShell: process.execPath }, extensionPaths: [provider], allowedModels: [model] },
    { env: { BASH_CALL_LOG: log, BASH_CALL_STEPS: JSON.stringify(steps), NODE_OPTIONS: `--require "${doctor.replaceAll("\\", "/")}"` } },
  );
  const client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  return {
    root,
    server,
    client,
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
    },
  };
}

// openlore: scenario=PlumbingAsksForAGrant spec=sandbox-runner-bash
test("PlumbingAsksForAGrant: .vscode held by every command; the dialog says what a grant on it opens; allowed once, that command alone may write it", async ({ page }) => {
  const app = await start();
  try {
    await page.goto(`${app.server.base}/?token=${encodeURIComponent(app.server.token)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await app.go();
    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByTestId("sandbox-grant-automation")).toContainText(".vscode");
    await expect(dialog.getByTestId("sandbox-grant-automation")).toContainText("can change what an editor or tool runs");
    await expect(dialog.getByTestId("sandbox-grant-git")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Allow once" }).click();
    await expect(dialog).toHaveCount(0);

    const [before, granted, after] = await app.results();
    const vscode = slash(path.join(app.root, ".vscode"));
    const envrc = slash(path.join(app.root, ".envrc"));
    expect(denied(before)).toContain(vscode);
    expect(denied(before), "absent, held too: landstrip takes the rule").toContain(envrc);
    expect(denied(granted)).not.toContain(vscode);
    expect(denied(granted), "a grant on one opens no other").toContain(envrc);
    expect(granted).toMatch(/ran/);
    expect(denied(after), "once: the next command holds it again").toContain(vscode);
  } finally {
    await app.stop();
  }
});

test("break it: refused, the command never runs; .vscode deleted while the dialog is open, the allowed command still runs", async ({ page }) => {
  const refused = await start();
  try {
    await page.goto(`${refused.server.base}/?token=${encodeURIComponent(refused.server.token)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await refused.go();
    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole("button", { name: "Refuse", exact: true }).click();
    const results = await refused.results();
    expect(results[1]).not.toMatch(/denyWrite=/);
    expect(denied(results[2])).toContain(slash(path.join(refused.root, ".vscode")));
  } finally {
    await refused.stop();
  }

  const deleted = await start();
  try {
    await page.goto(`${deleted.server.base}/?token=${encodeURIComponent(deleted.server.token)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    await deleted.go();
    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await rm(path.join(deleted.root, ".vscode"), { recursive: true, force: true });
    await dialog.getByRole("button", { name: "Allow once" }).click();
    const [, granted, after] = await deleted.results();
    expect(granted).toMatch(/ran/);
    expect(denied(after), "gone, it is held absent").toContain(slash(path.join(deleted.root, ".vscode")));
  } finally {
    await deleted.stop();
  }
});
