/** The conversation's map in the running app: a scripted model gives replies longer than the screen. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/** Forty paragraphs a reply; a message holding "slow" streams them over four seconds. */
async function scriptedModel() {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { messages } = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
    const slow = JSON.stringify(messages.filter(({ role }) => role === "user").at(-1)?.content).includes("slow");
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    send({ role: "assistant", content: "" });
    for (let i = 0; i < 40; i++) {
      send({ content: `Paragraph ${i} of the reply.\n\n` });
      if (slow) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    send({ content: "END OF REPLY" });
    send({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, close: () => server.close() };
}

/** A project whose agent answers with the model at `baseUrl`. */
async function workspaceWith(baseUrl: string) {
  const root = await makeWorkspace({ "a.md": "alpha\n" });
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(
    path.join(root, ".pi-agent", "models.json"),
    JSON.stringify({ providers: { scripted: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "scripted", contextWindow: 128_000, maxTokens: 4096 }] } } }),
  );
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted" }));
  return root;
}

const composer = (page: Page) => page.getByRole("textbox", { name: /message pi/i });
const map = (page: Page) => page.getByTestId("conversation-map");
const mark = (page: Page, name: string) => map(page).getByRole("button", { name, exact: true });
const message = (page: Page, text: string) => page.locator("main [data-item-index]").filter({ hasText: text }).first();
/** How far below the top of the conversation a message is. */
const fromTop = (page: Page, text: string) =>
  message(page, text).evaluate((element) => Math.round(element.getBoundingClientRect().top - element.closest("main")!.getBoundingClientRect().top));
/** Arrived: neither above the view, as while it still scrolls, nor further down. */
const expectAtTop = (page: Page, text: string) => expect.poll(async () => Math.abs((await fromTop(page, text)) - 30)).toBeLessThanOrEqual(30);

/**
 * Seen on a busy machine: the conversation's first scroll is the app's own, and by the time the browser reports it
 * more content is laid out. Here the content grows at that very moment, so that it happens each time.
 */
// openlore: scenario=FollowsContentLandingBeforeTheFirstScrollIsReported spec=conversation-scroll-navigation
test("content that lands before the first scroll is reported does not stop the following", async ({ page }) => {
  const model = await scriptedModel();
  const root = await workspaceWith(model.baseUrl);
  const server = await startServer(root, { terminal: { enabled: false } });
  const overflow = () => page.locator("main").evaluate((main) => main.scrollHeight - main.clientHeight);
  const toTheEnd = () => page.locator("main").evaluate((main) => Math.round(main.scrollHeight - main.clientHeight - main.scrollTop));
  const latest = page.getByRole("button", { name: "Scroll to the latest message" });
  try {
    // Tall enough for the whole reply: nothing has scrolled yet.
    await page.setViewportSize({ width: 1400, height: 2200 });
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(composer(page)).toBeEditable({ timeout: 60_000 });
    await composer(page).fill("question one");
    await composer(page).press("Enter");
    await expect(page.getByText("END OF REPLY")).toHaveCount(1, { timeout: 30_000 });
    expect(await overflow()).toBe(0);

    const spare = await page.locator("main").evaluate((main) => {
      const grown = { scrolls: 0 };
      Object.assign(window, { grown });
      window.addEventListener("scroll", (event) => {
        if (event.target !== main || grown.scrolls++ > 0) return;
        main.querySelector<HTMLElement>('[data-item-index="0"]')!.style.paddingBottom = "900px";
      }, { capture: true });
      return main.clientHeight - main.firstElementChild!.getBoundingClientRect().height;
    });
    await page.setViewportSize({ width: 1400, height: Math.round(2200 - spare - 60) });

    await expect.poll(overflow).toBeGreaterThan(900);
    await expect.poll(toTheEnd).toBeLessThanOrEqual(1);
    await expect(latest).toHaveCount(0);

    // Still followed: the next exchange is read to its end.
    await composer(page).fill("question two");
    await composer(page).press("Enter");
    await expect(page.getByText("END OF REPLY")).toHaveCount(2, { timeout: 30_000 });
    await expect.poll(toTheEnd).toBeLessThanOrEqual(1);
    await expect(latest).toHaveCount(0);
  } finally {
    await server.stop();
    model.close();
  }
});

