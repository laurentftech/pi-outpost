/**
 * The pictures of the README and the web page that the recording does not give: a draw.io diagram
 * and a BPMN process being touched up, and a schedule, each in the file viewer.
 * `npm run demo:pictures [-- drawio|bpmn|plan …]` takes them all, or those named. It needs a current
 * `web/dist`, and runs on Windows too.
 */
import path from "node:path";
import { chromium } from "@playwright/test";
import { startDemoWorld } from "./world.mts";

const OUT = path.resolve(import.meta.dirname, "../../docs/demo");

const wanted = process.argv.slice(2);
const takes = (name: string) => wanted.length === 0 || wanted.includes(name);

const world = await startDemoWorld();
const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, colorScheme: theme });
    const open = async (directory: string, file: string) => {
      const page = await context.newPage();
      await page.goto(`${world.server.base}/?token=${encodeURIComponent(world.server.token!)}`);
      await page.locator("[data-composer-area] textarea").first().waitFor();
      const folder = page.getByText(directory, { exact: true });
      if (!(await folder.isVisible())) await page.getByTitle("Show files").click();
      await folder.click();
      await page.getByText(file, { exact: true }).dblclick();
      return page;
    };
    // The file viewer alone: from the right of the file list to the bottom of the document.
    const picture = async (page: Awaited<ReturnType<typeof open>>, name: string) => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(OUT, `${name}-${theme}.png`), clip: { x: 288, y: 45, width: 912, height: 602 } });
      await page.close();
    };

    if (takes("drawio")) {
      const diagram = await open("diagrams", "quay.drawio");
      const viewer = diagram.getByTestId("drawio-block-viewer");
      await viewer.getByRole("button", { name: "✎ touch up" }).click();
      const drawing = viewer.getByTestId("drawio-frame").contentFrame();
      await drawing.locator("[tabindex='-1']").first().waitFor({ state: "attached" });
      await drawing.getByText("Ticket server", { exact: true }).first().click();
      await picture(diagram, "drawio");
    }

    if (takes("bpmn")) {
      const process = await open("diagrams", "refund.bpmn");
      const viewer = process.getByTestId("bpmn-block-viewer");
      await viewer.getByRole("button", { name: "✎ touch up" }).click();
      await viewer.locator(".djs-palette").waitFor();
      await viewer.locator('[data-element-id="Move"] .djs-hit').first().click();
      await viewer.locator('.djs-context-pad [data-action="replace"]').waitFor();
      await picture(process, "bpmn");
    }

    if (takes("plan")) {
      const plan = await open("plans", "season.json");
      await plan.getByTestId("timeline-body").waitFor();
      await picture(plan, "plan");
    }
    await context.close();
  }
} finally {
  await browser.close();
  await world.stop();
}
process.exit(0);
