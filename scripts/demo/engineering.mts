/**
 * Records the engineering demo, to share at work: `npm run demo:engineering [-- <directory> [light|dark]]`,
 * into docs/demo unless told otherwise.
 *
 * With no phone: a draw.io diagram drawn from requirements, touched up by hand, and what the
 * sandbox asks or refuses. As in record.mts everything is real but the model, and the needs are the same
 * except the network: the only connection attempted is refused.
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { ask, drag, gif, mp4, point, roll } from "./film.mts";
import { startDemoWorld } from "./world.mts";

const [directory = path.join(import.meta.dirname, "../../docs/demo"), theme = "light"] = process.argv.slice(2);
if (theme !== "light" && theme !== "dark") throw new Error("usage: npm run demo:engineering [-- <directory> [light|dark]]");
await mkdir(directory, { recursive: true });

const world = await startDemoWorld({
  name: "battery-cooling",
  agent: "engineering-agent.mjs",
  commit: "Cooling requirements",
  files: {
    "README.md": "# Battery cooling\n\nRequirements and diagrams of the cooling loop.\n",
    "requirements.csv": "id,requirement,component\nREQ-001,Keep the cells between 15 and 35 °C,Cold plate\nREQ-002,Reject 6 kW,Radiator\nREQ-003,Deliver a flow of 12 L/min,Pump\nREQ-004,Measure the temperature every 100 ms,Sensor\nREQ-005,Keep the flow after the loss of a pump,\n",
  },
  outside: {
    "suppliers/pump-PX40.csv": "reference,flow_l_min,voltage_v\nPX-40,12,24\n",
    "other-client/contract.txt": "Fictitious file.\n",
  },
});
const browser = await chromium.launch();
let camera: Awaited<ReturnType<typeof roll>> | undefined;
try {
  const context = await browser.newContext({ viewport: { width: 2560, height: 1760 }, colorScheme: theme, locale: "en-GB" });
  const page = await context.newPage();
  const base = world.server.base;
  // The token becomes a cookie on a first visit, so the stage needs none in its address.
  await page.goto(`${base}/?token=${encodeURIComponent(world.server.token!)}`);
  await page.locator("[data-composer-area] textarea").first().waitFor();
  const html = await readFile(path.join(import.meta.dirname, "stage.html"), "utf8");
  await page.route(`${base}/demo-stage`, (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`${base}/demo-stage`);
  await page.evaluate((dark) => {
    document.getElementById("phone")!.remove();
    document.body.classList.toggle("dark", dark);
    (document.querySelector("iframe[name=desktop]") as HTMLIFrameElement).src = "/";
  }, theme === "dark");
  const app = page.frame({ name: "desktop" })!;
  await app.locator("[data-composer-area] textarea").first().waitFor();
  const ready = async (said: string | RegExp) => {
    await app.getByText(said).last().waitFor({ timeout: 60_000 });
    await app.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
  };
  const drawn = (label: string) => app.getByTestId("drawio-block-reply").last().getByTestId("drawio-frame").contentFrame().getByText(label).first().waitFor({ timeout: 60_000 });

  // The composer takes the focus as the application opens, which may scroll the stage to it.
  await app.getByText("shell confined").first().waitFor({ timeout: 60_000 });
  await page.evaluate(() => {
    for (const element of [document.documentElement, document.body, document.getElementById("desktop")!]) element.scrollTop = 0;
  });
  await page.waitForTimeout(500);
  const film = (camera = await roll(page));
  await film.chapter("From requirements to a diagram");
  await page.waitForTimeout(600);
  await ask(page, app, "Draw the cooling loop from requirements.csv.");
  await ready(/flow stops if it fails/);
  await drawn("Radiator");
  await page.waitForTimeout(4000);

  await film.chapter("A folder outside the project: the agent has to ask");
  await ask(page, app, "Add a backup pump. Its data sheet is in ~/suppliers.");
  const once = app.getByRole("button", { name: "Allow once" });
  await once.waitFor();
  await page.waitForTimeout(3000);
  await point(page, once);
  await ready(/The PX-40 delivers/);
  await drawn("Backup pump");
  await page.waitForTimeout(3500);

  await film.chapter("You can still edit the diagram by hand");
  await point(page, app.getByTestId("drawio-block-reply").last().getByRole("button", { name: "Show diagram at full size" }));
  const full = app.getByTestId("drawio-enlarged");
  const drawing = full.getByTestId("drawio-frame").contentFrame();
  await drawing.getByText("Expansion tank").first().waitFor();
  await page.waitForTimeout(800);
  await point(page, full.getByRole("button", { name: "✎ touch up" }));
  await drawing.locator("[tabindex='-1']").first().waitFor({ state: "attached" });
  await page.waitForTimeout(500);
  await drag(page, drawing.getByText("Expansion tank").first(), { x: 150, y: 0 });
  await page.waitForTimeout(900);
  await point(page, full.getByRole("button", { name: "✓ save" }));
  await page.waitForTimeout(1200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await full.waitFor({ state: "detached" });
  await page.waitForTimeout(800);

  await film.chapter("No permission, no access: the system refuses");
  await ask(page, app, "Summarise ~/other-client/contract.txt.");
  await ready(/The operating system refused/);
  await point(page, app.getByText(/^(?:cat|Get-Content) .*contract\.txt$/).last());
  await app.getByText(/Operation not permitted|is denied/).last().waitFor();
  await page.waitForTimeout(2800);

  await film.chapter("Nothing goes out to the network unless you allow it");
  await ask(page, app, "Convert the diagram to PDF.");
  const refuse = app.getByRole("button", { name: "Refuse", exact: true });
  await refuse.waitFor();
  await page.waitForTimeout(3200);
  await point(page, refuse);
  await ready(/never left your computer/);
  await point(page, app.getByText(/^curl(?:\.exe)? /).last());
  await page.waitForTimeout(3500);

  const input = await film.cut();
  mp4(input, path.join(directory, `demo-engineering-${theme}.mp4`));
  gif(input, path.join(directory, `demo-engineering-${theme}.gif`), 1280);
  console.log(film.chapters.map(({ at, title }) => `${at.toFixed(1)} s  ${title}`).join("\n"));
} catch (error) {
  // What was on screen says more than the timeout.
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: path.join(directory, "failure.png") });
  throw error;
} finally {
  await browser.close();
  await world.stop();
  await camera?.discard();
}
process.exit(0);
