import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/**
 * Settings' tool list, with a global MCP server that connects after the page has its snapshot
 * (agent › ToolsThatArriveLateAreListed). The server connects when its gate file exists.
 */
const MCP_SERVER = fileURLToPath(new URL("../server/test/fixtures/gated-mcp-server.cjs", import.meta.url));
const ZEBRA = "mcp__probe__zebra_lookup";
const remove = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

async function start() {
  const root = await realpath(await makeWorkspace({ "README.md": "# alpha\n" }));
  const beta = await realpath(await makeWorkspace({ "README.md": "# beta\n" }));
  const outside = await mkdtemp(path.join(tmpdir(), "mcp-tool-list-e2e-"));
  const gate = path.join(outside, "gate");
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  const probe = { command: process.execPath, args: [MCP_SERVER, gate], exposure: "deferred" };
  await writeFile(path.join(root, ".pi-agent", "mcp.json"), JSON.stringify({ mcpServers: { probe } }));
  const server = await startServer(root, { openProjects: [beta] }, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
  return {
    server,
    open: () => writeFile(gate, ""),
    shut: () => remove(gate),
    stop: async () => {
      await server.stop();
      await remove(beta);
      await remove(outside);
    },
    beta,
  };
}

async function openToolList(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const list = page.getByTestId("tools-loaded");
  await list.locator("summary").click();
  await expect(list.getByText("read", { exact: true })).toBeVisible();
  return list;
}

// openlore: scenario=ToolsThatArriveLateAreListed spec=agent
test("ToolsThatArriveLateAreListed: an open tool list gains the MCP tools as their server connects, with no reload", async ({ page }) => {
  test.setTimeout(120_000);
  const app = await start();
  try {
    await page.goto(`${app.server.base}/?token=${app.server.token}`);
    const list = await openToolList(page);
    await expect(list.getByText(ZEBRA)).toHaveCount(0);
    await app.open();
    await expect(list.getByText(ZEBRA)).toBeVisible();
    await expect(list, "the list the user opened stays open").toHaveAttribute("open", "");
  } finally {
    await app.stop();
  }
});

test("monkey: projects switched back and forth while MCP connects end with the shown project's tools", async ({ page }) => {
  test.setTimeout(120_000);
  const app = await start();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(`${app.server.base}/?token=${app.server.token}`);
    const selector = page.getByTitle(/^Project:/);
    await expect(selector).toBeVisible({ timeout: 60_000 });
    const choose = async (name: string) => {
      await selector.click();
      await page.getByRole("menuitem").filter({ hasText: name }).first().click();
    };
    const [alpha, beta] = [path.basename(app.server.root), path.basename(app.beta)];
    // Faster than beta's session can start, with its MCP server still shut.
    for (const name of [beta, alpha, beta, alpha, beta]) await choose(name);
    await expect(selector).toHaveAttribute("title", new RegExp(`^Project: ${beta}`), { timeout: 60_000 });
    const list = await openToolList(page);
    await app.open();
    await expect(list.getByText(ZEBRA)).toBeVisible({ timeout: 60_000 });
    expect(errors).toEqual([]);
  } finally {
    await app.stop();
  }
});
