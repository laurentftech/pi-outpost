/**
 * What the interface shows of sub-agents at work, with a real extension and a scripted model.
 *
 *   npx tsx scripts/probes/subagent-sandbox/activity.mts <extension entry file> <screenshot directory> [tool name]
 *
 * `tool name` is the extension's delegation tool: `subagent` (`@gotgenes/pi-subagents`, the default) or
 * `Agent` (`@tintinweb/pi-subagents`). Build the web client first. With `serve` in the place of the
 * screenshot directory, nothing is driven: it prints the address and stays up, to be tried by hand —
 * send `delegate`.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { startServer } from "../../../server/test/harness.mjs";

const [extension, shots, tool = "subagent"] = process.argv.slice(2);
if (!extension || !shots) throw new Error("usage: activity.mts <extension entry file> <screenshot directory> [tool name]");
const serve = shots === "serve";
if (!serve) await mkdir(shots, { recursive: true });
const home = await realpath(await mkdtemp(path.join(tmpdir(), "subagent-activity-")));
const root = path.join(home, "project");
await mkdir(root);
await writeFile(path.join(root, "README.md"), "# A project\n\nSome text.\n");
const call = (description: string, background: boolean) => [tool, { description, prompt: `${description}: child works`, subagent_type: "general-purpose", run_in_background: background }];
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
  { env: { HOME: home, PROBE_SECRET: "x", PROBE_OUTSIDE: home, PROBE_SLOWLY: serve ? "1" : "", PROBE_DELEGATE: JSON.stringify([call("Survey the code", true), call("Check the tests", true)]), ANTHROPIC_API_KEY: "sk-ant-not-a-real-key" } },
);
if (serve) {
  console.log(`${server.base}/?token=${encodeURIComponent(server.token!)}`);
  await new Promise(() => setInterval(() => {}, 60_000));
}
const browser = await chromium.launch();
const send = async (page: Page, text: string) => {
  await page.locator("[data-composer-area] textarea").first().fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
};
try {
  const url = `${server.base}/?token=${encodeURIComponent(server.token!)}`;
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const broken: string[] = [];
  page.on("pageerror", (error) => broken.push(error.message));
  await page.addInitScript(() => {
    const sockets: WebSocket[] = [];
    (window as unknown as { sockets: WebSocket[] }).sockets = sockets;
    window.WebSocket = class extends WebSocket {
      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args);
        sockets.push(this);
      }
    };
  });
  await page.goto(url);
  const strip = page.getByRole("region", { name: "Sub-agents", exact: true });
  await page.locator("[data-composer-area] textarea").first().waitFor();
  assert.equal(await strip.count(), 0, "no strip before there is a sub-agent");
  await send(page, "delegate");
  const rows = strip.locator("[data-sub-agent]");
  await page.waitForFunction(() => document.querySelectorAll("[data-sub-agent][data-status=running]").length === 2);
  await page.waitForFunction(() => /bash ls -la/.test(document.querySelector("[aria-label='Sub-agents']")?.textContent ?? ""));
  console.log("running:", await rows.allInnerTexts());
  await page.screenshot({ path: path.join(shots, "1-running.png") });

  await rows.first().click();
  const panel = page.getByRole("complementary", { name: /^Sub-agent:/ });
  await panel.getByText("README.md").first().waitFor();
  await page.screenshot({ path: path.join(shots, "2-conversation.png") });
  console.log("panel:", (await panel.innerText()).slice(0, 400));

  // A page opened meanwhile sees the same, on a phone too.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  phone.on("pageerror", (error) => broken.push(`phone: ${error.message}`));
  await phone.goto(url);
  await phone.locator("[data-sub-agent]").first().waitFor();
  await phone.screenshot({ path: path.join(shots, "3-phone.png") });
  await phone.locator("[data-sub-agent]").first().click();
  await phone.getByRole("complementary", { name: /^Sub-agent:/ }).waitFor();
  await phone.screenshot({ path: path.join(shots, "4-phone-conversation.png") });
  await phone.goBack();
  await phone.waitForFunction(() => document.querySelector("aside[aria-label^='Sub-agent:']") === null);

  // The plan takes its place, and it the plan's.
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await panel.waitFor({ state: "detached" });
  await rows.first().click();
  await panel.waitFor();
  // The connection drops while it is being read: it is read again, up to its end.
  await page.evaluate(() => (window as unknown as { sockets: WebSocket[] }).sockets.forEach((socket) => socket.close()));
  await panel.getByText(/REPORT/).first().waitFor({ timeout: 40_000 });
  console.log("read to its end after a reconnection");

  // Two more, clicked about while they run.
  await page.waitForFunction(() => document.querySelectorAll("[data-sub-agent][data-status=running]").length === 0, undefined, { timeout: 60_000 });
  await send(page, "delegate");
  await rows.nth(1).waitFor();
  for (let round = 0; round < 6; round += 1) {
    await rows.nth(round % 2).click({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(() => document.querySelectorAll("[data-sub-agent][data-status=running]").length === 0, undefined, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  console.log("finished:", await strip.innerText());
  if ((await panel.count()) === 0) {
    await strip.getByRole("button", { name: "Show finished" }).click();
    await rows.first().click();
  }
  await panel.getByText(/REPORT/).first().waitFor();
  await page.screenshot({ path: path.join(shots, "5-finished.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: path.join(shots, "6-dark.png") });

  // Each notice of an end leads to the conversation it is about, where the extension names its transcript.
  const notices = page.getByRole("button", { name: "Open conversation" });
  console.log("notices with a button:", await notices.count());
  if ((await notices.count()) > 0) {
    if ((await panel.count()) > 0) await panel.getByRole("button", { name: "Close the sub-agent's conversation" }).click();
    await page.emulateMedia({ colorScheme: "light" });
    await notices.last().scrollIntoViewIfNeeded();
    const card = notices.last().locator("xpath=..");
    const about = await card.innerText();
    assert.doesNotMatch(about, /\.jsonl/);
    await page.screenshot({ path: path.join(shots, "7-notice.png") });
    await notices.last().click();
    await panel.waitFor();
    const [title] = (await panel.innerText()).split(":");
    assert.ok(about.includes(title!), `${title} opened from: ${about}`);
    await page.screenshot({ path: path.join(shots, "8-from-notice.png") });
  }

  await page.reload();
  await strip.waitFor();
  if ((await notices.count()) > 0) await notices.first().click().then(() => panel.waitFor());
  if ((await panel.count()) > 0) await panel.getByRole("button", { name: "Close the sub-agent's conversation" }).click();
  console.log("after a reload:", await strip.innerText());
  // Another conversation has none of them, and a panel left open does not outlive its own.
  await strip.getByRole("button", { name: "Show finished" }).click();
  await rows.first().click();
  await panel.waitFor();
  await page.getByRole("button", { name: /new session/i }).first().click();
  await page.waitForFunction(() => document.querySelector("[aria-label='Sub-agents']") === null && document.querySelector("aside[aria-label^='Sub-agent:']") === null);
  console.log("after a new session: none");
  assert.deepEqual(broken, []);
  console.log("OK");
} catch (error) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: path.join(shots, "failed.png") });
  console.log(server.log().split("\n").slice(-25).join("\n"));
  throw error;
} finally {
  await browser.close();
  await server.stop();
  await rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
process.exit(0);
