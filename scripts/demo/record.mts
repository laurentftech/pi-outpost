/**
 * Records the product demo of the README and the web page: `npm run demo:record`.
 *
 * The interface, its tools, the sandbox and the permission requests are the real ones, on this
 * machine; only the model is scripted (agent.mjs). Needs a Mac or Linux with a working sandbox
 * runner, ffmpeg, network access, and a current `web/dist`.
 */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Frame, type Locator, type Page } from "@playwright/test";
import { startDemoWorld } from "./world.mts";

const OUT = path.resolve(import.meta.dirname, "../../docs/demo");
const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });

/** Moves the drawn pointer at a hand's pace, presses, then clicks for real. */
async function point(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  // The stage is drawn at twice its size.
  const to = { x: (box.x + Math.min(box.width / 2, 240)) / 2, y: (box.y + box.height / 2) / 2 };
  await page.evaluate(async ({ x, y }) => {
    const cursor = document.getElementById("cursor")!;
    const now = new DOMMatrix(getComputedStyle(cursor).transform);
    const move = cursor.animate([{ transform: `translate(${now.e}px, ${now.f}px)` }, { transform: `translate(${x}px, ${y}px)` }], { duration: 650, easing: "ease-in-out" });
    await move.finished;
    cursor.style.transform = `translate(${x}px, ${y}px)`;
    cursor.classList.add("press");
    setTimeout(() => cursor.classList.remove("press"), 180);
  }, to);
  await target.click();
}

