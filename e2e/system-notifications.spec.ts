/**
 * System notifications for the project in view, from a real question asked by an extension.
 * The browser's own `Notification` is wrapped, not replaced: it is still built, and recorded.
 */
import path from "node:path";
import { rm } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const extension = `export default pi => {
  pi.registerCommand("ask", {handler: async (_args, ctx) => { await ctx.ui.confirm("Proceed?", "SECRET-DETAIL"); }});
};`;

type Recorded = { title: string; body?: string };
type Probe = Window & { raised: Recorded[]; asked: number; last?: Notification };

let root: string;
let server: Awaited<ReturnType<typeof startServer>>;
let client: ReturnType<typeof connect>;

test.beforeEach(async ({ page }) => {
  root = await makeWorkspace({ "ask.mjs": extension });
  server = await startServer(root, { noExtensions: false, extensionPaths: [path.join(root, "ask.mjs")] }, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
  client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  await page.addInitScript(() => {
    const probe = window as unknown as Probe;
    probe.raised = [];
    probe.asked = 0;
    let permission: NotificationPermission = "default";
    const Real = window.Notification;
    window.Notification = class extends Real {
      static override get permission() { return permission; }
      static override async requestPermission() { probe.asked += 1; permission = "granted"; return permission; }
      constructor(title: string, options?: NotificationOptions) {
        super(title, options);
        probe.last = this;
        probe.raised.push({ title, ...(options?.body ? { body: options.body } : {}) });
      }
    };
  });
  await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
});

test.afterEach(async () => {
  client?.close();
  if (server) await server.stop();
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
});

const raised = (page: Page) => page.evaluate(() => (window as unknown as Probe).raised);
const setVisibility = (page: Page, state: DocumentVisibilityState) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

test("notifications are turned on in Settings, then the only open project asks from the background", async ({ page }) => {
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  const section = page.getByTestId("notification-settings");
  await expect(section).toContainText("Get a system notification");
  expect(await page.evaluate(() => (window as unknown as Probe).asked)).toBe(0);

  await section.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(section).toContainText("On.");
  expect(await raised(page)).toEqual([{ title: "Notifications are on", body: "You will be told when the agent needs you." }]);

  // Hammered: closed and opened again, the state is read back and nothing is asked twice.
  for (let i = 0; i < 5; i += 1) await settings.click();
  await settings.click();
  await expect(section).toContainText("On.");
  await settings.click();
  await expect(section).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as Probe).asked)).toBe(1);

  // Seen in the foreground, then left: not announced.
  const name = path.basename(root);
  const confirmation = page.getByText("Proceed?", { exact: true });
  const waiting = page.getByTitle(`Project: ${name} (waiting for you)`, { exact: true });
  client.send({ type: "prompt", text: "/ask" });
  await expect(confirmation).toBeVisible();
  await expect(waiting).toBeVisible();
  await setVisibility(page, "hidden");
  await page.waitForTimeout(500);
  expect(await raised(page)).toHaveLength(1);
  await setVisibility(page, "visible");
  await page.getByRole("button", { name: /^(yes|confirm|ok)$/i }).click();
  await expect(confirmation).toHaveCount(0);
  // The question leaves the page before the server has ended the wait: asked again too soon, the
  // second one would belong to the same episode, which was seen.
  await expect(waiting).toHaveCount(0);

  // Asked while away: announced once, naming the project and nothing of the question.
  await setVisibility(page, "hidden");
  client.send({ type: "prompt", text: "/ask" });
  await expect.poll(() => raised(page)).toHaveLength(2);
  await page.waitForTimeout(500);
  const all = await raised(page);
  expect(all).toHaveLength(2);
  expect(all[1]).toEqual({ title: `${name} needs you`, body: "The agent needs an answer to continue." });
  expect(JSON.stringify(all)).not.toContain("SECRET-DETAIL");
});

test("notifications are offered on opening, once; accepted, they come while another window is in use", async ({ page }) => {
  const offer = page.getByTestId("notification-offer");
  const asked = () => page.evaluate(() => (window as unknown as Probe).asked);
  const reload = async () => {
    await page.reload();
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
  };
  await expect(offer).toBeVisible();
  expect(await asked()).toBe(0);
  await reload();
  await offer.getByRole("button", { name: "No thanks" }).click();
  await expect(offer).toHaveCount(0);
  await reload();
  await expect(offer).toHaveCount(0);

  // Another browser, as it were: accepted this time, by an impatient reader.
  await page.evaluate(() => localStorage.removeItem("pi-outpost:notification-offer-answered"));
  await reload();
  await offer.getByRole("button", { name: "Turn on notifications" }).dblclick({ delay: 0 });
  await expect(offer).toHaveCount(0);
  await expect.poll(async () => (await raised(page))[0]?.title).toBe("Notifications are on");

  // Still on screen, without the focus. Simulated: a headless page always believes it has it.
  const before = (await raised(page)).length;
  await page.evaluate(() => { document.hasFocus = () => false; });
  client.send({ type: "prompt", text: "/ask" });
  await expect(page.getByText("Proceed?")).toBeVisible();
  await expect.poll(async () => (await raised(page)).slice(before).map(({ title }) => title)).toEqual([expect.stringMatching(/needs you$/)]);
});

test("a question in a project out of sight notifies, the page in front; the click shows it", async ({ page }) => {
  const other = await makeWorkspace({ "readme.md": "other" });
  try {
    await page.getByTestId("notification-offer").getByRole("button", { name: "Turn on notifications" }).click();
    client.send({ type: "open_project", root: other });
    await client.waitFor("workspace_switched", 30_000);
    client.send({ type: "prompt", text: "/ask" });
    await expect.poll(async () => (await raised(page)).at(-1)?.title).toBe(`${path.basename(other)} needs you`);
    await expect(page.getByText("Proceed?")).toHaveCount(0);
    await page.evaluate(() => (window as unknown as Probe).last?.onclick?.(new Event("click")));
    await expect(page.getByText("Proceed?")).toBeVisible();
    expect(await raised(page)).toHaveLength(2);
  } finally {
    await server.stop();
    await rm(other, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
