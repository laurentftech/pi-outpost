/**
 * Records the requirements demo of the web page and the README: `npm run demo:requirements [-- <directory> [light|dark]]`,
 * into docs/demo and in both themes unless told otherwise.
 *
 * Notes in free text become requirements in a structured table, each with its quote and linked to a
 * step of a BPMN process, which is then corrected by hand. Everything is real but the model
 * (requirements-agent.mjs). It needs what engineering.mts does.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { ask, desktop, ffmpeg, gif, mp4, point, roll, square } from "./film.mts";
import { startDemoWorld } from "./world.mts";

const [directory = path.join(import.meta.dirname, "../../docs/demo"), only] = process.argv.slice(2);
if (only !== undefined && only !== "light" && only !== "dark") throw new Error("usage: npm run demo:requirements [-- <directory> [light|dark]]");
await mkdir(directory, { recursive: true });

const NOTES = `# Purchasing meeting, 12 December

Anyone can ask for a purchase, with a quote attached. The manager says yes or no to each one.

Above 1,000 euros, finance has to agree as well.

Once it is approved, we order within two days.

Nobody pays an invoice before the delivery has been checked.
`;

async function record(theme: "light" | "dark") {
  const world = await startDemoWorld({
    name: "purchasing",
    agent: "requirements-agent.mjs",
    commit: "Notes of the purchasing meeting",
    files: { "README.md": "# Purchasing\n\nNotes, requirements and processes of the purchasing team.\n", "notes/purchasing-meeting.md": NOTES },
    outside: {},
  });
  const browser = await chromium.launch();
  let camera: Awaited<ReturnType<typeof roll>> | undefined;
  try {
    const { page, app } = await desktop(browser, world, theme);
    // Open before the film starts: the notes are what it starts from.
    const folder = app.getByText("notes", { exact: true });
    if (!(await folder.isVisible())) await app.getByTitle("Show files").click();
    await folder.click();
    await app.getByText("purchasing-meeting.md", { exact: true }).dblclick();
    await app.getByText(/Nobody pays an invoice/).waitFor();
    await square(page);

    const film = (camera = await roll(page));
    await film.chapter("Notes from a meeting, in free text");
    await page.waitForTimeout(4500);

    await film.chapter("The agent writes the requirements, and a BPMN process");
    await ask(page, app, "Turn these notes into requirements and a BPMN process.");
    await point(page, app.getByRole("button", { name: /^conversation/ }));
    await app.getByText(/needs your answer/).last().waitFor({ timeout: 60_000 });
    await app.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(4500);

    await film.chapter("Each requirement quotes the notes and leads to its step");
    const row = app.getByRole("row", { name: /REQ-5/ }).last();
    await point(page, row.getByTestId("structured-enrichment").locator("summary"));
    await page.waitForTimeout(3200);
    await point(page, row.getByRole("button", { name: "processes/purchasing.bpmn#Check" }));
    const viewer = app.getByTestId("file-bpmn");
    const step = viewer.locator('[data-element-id="Check"] .djs-hit').first();
    await step.waitFor({ state: "attached" });
    // Its requirement is there to read, before anything is edited.
    await viewer.getByTestId("bpmn-inspector").getByText(/REQ-5:/).waitFor();
    await page.waitForTimeout(4500);

    await film.chapter("A person checks: you correct the process yourself");
    await point(page, viewer.getByRole("button", { name: "✎ touch up" }));
    await viewer.locator(".djs-palette").waitFor();
    await page.waitForTimeout(500);
    // The step being read is already selected.
    await page.waitForTimeout(700);
    await point(page, viewer.locator('.djs-context-pad [data-action="replace"]'));
    await page.waitForTimeout(800);
    await point(page, viewer.locator(".djs-popup").getByText("User task", { exact: true }));
    await page.waitForTimeout(1500);
    await point(page, viewer.getByRole("button", { name: "✓ save" }));
    await viewer.getByText("touching up").waitFor();
    await page.waitForTimeout(3500);

    const input = await film.cut();
    const name = (suffix: string) => path.join(directory, `demo-requirements-${theme}${suffix}`);
    mp4(input, name(".mp4"), "crop=iw:iw*800/1280:0:0");
    // The page names the steps beside the video; the README cannot, so its version keeps the captions.
    gif(input, name(".gif"), 1280);
    // The table is on screen just before the third chapter.
    ffmpeg("-ss", String(film.chapters[2]!.at - 0.5), "-i", name(".mp4"), "-frames:v", "1", "-q:v", "3", name(".jpg"));
    await writeFile(name(".json"), `${JSON.stringify(film.chapters.map(({ at, title }) => ({ at: Number(at.toFixed(1)), title })), null, 2)}\n`);
  } catch (error) {
    // What was on screen says more than the timeout.
    await browser.contexts()[0]?.pages()[0]?.screenshot({ path: path.join(directory, "failure.png") });
    throw error;
  } finally {
    await browser.close();
    await world.stop();
    await camera?.discard();
  }
}

for (const theme of only === undefined ? (["light", "dark"] as const) : [only as "light" | "dark"]) await record(theme);
process.exit(0);
