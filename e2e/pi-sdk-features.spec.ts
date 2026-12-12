import { mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/**
 * What the Pi SDK reports and the interface now shows: a problem Pi found building the session, what
 * an extension's dialog waits for, and the cost of /btw questions in the session's total.
 */
const fixture = (name: string) => fileURLToPath(new URL(`../server/test/fixtures/${name}`, import.meta.url));
const BTW = { provider: "btw-test", id: "btw-test" };

async function open(page: Page, server: { base: string; token?: string }) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${server.base}/?token=${server.token}`);
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible({ timeout: 60_000 });
  return errors;
}

async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: /message pi/i });
  await composer.fill(text);
  // A command alone opens the suggestions, and an Enter then takes the suggestion rather than
  // sending: as a user does, Enter again sends it. Whether the first Enter lands before or after
  // the suggestions appear is a race, so press until it is sent — the composer empty, or gone
  // behind the dialog the command opened — and never on an empty composer, which sends nothing.
  const pending = async () => (await composer.isVisible()) && (await composer.inputValue()) !== "";
  await expect(async () => {
    if (await pending()) await composer.press("Enter");
    await expect.poll(pending, { timeout: 1_000 }).toBe(false);
  }).toPass({ timeout: 15_000 });
}

// openlore: scenario=PiProblemsAreShown spec=extension-startup
test("PiProblemsAreShown: an invalid models.json is said in the page, and again after a reload", async ({ page }) => {
  test.setTimeout(120_000);
  const root = await realpath(await makeWorkspace({ "README.md": "# diagnostics\n" }));
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(path.join(root, ".pi-agent", "models.json"), JSON.stringify({ providers: { local: { baseUrl: "http://127.0.0.1:1", api: "openai-completions", models: [{ id: "m", contextWindow: "32000" }] } } }));
  const server = await startServer(root, {}, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
  try {
    const errors = await open(page, server);
    await expect(page.getByText(/^pi: .*models\.json/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/^pi: .*models\.json/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/^pi: .*models\.json/), "told once, not once per connection").toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    await server.stop();
  }
});

// openlore: scenario=ADialogSaysWhatItWaitsFor spec=components
test("ADialogSaysWhatItWaitsFor: a permission is named above the question, and the answer reaches the extension", async ({ page }) => {
  test.setTimeout(120_000);
  const root = await realpath(await makeWorkspace({ "README.md": "# dialog\n" }));
  const server = await startServer(root, { extensionPaths: [fixture("dialog-kind-extension.mjs")] }, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
  try {
    const errors = await open(page, server);
    await send(page, "/ask-permission");
    const dialog = page.getByRole("region", { name: "Run the deploy script?" });
    await expect(dialog.getByTestId("dialog-kind")).toHaveText("Permission requested");
    await dialog.getByRole("button", { name: "Yes" }).click();
    await expect(page.getByText("answered: true")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await server.stop();
  }
});

// openlore: scenario=SideQuestionsAreCounted spec=session-usage
test("SideQuestionsAreCounted: /btw questions add to the session's usage, survive a reload, and a new session starts at zero", async ({ page }) => {
  test.setTimeout(150_000);
  const root = await realpath(await makeWorkspace({ "notes.md": "We decided to ship on Friday.\n" }));
  const server = await startServer(root, { extensionPaths: [fixture("btw-provider.mjs")], allowedModels: [BTW] });
  try {
    const errors = await open(page, server);
    await page.getByRole("combobox", { name: "Model", exact: true }).selectOption({ label: `${BTW.provider}/${BTW.id}` });
    const usage = page.getByTitle(/\/btw question/);
    await expect(usage).toHaveCount(0);

    await send(page, "/btw what did we decide?");
    await expect(page.getByText("Side answer to: what did we decide?")).toBeVisible();
    await expect(usage).toHaveAttribute("title", /1 \/btw question\b/);
    await expect(usage).toContainText("150 tok");
    await expect(usage).toContainText("$0.0021");

    // Monkey: two questions sent back to back, then a reload; only answered ones are counted.
    await send(page, "/btw and when?");
    await send(page, "/btw and who?");
    await expect(page.getByText("Side answer to: and who?")).toBeVisible();
    await expect(usage).toHaveAttribute("title", /\b[23] \/btw questions/);
    const counted = (await usage.getAttribute("title"))?.match(/(\d) \/btw questions/)?.[1];
    await page.reload();
    await expect(page.getByTitle(/\/btw question/)).toHaveAttribute("title", new RegExp(`\\b${counted} /btw questions`), { timeout: 60_000 });

    await page.getByRole("button", { name: "New session", exact: true }).click();
    await expect(page.getByTitle(/\/btw question/)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await server.stop();
  }
});