test("the map leads to each message, and survives rough handling", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const model = await scriptedModel();
  const root = await workspaceWith(model.baseUrl);
  const server = await startServer(root, { terminal: { enabled: false } });
  const ask = async (text: string, replies: number) => {
    await composer(page).fill(text);
    await composer(page).press("Enter");
    await expect(page.getByText("END OF REPLY")).toHaveCount(replies, { timeout: 30_000 });
  };
  try {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(composer(page)).toBeEditable({ timeout: 60_000 });
    await ask("question one", 1);
    await expect(map(page)).toHaveCount(0);
    await ask("question two", 2);
    await ask("question three", 3);

    // One mark each, the last exchange highlighted, the text where it was.
    await expect(map(page).getByRole("button")).toHaveCount(3);
    await expect(mark(page, "question three")).toHaveAttribute("aria-current", "true");
    await expect(mark(page, "question one")).not.toHaveAttribute("aria-current", "true");

    await mark(page, "question one").hover();
    await expect(page.getByTestId("conversation-map-preview")).toHaveText("question one");
    await mark(page, "question two").click();
    await expectAtTop(page, "question two");
    await expect(mark(page, "question two")).toHaveAttribute("aria-current", "true");
    await expect(mark(page, "question three")).not.toHaveAttribute("aria-current", "true");

    // Accessible as it stands, preview included.
    const { violations } = await new AxeBuilder({ page }).include('[data-testid="conversation-map"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations).toEqual([]);

    // By keyboard, without a mouse.
    await mark(page, "question two").focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expectAtTop(page, "question one");

    // The agent writes while the reader is elsewhere: they stay there.
    await composer(page).fill("a slow question");
    await composer(page).press("Enter");
    await expect(mark(page, "a slow question")).toBeVisible();
    await mark(page, "question two").click();
    await expectAtTop(page, "question two");
    await expect(page.getByText("END OF REPLY")).toHaveCount(4, { timeout: 30_000 });
    await expectAtTop(page, "question two");

    // Narrow, no room; widened, back.
    for (const width of [700, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(map(page)).toHaveCount(0);
    }
    await page.setViewportSize({ width: 1400, height: 800 });
    await expect(map(page).getByRole("button")).toHaveCount(4);

    // Hammered: every mark in a burst, the wheel in the middle of a jump, a drawer opened over it.
    for (let round = 0; round < 3; round++) for (const name of ["question one", "a slow question", "question two", "question three"]) await mark(page, name).click({ delay: 0 });
    await expectAtTop(page, "question three");
    await mark(page, "question one").click();
    await page.mouse.move(700, 300);
    await page.mouse.wheel(0, 400);
    await expect(page.getByTestId("conversation-map-preview")).toHaveCount(0);
    await expect(map(page).locator('[aria-current="true"]').first()).toBeVisible();

    // Reduced motion: there at once.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Scroll to the latest message" }).click().catch(() => {});
    await mark(page, "question one").click();
    expect(Math.abs((await fromTop(page, "question one")) - 30)).toBeLessThanOrEqual(30);

    expect(errors).toEqual([]);
  } finally {
    await server.stop();
    model.close();
  }
});

test("earlier messages are loaded from the map, without moving the reader", async ({ page }) => {
  test.setTimeout(120_000);
  // Never asked anything: the app only needs a model to show the conversation.
  const root = await workspaceWith("http://127.0.0.1:9/v1");
  // Eighty exchanges, the last three left in the model's context.
  const manager = SessionManager.create(root, path.join(root, ".pi-agent", "sessions"));
  const asked: string[] = [];
  for (let i = 1; i <= 80; i++) {
    asked.push(manager.appendMessage({ role: "user", content: [{ type: "text", text: `ask ${i}` }], timestamp: Date.now() }));
    manager.appendMessage({
      role: "assistant",
      content: [{ type: "text", text: Array.from({ length: 30 }, (_, line) => `Answer ${i}, line ${line}.`).join("\n\n") }],
      stopReason: "stop",
      usage: { input: 120, output: 40, cacheRead: 0, cacheWrite: 0, totalTokens: 160 },
    } as unknown as Parameters<typeof manager.appendMessage>[0]);
  }
  manager.appendCompaction("the conversation so far", asked[77]!, 4_321);
  const server = await startServer(root, { terminal: { enabled: false } });
  try {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(composer(page)).toBeEditable({ timeout: 30_000 });
    await page.getByRole("button", { name: "Sessions", exact: true }).click();
    await page.getByText("ask 1", { exact: true }).click();
    await expect(mark(page, "ask 78")).toBeVisible({ timeout: 30_000 });
    await expect(map(page).locator("[data-map-mark]")).toHaveCount(3);

    await mark(page, "ask 79").click();
    await expectAtTop(page, "ask 79");
    // Settled: the smooth scroll has ended.
    await page.waitForTimeout(500);
    const before = await fromTop(page, "ask 79");
    await map(page).getByRole("button", { name: /^Load earlier messages/ }).dblclick();
    await expect(mark(page, "ask 77")).toBeAttached();
    expect(Math.abs((await fromTop(page, "ask 79")) - before)).toBeLessThanOrEqual(2);
    await expect(mark(page, "ask 79")).toHaveAttribute("aria-current", "true");

    // Until none is left; the first message is then one click away.
    const more = map(page).getByRole("button", { name: /earlier messages/ });
    for (let i = 0; i < 6 && (await more.count()) > 0; i++) {
      const count = await map(page).locator("[data-map-mark]").count();
      await more.click();
      await expect.poll(() => map(page).locator("[data-map-mark]").count()).toBeGreaterThan(count);
    }
    await expect(more).toHaveCount(0);
    await expect(map(page).locator("[data-map-mark]")).toHaveCount(80);
    await mark(page, "ask 1").click();
    await expectAtTop(page, "ask 1");
  } finally {
    await server.stop();
  }
});
