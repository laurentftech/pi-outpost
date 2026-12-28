/**
 * A binary file opened from the tree goes to its associated application (`open-binary-files`), in
 * the running app. The system's launcher is replaced on PATH, so no window opens: nativeLauncher.mjs.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { realpath, rm, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";
import { fakeLauncher } from "../server/test/nativeLauncher.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/scripted-tools-provider.mjs", import.meta.url));
const row = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();
let root: string;
let launcher: Awaited<ReturnType<typeof fakeLauncher>>;
let server: Awaited<ReturnType<typeof startServer>>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  root = await realpath(await makeWorkspace({ "notes.txt": "plain words\n" }));
  for (const [name, start] of [["part.dwg", "AC1032"], ["plan.vsd", "PK"], ["tool.exe", "MZ"]]) await writeFile(path.join(root, name), Buffer.concat([Buffer.from(start), Buffer.alloc(64)]));
  launcher = await fakeLauncher();
  server = await startServer(root, { extensionPaths: [provider], allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }] }, { env: launcher.env });
});
test.afterAll(async () => {
  await server?.stop();
});

test("a binary opens in its application and the file on screen stays; a program is not started; then bursts and a file deleted underneath", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
  await page.getByTitle("Show files").click();
  await row(page, "notes.txt").dblclick();
  await expect(page.getByText("plain words")).toBeVisible();

  await row(page, "part.dwg").dblclick();
  if (process.platform !== "win32") await expect.poll(launcher.opened).toEqual([path.join(root, "part.dwg")]);
  await expect(page.getByText("plain words")).toBeVisible();
  await expect(page.getByText(/Binary file|loading…/)).toHaveCount(0);

  await row(page, "tool.exe").dblclick();
  await expect(page.getByText(/This file is a program/)).toBeVisible();

  // Break it: several binaries at once, then a text before they have answered.
  for (let i = 0; i < 4; i++) for (const name of ["part.dwg", "plan.vsd"]) await row(page, name).dblclick();
  await row(page, "notes.txt").dblclick();
  await expect(page.getByText("plain words")).toBeVisible();
  await expect(page.getByRole("tab", { name: /part\.dwg|plan\.vsd/ })).toHaveCount(0);

  // Deleted between the listing and the gesture: whichever wins, the reader is told or the row is gone.
  await rm(path.join(root, "plan.vsd"));
  await row(page, "plan.vsd").dblclick({ timeout: 1_000 }).catch(() => {});
  await expect(page.getByTitle("connected")).toBeVisible();
  await row(page, "notes.txt").dblclick();
  await expect(page.getByText("plain words")).toBeVisible();
  if (process.platform !== "win32") expect((await launcher.opened())!.filter((file) => file.endsWith("tool.exe"))).toEqual([]);
  expect(errors).toEqual([]);
});
