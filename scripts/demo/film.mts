/** The camera of the demos: a drawn pointer, the page's own frames, and the files made from them. */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser, Frame, Locator, Page } from "@playwright/test";
import type { startDemoWorld } from "./world.mts";

export const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: "inherit" });

/** Moves the drawn pointer at a hand's pace. The stage is drawn at twice its size. */
async function glide(page: Page, to: { x: number; y: number }) {
  await page.evaluate(async ({ x, y }) => {
    const cursor = document.getElementById("cursor")!;
    const now = new DOMMatrix(getComputedStyle(cursor).transform);
    const move = cursor.animate([{ transform: `translate(${now.e}px, ${now.f}px)` }, { transform: `translate(${x}px, ${y}px)` }], { duration: 650, easing: "ease-in-out" });
    await move.finished;
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  }, { x: to.x / 2, y: to.y / 2 });
}

/** Moves the drawn pointer, presses, then clicks for real. */
export async function point(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await glide(page, { x: box.x + Math.min(box.width / 2, 240), y: box.y + box.height / 2 });
  await page.evaluate(() => {
    const cursor = document.getElementById("cursor")!;
    cursor.classList.add("press");
    setTimeout(() => cursor.classList.remove("press"), 180);
  });
  await target.click();
}

/** Drags what is under `target` for real, the drawn pointer with it. Distances in pixels of the stage. */
export async function drag(page: Page, target: Locator, by: { x: number; y: number }) {
  const box = (await target.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await glide(page, from);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const steps = 30;
  for (let step = 1; step <= steps; step++) {
    const at = { x: from.x + (by.x * 2 * step) / steps, y: from.y + (by.y * 2 * step) / steps };
    await page.mouse.move(at.x, at.y);
    await page.evaluate(({ x, y }) => (document.getElementById("cursor")!.style.transform = `translate(${x}px, ${y}px)`), { x: at.x / 2, y: at.y / 2 });
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
}

/** Types a prompt in the composer of `frame` and sends it. */
export async function ask(page: Page, frame: Frame, text: string) {
  const composer = frame.locator("[data-composer-area] textarea").first();
  await point(page, composer);
  await composer.pressSequentially(text, { delay: 32 });
  await page.waitForTimeout(250);
  await frame.getByRole("button", { name: "Send message" }).click();
}

/** The application alone on the stage, with no phone, ready to be filmed. */
export async function desktop(browser: Browser, world: Awaited<ReturnType<typeof startDemoWorld>>, theme: "light" | "dark") {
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
  await app.getByText("shell confined").first().waitFor({ timeout: 60_000 });
  await square(page);
  return { page, app };
}

/** Puts the stage back in place: the application scrolls it to whatever takes the focus. */
export async function square(page: Page) {
  await page.evaluate(() => {
    for (const element of [document.documentElement, document.body, document.getElementById("desktop")!]) element.scrollTop = 0;
  });
  await page.waitForTimeout(500);
}

/** Films `page` from now on. */
export async function roll(page: Page) {
  const frames = await mkdtemp(path.join(tmpdir(), "pi-outpost-frames-"));
  const shots: { file: string; at: number }[] = [];
  const writes: Promise<void>[] = [];
  const client = await page.context().newCDPSession(page);
  client.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = path.join(frames, `${String(shots.length).padStart(5, "0")}.jpg`);
    shots.push({ file, at: metadata.timestamp! });
    writes.push(writeFile(file, Buffer.from(data, "base64")));
    void client.send("Page.screencastFrameAck", { sessionId });
  });
  await client.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 2560, maxHeight: 1760 });
  const chapters: { at: number; title: string }[] = [];
  const started = Date.now() / 1000;
  return {
    chapters,
    /** The frame on screen now, as a file. */
    shot: () => shots.at(-1)!.file,
    async chapter(title: string) {
      chapters.push({ at: Date.now() / 1000 - started, title });
      await page.evaluate((text) => (document.getElementById("caption")!.textContent = text), title);
    },
    /** Ends the film; what it returns is ffmpeg's input. */
    async cut() {
      const ended = Date.now() / 1000;
      await client.send("Page.stopScreencast");
      await Promise.all(writes);
      // Chromium sends a frame when something changes: each one lasts until the next.
      const kept = shots.filter(({ at }, index) => (shots[index + 1]?.at ?? ended) > started && at < ended);
      const list = kept.map(({ file, at }, index) => `file '${file}'\nduration ${Math.max(0.001, (kept[index + 1]?.at ?? ended) - Math.max(at, started)).toFixed(4)}`);
      const concat = path.join(frames, "list.txt");
      await writeFile(concat, `${list.join("\n")}\nfile '${kept.at(-1)!.file}'\n`);
      return ["-f", "concat", "-safe", "0", "-i", concat];
    },
    discard: () => rm(frames, { recursive: true, force: true }),
  };
}

/** The two encodings. `crop` is a filter applied to the video before it is scaled. */
export function mp4(input: string[], file: string, crop = "null") {
  ffmpeg(...input, "-vf", `${crop},fps=30,scale=1600:-2:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "veryslow", "-tune", "animation", "-crf", "25", "-g", "30", "-movflags", "+faststart", file);
}
export function gif(input: string[], file: string, width = 1680) {
  ffmpeg(...input, "-vf", `fps=10,scale=${width}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, file);
}
