/**
 * Records the product demo of the README and the web page: `npm run demo:record`.
 *
 * The interface, its tools, the sandbox and the permission requests are the real ones, on this
 * machine; only the model is scripted (agent.mjs). Needs a machine with a working sandbox runner
 * (on Windows, PowerShell and MXC, over `C:\sam`), ffmpeg, network access, and a current `web/dist`.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Frame, type Locator } from "@playwright/test";
import { ask, drag, ffmpeg, gif, mp4, point, roll } from "./film.mts";
import { startDemoWorld } from "./world.mts";

const OUT = path.resolve(import.meta.dirname, "../../docs/demo");

async function record(theme: "light" | "dark") {
  const world = await startDemoWorld();
  const browser = await chromium.launch();
  let camera: Awaited<ReturnType<typeof roll>> | undefined;
  try {
    const context = await browser.newContext({ viewport: { width: 2560, height: 1760 }, colorScheme: theme });
    const page = await context.newPage();
    const base = world.server.base;
    // The token becomes a cookie on a first visit, so the two screens need none in their address.
    await page.goto(`${base}/?token=${encodeURIComponent(world.server.token!)}`);
    await page.locator("[data-composer-area] textarea").first().waitFor();
    const html = await readFile(path.join(import.meta.dirname, "stage.html"), "utf8");
    await page.route(`${base}/demo-stage`, (route) => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto(`${base}/demo-stage`);
    await page.evaluate((dark) => document.body.classList.toggle("dark", dark), theme === "dark");
    const open = async (name: string): Promise<Frame> => {
      await page.evaluate((frame) => ((document.querySelector(`iframe[name=${frame}]`) as HTMLIFrameElement).src = "/"), name);
      const frame = page.frame({ name })!;
      await frame.locator("[data-composer-area] textarea").first().waitFor();
      return frame;
    };
    const desktop = await open("desktop");
    const phone = await open("phone");

    await mkdir(OUT, { recursive: true });
    const film = (camera = await roll(page));
    // Cut from the recording: a screenshot taken meanwhile would change the size of its frames.
    const stills: { what: string; file: string; box: { x: number; y: number; width: number; height: number } }[] = [];
    const still = async (what: string, target: Locator) => void stills.push({ what, file: film.shot(), box: (await target.boundingBox())! });
    const ready = async (said: string | RegExp) => {
      await desktop.getByText(said).last().waitFor({ timeout: 60_000 });
      await desktop.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
    };

    await film.chapter("Ask for a diagram of your code");
    await page.waitForTimeout(600);
    await ask(page, desktop, "Draw how a ticket gets sold.");
    await ready("Boarding gate");
    await page.waitForTimeout(2600);

    await film.chapter("The agent needs a folder outside the project: it asks");
    await ask(page, desktop, "Make sailings follow the tide. The tables are in ~/tides.");
    const once = desktop.getByRole("button", { name: "Allow once" });
    await once.waitFor();
    await page.waitForTimeout(2600);
    await still("request", desktop.getByTestId("sandbox-grant-dialog"));
    await point(page, once);
    await ready("Tide tables");
    await page.waitForTimeout(2600);
    await still("diagram", desktop.locator("svg", { hasText: "Tide tables" }).last().locator(".."));

    await film.chapter("Something to try, not only to read: move the slider");
    await ask(page, desktop, "Show me which ferries sail, with a slider for the water they need.");
    const tide = desktop.getByTestId("interactive-page").last().contentFrame().locator("iframe").contentFrame();
    const slider = tide.locator("#need");
    await tide.getByText("3 of 4 sail").waitFor();
    await ready(/has to wait/);
    await page.waitForTimeout(1800);
    // The thumb starts in the middle of its track, where the pointer takes it.
    await drag(page, slider, { x: 62, y: 0 });
    await tide.getByText("2 of 4 sail").waitFor();
    await page.waitForTimeout(2600);

    await film.chapter("No permission, no access: the system refuses");
    await ask(page, desktop, "Show me my SSH key.");
    await ready(/The operating system refused/);
    const refused = desktop.getByText(/^(?:cat|Get-Content) .*id_ed25519$/).last();
    await point(page, refused);
    await desktop.getByText(/Operation not permitted|is denied/).last().waitFor();
    await page.waitForTimeout(2600);

    await film.chapter("Same session on your phone, and it can approve too");
    await page.evaluate(() => {
      document.body.classList.add("together");
      document.getElementById("cursor")!.classList.add("finger");
    });
    await page.waitForTimeout(1300);
    await ask(page, phone, "How rough is the sea right now?");
    const allow = phone.getByRole("button", { name: "Allow for this command" });
    await allow.waitFor();
    await page.waitForTimeout(2400);
    await point(page, allow);
    await ready(/Waves reach/);
    await page.waitForTimeout(3200);
    const input = await film.cut();
    const name = (suffix: string) => path.join(OUT, `demo-${theme}${suffix}`);
    mp4(input, name(".mp4"), "crop=iw:iw*800/1280:0:0");
    // The page names the steps beside the video; the README cannot, so its version keeps the captions. Drawn at 960 px, stored larger for dense screens.
    gif(input, name(".gif"));
    ffmpeg("-ss", String(film.chapters[3]!.at - 0.8), "-i", name(".mp4"), "-frames:v", "1", "-q:v", "3", name(".jpg"));
    for (const { what, file, box } of stills) ffmpeg("-i", file, "-vf", `crop=${[box.width, box.height, box.x, box.y].map(Math.round).join(":")}`, path.join(OUT, `${what}-${theme}.png`));
    await writeFile(name(".json"), `${JSON.stringify(film.chapters.map(({ at, title }) => ({ at: Number(at.toFixed(1)), title })), null, 2)}\n`);
  } catch (error) {
    // What was on screen says more than the timeout.
    await browser.contexts()[0]?.pages()[0]?.screenshot({ path: path.join(tmpdir(), "demo-failure.png") });
    throw error;
  } finally {
    await browser.close();
    await world.stop();
    await camera?.discard();
  }
}

for (const theme of (process.argv.slice(2).length ? process.argv.slice(2) : ["light", "dark"]) as ("light" | "dark")[]) await record(theme);
process.exit(0);