async function record(theme: "light" | "dark") {
  const world = await startDemoWorld();
  const browser = await chromium.launch();
  const frames = await mkdtemp(path.join(tmpdir(), "pi-outpost-frames-"));
  try {
    const context = await browser.newContext({ viewport: { width: 2560, height: 1760 }, colorScheme: theme });
    const page = await context.newPage();
    const base = world.server.base;
    // The token becomes a cookie on a first visit, so the two screens need none in their address.
    await page.goto(`${base}/?token=${encodeURIComponent(world.server.token!)}`);
    await page.locator("[data-composer-area] textarea").first().waitFor();
    const html = await readFile(path.join(import.meta.dirname, "stage.html"), "utf8");
    await page.route(`${base}/demo-stage`, (route) => route.fulfill({ contentType: "text/html", body: html }));
    await page.route(`${base}/demo-font`, (route) => route.fulfill({ contentType: "font/woff2", path: path.join(OUT, "../fonts/Overpass.woff2") }));
    await page.goto(`${base}/demo-stage`);
    await page.evaluate(() => document.fonts.load("700 26px Overpass"));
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
    const shots: { file: string; at: number }[] = [];
    const writes: Promise<void>[] = [];
    const client = await context.newCDPSession(page);
    client.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const file = path.join(frames, `${String(shots.length).padStart(5, "0")}.jpg`);
      shots.push({ file, at: metadata.timestamp! });
      writes.push(writeFile(file, Buffer.from(data, "base64")));
      void client.send("Page.screencastFrameAck", { sessionId });
    });
    await client.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 2560, maxHeight: 1760 });

    const chapters: { at: number; title: string }[] = [];
    const started = Date.now() / 1000;
    const chapter = async (title: string) => {
      chapters.push({ at: Date.now() / 1000 - started, title });
      await page.evaluate((text) => (document.getElementById("caption")!.textContent = text), title);
    };
    // Cut from the recording: a screenshot taken meanwhile would change the size of its frames.
    const stills: { what: string; file: string; box: { x: number; y: number; width: number; height: number } }[] = [];
    const still = async (what: string, target: Locator) => void stills.push({ what, file: shots.at(-1)!.file, box: (await target.boundingBox())! });
    const ask = async (frame: Frame, text: string) => {
      const composer = frame.locator("[data-composer-area] textarea").first();
      await point(page, composer);
      await composer.pressSequentially(text, { delay: 32 });
      await page.waitForTimeout(250);
      await frame.getByRole("button", { name: "Send message" }).click();
    };
    const ready = async (said: string | RegExp) => {
      await desktop.getByText(said).last().waitFor({ timeout: 60_000 });
      await desktop.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
    };

    await chapter("Ask for a diagram of your code");
    await page.waitForTimeout(600);
    await ask(desktop, "Draw how a ticket gets sold.");
    await ready("Boarding gate");
    await page.waitForTimeout(2600);

    await chapter("The agent needs a folder outside the project: it asks");
    await ask(desktop, "Make sailings follow the tide. The tables are in ~/tides.");
    const once = desktop.getByRole("button", { name: "Allow once" });
    await once.waitFor();
    await page.waitForTimeout(2600);
    await still("request", desktop.getByTestId("sandbox-grant-dialog"));
    await point(page, once);
    await ready("Tide tables");
    await page.waitForTimeout(2600);
    await still("diagram", desktop.locator("svg", { hasText: "Tide tables" }).last().locator(".."));

    await chapter("No permission, no access: the system refuses");
    await ask(desktop, "What is in my ~/.ssh folder?");
    await ready(/The operating system refused/);
    const refused = desktop.getByText(/^ls .*\.ssh$/).last();
    await point(page, refused);
    await desktop.getByText(/Operation not permitted/).last().waitFor();
    await page.waitForTimeout(2600);

    await chapter("Same session on your phone, and it can approve too");
    await page.evaluate(() => {
      document.body.classList.add("together");
      document.getElementById("cursor")!.classList.add("finger");
    });
    await page.waitForTimeout(1300);
    await ask(phone, "How rough is the sea right now?");
    const allow = phone.getByRole("button", { name: "Allow for this command" });
    await allow.waitFor();
    await page.waitForTimeout(2400);
    await point(page, allow);
    await ready(/Waves reach/);
    await page.waitForTimeout(3200);
    const ended = Date.now() / 1000;
    await client.send("Page.stopScreencast");
    await Promise.all(writes);

    // Chromium sends a frame when something changes: each one lasts until the next.
    const kept = shots.filter(({ at }, index) => (shots[index + 1]?.at ?? ended) > started && at < ended);
    const list = kept.map(({ file, at }, index) => `file '${file}'\nduration ${Math.max(0.001, (kept[index + 1]?.at ?? ended) - Math.max(at, started)).toFixed(4)}`);
    const concat = path.join(frames, "list.txt");
    await writeFile(concat, `${list.join("\n")}\nfile '${kept.at(-1)!.file}'\n`);
    const input = ["-f", "concat", "-safe", "0", "-i", concat];
    const name = (suffix: string) => path.join(OUT, `demo-${theme}${suffix}`);
    ffmpeg(...input, "-vf", "crop=iw:iw*800/1280:0:0,fps=30,scale=1600:-2:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "veryslow", "-tune", "animation", "-crf", "25", "-g", "30", "-movflags", "+faststart", name(".mp4"));
    // The page names the steps beside the video; the README cannot, so its version keeps the captions. Drawn at 960 px, stored larger for dense screens.
    ffmpeg(...input, "-vf", "fps=10,scale=1680:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", name(".gif"));
    ffmpeg("-ss", String(chapters[2]!.at - 0.8), "-i", name(".mp4"), "-frames:v", "1", "-q:v", "3", name(".jpg"));
    for (const { what, file, box } of stills) ffmpeg("-i", file, "-vf", `crop=${[box.width, box.height, box.x, box.y].map(Math.round).join(":")}`, path.join(OUT, `${what}-${theme}.png`));
    await writeFile(name(".json"), `${JSON.stringify(chapters.map(({ at, title }) => ({ at: Number(at.toFixed(1)), title })), null, 2)}\n`);
  } finally {
    await browser.close();
    await world.stop();
    await rm(frames, { recursive: true, force: true });
  }
}

for (const theme of (process.argv.slice(2).length ? process.argv.slice(2) : ["light", "dark"]) as ("light" | "dark")[]) await record(theme);
process.exit(0);
