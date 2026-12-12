import path from "node:path";
import { rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

test("a status and a widget an extension set once are still there after a reload, and go with their session", async ({ page }) => {
  const root = await makeWorkspace({
    "once.ts": `export default pi => {
      pi.registerCommand("show", { handler: async (_args, ctx) => {
        ctx.ui.setStatus("router", "Routed to backup");
        ctx.ui.setWidget("jobs", ["Two jobs waiting"]);
      }});
    };`,
  });
  // A model, so the composer is offered: the setup screen replaces it otherwise.
  const server = await startServer(root, { noExtensions: false, extensionPaths: [path.join(root, "once.ts")] }, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
  try {
    await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
    const composer = page.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeEnabled();
    await composer.fill("/show");
    await composer.press("Escape");
    await composer.press("Enter");
    await expect(page.getByText("Routed to backup").first()).toBeVisible();

    await page.reload();
    await expect(composer).toBeEnabled();
    await expect(page.getByText("Routed to backup").first()).toBeVisible();
    await expect(page.getByText("Two jobs waiting")).toBeVisible();

    await page.getByRole("button", { name: /new session/i }).first().click();
    await expect(page.getByText("Routed to backup")).toHaveCount(0);
    await expect(page.getByText("Two jobs waiting")).toHaveCount(0);
  } finally {
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
