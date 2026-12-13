/**
 * The Stop button of a sub-agent, in the running interface with a real model: two sub-agents at work, one
 * stopped from its row with a double click, the other from its conversation. Prints what the page says after
 * each step, writes screenshots, and leaves the server running for a look. Build `web` first.
 *
 *   MISTRAL_API_KEY=… tsx scripts/probes/subagent-sandbox/stop-ui.mts <extension entry> "<how to call its tool>" <screenshots directory>
 */
import { existsSync } from "node:fs";
import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const { startServer } = await import("../../../server/test/harness.mjs");
const [extension, how, shots] = process.argv.slice(2) as [string, string, string];
const root = await realpath(await mkdtemp(path.join(tmpdir(), "subagent-stop-ui-")));
await writeFile(path.join(root, "README.md"), "# Counter\n");
const server = await startServer(
  root,
  {
    extensionPaths: [extension],
    noExtensions: false,
    allowedModels: [{ provider: "mistral", id: "mistral-medium-latest" }],
    model: "mistral/mistral-medium-latest",
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "auto" },
    updateCheck: false,
    changelogNotice: false,
  },
  { env: { HOME: root, MISTRAL_API_KEY: process.env.MISTRAL_API_KEY } },
);
console.log("URL", `${server.base}/?token=${encodeURIComponent(server.token)}`);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(String(error)));
await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
const strip = page.getByRole("region", { name: "Sub-agents", exact: true });
const say = async (step: string) => console.log(`${step}:`, (await strip.innerText().catch(() => "no strip")).replace(/\n/g, " "));
const shot = (name: string) => page.screenshot({ path: path.join(shots, `${name}.png`) });
await page.locator("[data-composer-area] textarea").first().fill(
  `${how} Start two of them, in two calls. The first one's task: run with bash "sleep 60 && echo one > one.txt". The second one's: run with bash "sleep 61 && echo two > two.txt". Do it only once, whatever comes of it, and do none of it yourself. Once both have ended, tell me in one sentence how each ended.`,
);
await page.getByRole("button", { name: "Send message" }).click();
const working = strip.locator('[data-status="running"]').filter({ hasText: "sleep" });
await working.nth(1).waitFor({ timeout: 120_000 });
await say("AT WORK");
await shot("1-at-work");
await page.setViewportSize({ width: 390, height: 844 });
await shot("2-phone");
await page.setViewportSize({ width: 1400, height: 900 });
await strip.getByRole("button", { name: /^Stop / }).first().dblclick({ force: true });
await page.waitForTimeout(1500);
await say("ONE STOPPED");
await shot("3-one-stopped");
await strip.locator("[data-sub-agent]").first().click();
const panel = page.getByRole("complementary", { name: /^Sub-agent:/ });
await panel.waitFor();
await shot("4-conversation");
await panel.getByRole("button", { name: /^Stop / }).click();
await page.waitForTimeout(1500);
console.log("ITS CONVERSATION SAYS:", (await panel.locator("header").innerText()).replace(/\n/g, " "), "| Stop left:", await panel.getByRole("button", { name: /^Stop / }).count());
await say("BOTH STOPPED");
await page.getByRole("button", { name: "Stop the agent" }).waitFor({ state: "hidden", timeout: 90_000 }).catch(() => console.log("the agent is still at work"));
await page.waitForTimeout(10_000);
await shot("5-told");
console.log("THE AGENT SAYS:", (await page.evaluate(() => document.querySelector("[data-item-index]")?.parentElement?.innerText ?? "")).slice(-700));
console.log("FILES:", ["one.txt", "two.txt"].filter((file) => existsSync(path.join(root, file))).join(", ") || "none", "| PAGE ERRORS:", errors.length ? errors : "none");
await browser.close();
console.log("DONE");
setInterval(() => {}, 60_000);
