import { expect, test } from "@playwright/test";

/**
 * The socket opens before the server says which project it is bound to — by milliseconds on a
 * warm project, by as long as its agent takes to start on a cold one. The composer is remounted
 * when that answer arrives, so whatever it took in before then was erased.
 */
test("NothingIsTypedBeforeTheConversationArrives: the composer waits for the conversation, then keeps and sends what is typed", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let opened = false;
  await page.routeWebSocket(/\/ws(\?|$)/, (socket) => {
    const server = socket.connectToServer();
    opened = true;
    // In order, all of it after the hold: a snapshot is never overtaken by what follows it.
    server.onMessage((message) => void held.then(() => socket.send(message)));
  });

  await page.goto(process.env.PI_E2E_PROGRESS_URL!);
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
  expect(opened).toBe(true);
  const composer = page.locator("textarea");
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveAttribute("placeholder", "connecting…");

  release();
  await expect(composer).toBeEnabled();
  await composer.fill("run the demo");
  await expect(composer).toHaveValue("run the demo");
  await composer.press("Enter");
  await expect(page.getByRole("main").getByText("run the demo", { exact: true })).toBeVisible();
  // The server is tool-progress.spec.ts's too: leave it with the turn over.
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled({ timeout: 15_000 });
});
