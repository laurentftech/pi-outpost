import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/**
 * The HTML export folds the agent's reasoning (conversation-html-export › ReasoningFoldsWithoutScript):
 * exported from the running app, the file opened with no script and no network shows the answer,
 * and the reasoning folded, opening on a click.
 */
const PROVIDER = fileURLToPath(new URL("../server/test/fixtures/reasoning-provider.mjs", import.meta.url));
const MODEL = { provider: "reasoning-test", id: "reasoning-test" };

// openlore: scenario=ReasoningFoldsWithoutScript spec=conversation-html-export
test("ReasoningFoldsWithoutScript: the exported reasoning is folded, names its length, and opens with no script", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const root = await realpath(await makeWorkspace({ "README.md": "# export\n" }));
  const server = await startServer(root, { extensionPaths: [PROVIDER], allowedModels: [MODEL] });
  try {
    await page.goto(`${server.base}/?token=${server.token}`);
    const composer = page.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeVisible({ timeout: 60_000 });
    await page.getByRole("combobox", { name: "Model", exact: true }).selectOption({ label: `${MODEL.provider}/${MODEL.id}` });
    await composer.fill("Which option should I take?");
    await composer.press("Enter");
    await expect(page.getByText("Take the first option.")).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Export as HTML" }).click();
    // Saved under its own name: a file without .html is shown as text, not as a page.
    const done = await download;
    expect(done.suggestedFilename()).toMatch(/\.html$/);
    const file = path.join(await mkdtemp(path.join(tmpdir(), "export-")), done.suggestedFilename());
    await done.saveAs(file);

    const offline = await browser.newContext({ javaScriptEnabled: false, offline: true });
    try {
      const archive = await offline.newPage();
      await archive.goto(pathToFileURL(file).href);
      const reply = archive.locator("article.assistant");
      await expect(reply.getByText("Take the first option.")).toBeVisible();
      const reasoning = reply.locator("details.reasoning");
      await expect(reasoning).toHaveCount(1);
      await expect(reasoning.locator("summary")).toHaveText("reasoning · 15 words");
      expect(await reasoning.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
      await expect(reasoning.getByText(/The first one is simpler/)).toBeHidden();
      await reasoning.locator("summary").click();
      expect(await reasoning.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(true);
      await expect(reasoning.getByText(/The first one is simpler and already tested\./)).toBeVisible();
    } finally {
      await offline.close();
    }
  } finally {
    await server.stop();
  }
});
