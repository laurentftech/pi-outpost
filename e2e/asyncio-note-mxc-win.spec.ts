/**
 * Python's asyncio hanging under MXC on Windows with `sandbox.allowedHosts` (#630), in the running
 * app: the agent's command reaches its limit, and what the agent and the user read says asyncio may
 * be why; the check it gives, run by the agent, ends in socketpair.
 *
 * MXC itself, on Windows 11 without Microsoft's fix (microsoft/mxc#1731), with Python on the search
 * path — no CI runner has it, so run
 * `npm run test:e2e -- asyncio-note-mxc-win` on such a machine. Only the model is scripted.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, realpath, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";
import { ASYNCIO_CHECK } from "../server/src/confinedBash.ts";

const provider = fileURLToPath(new URL("../server/test/fixtures/bash-call-provider.mjs", import.meta.url));
const model = { provider: "bash-call-test", id: "bash-call-test" };
const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

test.skip(process.platform !== "win32", "MXC's process container is Windows' own");
test.describe.configure({ timeout: 120_000 });

// openlore: scenario=ATimedOutPythonCommandNamesAsyncio spec=sandbox-runner-bash
// openlore: scenario=TheAsyncioCheckTellsTheSandboxApart spec=sandbox-runner-bash
test("under MXC on Windows with allowedHosts: a hung asyncio command says asyncio may be why, and the check it gives confirms it", async ({ page }) => {
  const root = await realpath(await makeWorkspace({ "app.py": "import asyncio\nasyncio.run(asyncio.sleep(0))\nprint('started')\n" }));
  const log = `${root}-results.json`;
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: true, bashRunner: "mxc", bashShell: POWERSHELL, allowedHosts: [] }, extensionPaths: [provider], allowedModels: [model] },
    {
      env: {
        BASH_CALL_LOG: log,
        BASH_CALL_STEPS: JSON.stringify([
          { tool: "powershell", args: { command: "python app.py", timeout: 8 } },
          { tool: "powershell", args: { command: ASYNCIO_CHECK, timeout: 60 } },
        ]),
      },
    },
  );
  const client = connect(server.wsUrl());
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "set_model", ...model });
    await client.waitFor("model_changed");
    await page.goto(`${server.base}/?token=${encodeURIComponent(server.token!)}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    client.send({ type: "prompt", text: "Go." });
    await expect.poll(() => readFile(log, "utf8").then(() => true, () => false), { timeout: 90_000 }).toBe(true);
    const [hung, check] = (JSON.parse(await readFile(log, "utf8")) as Array<{ content: Array<{ text?: string }> }>).map((r) => r.content.map((c) => c.text ?? "").join(""));
    // What the agent reads.
    expect(hung).not.toContain("started");
    expect(hung).toContain("If this command uses Python's asyncio");
    expect(hung).toContain("sandbox.allowedHosts is set");
    expect(hung).toContain(ASYNCIO_CHECK);
    expect(check).toContain("socketpair");
    expect(check).not.toContain("If this command uses Python's asyncio");
    // And what the user is shown of it.
    const ended = client.received.filter((m: { type: string }) => m.type === "tool_end").map((m) => JSON.stringify(m));
    expect(ended.some((m) => m.includes("If this command uses Python's asyncio"))).toBe(true);
    const note = page.getByText("If this command uses Python's asyncio").first();
    if (!(await note.isVisible())) await page.getByText("python app.py").first().click();
    await expect(note).toBeVisible();
  } finally {
    client.close();
    await server.stop();
    await rm(log, { force: true });
  }
});
