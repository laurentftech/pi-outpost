/** The model list in the running app: a provider with hundreds of models, a turn held open, a phone. */
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const FREE = "many/lab/model-150:free";

/** Answers "done" to a request when `release` is called. */
async function heldModel() {
  const waiting: ServerResponse[] = [];
  const server = createServer((req, res) => {
    req.resume();
    if (req.method !== "POST") return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/event-stream" });
    waiting.push(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const chunk = (delta: unknown, finish: string | null) =>
    `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    waiting,
    release: () => waiting.splice(0).forEach((res) => res.end(`${chunk({ role: "assistant", content: "done" }, null)}${chunk({}, "stop")}data: [DONE]\n\n`)),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function start() {
  const model = await heldModel();
  const root = await makeWorkspace({ "a.md": "alpha\n" });
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  const entry = (id: string) => ({ id, contextWindow: 128_000, maxTokens: 4096 });
  const provider = (models: unknown[]) => ({ baseUrl: model.baseUrl, api: "openai-completions", apiKey: "none", models });
  const many = Array.from({ length: 300 }, (_, i) => entry(`lab/model-${i}${i % 50 === 0 ? ":free" : ""}`));
  await writeFile(path.join(root, ".pi-agent", "models.json"), JSON.stringify({ providers: { few: provider([entry("first")]), many: provider(many) } }));
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "few", defaultModel: "first" }));
  const server = await startServer(root, { terminal: { enabled: false } });
  return { model, url: `${server.base}/?token=${encodeURIComponent(server.token)}`, stop: async () => { await server.stop(); model.close(); } };
}

const trigger = (page: Page) => page.getByRole("button", { name: /^Model: / });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Choose a model" });
const field = (page: Page) => page.getByRole("combobox", { name: "Search models" });
const cells = (page: Page) => dialog(page).locator('[role="gridcell"][aria-label]');

test("SearchFindsAWordAnywhere, KeyboardChoosesAModel, FavoritesComeFirst: across a reload, and through rough handling", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const app = await start();
  try {
    await page.goto(app.url);
    await trigger(page).click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("free MANY");
    await expect(cells(page)).toHaveCount(6);
    // The end of the list is reached by the arrows, and brought into view.
    await field(page).fill("many");
    await page.keyboard.press("ArrowUp");
    await expect(cells(page).last()).toBeInViewport();
    await field(page).fill("150 free");
    await page.keyboard.press("Alt+Enter");
    await expect(page.getByRole("button", { name: `Favorite: ${FREE}` })).toHaveAttribute("aria-pressed", "true");
    const contrastAndRoles = await new AxeBuilder({ page }).include('[aria-label="Choose a model"]').analyze();
    expect(contrastAndRoles.violations).toEqual([]);
    await page.keyboard.press("Enter");
    await expect(trigger(page)).toHaveAccessibleName(`Model: ${FREE}`);
    await expect(trigger(page)).toBeFocused();

    await page.reload();
    await expect(trigger(page)).toHaveAccessibleName(`Model: ${FREE}`);
    await trigger(page).click();
    await expect(cells(page).first()).toHaveAccessibleName(FREE);
    await expect(page.getByRole("gridcell", { name: FREE, exact: true })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);

    // Rough handling: the button and the star hammered, a search left in place.
    for (let i = 0; i < 7; i++) await trigger(page).click({ delay: 0 });
    await expect(dialog(page)).toBeVisible();
    await field(page).fill("nothing has this name");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Alt+Enter");
    await expect(page.getByText("No model matches")).toBeVisible();
    await field(page).fill("150");
    const star = page.getByRole("button", { name: `Favorite: ${FREE}` });
    for (let i = 0; i < 5; i++) await star.click({ delay: 0 });
    await expect(star).toHaveAttribute("aria-pressed", "false");
    // A star takes its row to the top at once; the second click of a double one marks nothing else.
    await field(page).fill("model-15");
    await page.getByRole("button", { name: "Favorite: many/lab/model-151" }).dblclick();
    await expect(cells(page).first()).toHaveAccessibleName("many/lab/model-151");
    await expect(dialog(page).locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect(trigger(page)).toHaveAccessibleName(`Model: ${FREE}`);
    expect(errors).toEqual([]);
  } finally {
    await app.stop();
  }
});

test("ATurnClosesTheList: a turn started from another page, and its end does not reopen it", async ({ page, context }) => {
  const app = await start();
  try {
    await page.goto(app.url);
    const other = await context.newPage();
    await other.goto(app.url);
    const composer = other.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeEnabled();
    await trigger(page).click();
    await expect(dialog(page)).toBeVisible();
    await composer.fill("hello");
    await composer.press("Enter");
    await expect.poll(() => app.model.waiting.length).toBeGreaterThan(0);
    await expect(dialog(page)).toHaveCount(0);
    await expect(trigger(page)).toBeDisabled();
    app.model.release();
    await expect(trigger(page)).toBeEnabled();
    await expect(dialog(page)).toHaveCount(0);
  } finally {
    await app.stop();
  }
});

test("TheListFitsAPhone: within the screen, the field focused only when touched", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const app = await start();
  try {
    await page.goto(app.url);
    await trigger(page).click();
    await expect(cells(page).first()).toBeVisible();
    await expect(field(page)).not.toBeFocused();
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.y + box.height).toBeLessThanOrEqual(667);
    await field(page).fill("150");
    await page.getByRole("gridcell", { name: FREE, exact: true }).click();
    await expect(trigger(page)).toHaveAccessibleName(`Model: ${FREE}`);
    await expect(dialog(page)).toHaveCount(0);
  } finally {
    await app.stop();
  }
});
