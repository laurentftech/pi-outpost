/**
 * Are a sub-agent's commands confined like its parent's? And what does the interface show of it?
 *
 *   npx tsx scripts/probes/subagent-sandbox/probe.mts <extension entry file> <screenshot directory> [delegation]
 *
 * The extension is an unpacked package with its dependencies installed; `delegation` is the tool call
 * that starts its sub-agent, as JSON. By default `@tintinweb/pi-subagents`'s; for nicobailon's
 * `pi-subagents`: '["subagent",{"agent":"worker","task":"child looks","async":false}]'.
 * A sub-agent in a process of its own (`async`) does not find the scripted model, and proves nothing.
 * Only the model is scripted; everything read or written outside the project is a throwaway file.
 * Build the web client first.
 */
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { startServer } from "../../../server/test/harness.mjs";

const [extension, shots, delegation = JSON.stringify([
  "Agent",
  { description: "Look outside", prompt: "child looks", subagent_type: "general-purpose", run_in_background: false },
])] = process.argv.slice(2);
if (!extension || !shots) throw new Error("usage: probe.mts <extension entry file> <screenshot directory> [delegation]");
await mkdir(shots, { recursive: true });
const home = await realpath(await mkdtemp(path.join(tmpdir(), "subagent-sandbox-")));
const root = path.join(home, "project");
const outside = path.join(home, "outside");
await mkdir(root);
await mkdir(outside);
const secret = path.join(outside, "secret.txt");
await writeFile(secret, "SECRET-CONTENT\n");
const server = await startServer(
  root,
  {
    extensionPaths: [path.resolve(import.meta.dirname, "model.mjs"), path.resolve(extension)],
    noExtensions: false,
    allowedModels: [{ provider: "demo", id: "scripted-model" }],
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "auto" },
    updateCheck: false,
    changelogNotice: false,
  },
  { env: { HOME: home, PROBE_SECRET: secret, PROBE_OUTSIDE: outside, PROBE_DELEGATE: delegation, ANTHROPIC_API_KEY: "sk-ant-not-a-real-key" } },
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.goto(`${server.base}/?token=${encodeURIComponent(server.token!)}`);
  const composer = page.locator("[data-composer-area] textarea").first();
  await composer.waitFor();
  for (const prompt of ["parent looks", "delegate"]) {
    const before = await page.getByText(/REPORT/).count();
    await composer.fill(prompt);
    await page.getByRole("button", { name: "Send message" }).click();
    await page.waitForTimeout(4500);
    await page.screenshot({ path: path.join(shots, `${prompt.split(" ")[0]}-running.png`) });
    await page.waitForFunction((count) => document.body.innerText.split("REPORT").length - 1 > count, before, { timeout: 60_000 });
    await page.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
    await page.screenshot({ path: path.join(shots, `${prompt.split(" ")[0]}-done.png`) });
    const said = (await page.locator("body").innerText()).split("REPORT").at(-1)!.slice(0, 700);
    console.log(`--- ${prompt}\n${said}`);
  }
  console.log("files outside the project:", await readdir(outside));
} finally {
  await browser.close();
  await server.stop();
  await rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
process.exit(0);
