/**
 * Earlier contents of a file, in the running app (openspec: file-versions): a rewrite by the agent
 * undone, what a script overwrote found again, then rough handling.
 */
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/scripted-tools-provider.mjs", import.meta.url));
const row = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();
const dialog = (page: Page) => page.getByTestId("file-versions");
let root: string;
let agentDir: string;
let server: Awaited<ReturnType<typeof startServer>>;
const read = (name: string) => readFile(path.join(root, name), "utf8");

test.beforeAll(async () => {
  test.setTimeout(60_000);
  root = await realpath(await makeWorkspace({ "report.md": "the first words\n", "opened.txt": "kept from the script\n" }));
  await writeFile(path.join(root, "note.docx"), Buffer.from([0x50, 0x4b, 3, 4, 0, 255]));
  agentDir = await realpath(await mkdtemp(path.join(tmpdir(), "versions-agent-")));
  server = await startServer(root, { agentDir, sandbox: false, extensionPaths: [provider], allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }] });
});
test.afterAll(async () => {
  await server?.stop();
  await rm(agentDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {});
});

async function run(page: Page, ...steps: { tool: string; args: unknown }[]) {
  const composer = page.getByRole("textbox", { name: /message/i }).first();
  await composer.fill(`STEPS:${JSON.stringify(steps)}`);
  await composer.press("Enter");
}

test("a rewrite is compared and undone, a script's too; then double clicks, a conflict and a deleted file", async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.base}/?token=${encodeURIComponent(server.token!)}`);
  await page.getByTitle("Show files").click();
  await row(page, "opened.txt").dblclick();
  await expect(page.getByText("kept from the script")).toBeVisible();

  await run(page, { tool: "write", args: { path: "report.md", content: "rewritten\n" } }, { tool: "write", args: { path: "note.docx", content: "x" } }, { tool: "bash", args: { command: "printf overwritten > opened.txt" } });
  await expect.poll(() => read("opened.txt")).toBe("overwritten");

  // From the viewer: what the script overwrote.
  await page.getByRole("button", { name: "↶ versions" }).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await expect(dialog(page)).toContainText("before the agent ran a command (bash)");
  await dialog(page).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(dialog(page).getByRole("status")).toBeVisible();
  expect(await read("opened.txt")).toBe("kept from the script\n");
  await dialog(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("kept from the script")).toBeVisible();

  // From the tree: compared, downloaded, restored.
  const menu = async (name: string) => {
    await row(page, name).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Versions…/ }).click();
  };
  await menu("report.md");
  await dialog(page).getByRole("button", { name: "Compare" }).click();
  await expect(page.getByTestId("version-comparison")).toContainText("the first words");
  await expect(page.getByTestId("version-comparison")).toContainText("rewritten");
  const downloading = page.waitForEvent("download");
  await dialog(page).getByRole("link", { name: "Download" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^report \(.+ UTC\)\.md$/);
  expect(await readFile(await download.path(), "utf8")).toBe("the first words\n");

  // Changed on disk since the list was shown: refused, then done on the user's word.
  await writeFile(path.join(root, "report.md"), "by another program\n");
  await dialog(page).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("The file changed since this list was shown.");
  expect(await read("report.md")).toBe("by another program\n");
  await dialog(page).getByRole("button", { name: "Restore anyway" }).dblclick();
  await expect(dialog(page).getByRole("status")).toBeVisible();
  expect(await read("report.md")).toBe("the first words\n");

  // Hammered: restores and comparisons without waiting, the file deleted underneath.
  for (let i = 0; i < 6; i++) await dialog(page).getByRole("button", { name: i % 2 ? "Compare" : "Restore", exact: true }).first().click({ force: true, timeout: 1_000 }).catch(() => {});
  await expect(dialog(page).getByRole("button", { name: "Close" })).toBeEnabled();
  await rm(path.join(root, "report.md"));
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  // A document that is not text says so and is still restored whole.
  await menu("note.docx");
  await dialog(page).getByRole("button", { name: "Compare" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Not a text file");
  await dialog(page).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(dialog(page).getByRole("status")).toBeVisible();
  expect([...(await readFile(path.join(root, "note.docx")))]).toEqual([0x50, 0x4b, 3, 4, 0, 255]);
  page.once("dialog", (confirm) => void confirm.accept());
  await dialog(page).getByRole("button", { name: "Erase all…" }).click();
  await expect(dialog(page)).toContainText("No earlier content is kept");
  await page.keyboard.press("Escape");

  // Opened and closed in a hurry, then the app still answers.
  for (let i = 0; i < 5; i++) {
    await page.getByRole("button", { name: "↶ versions" }).click();
    await page.keyboard.press("Escape");
  }
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTitle("connected")).toBeVisible();
  expect(errors).toEqual([]);
});
