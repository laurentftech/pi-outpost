/**
 * Pictures attached in the composer, saved by the agent and placed in a poster
 * (attached-pictures, poster-files): the composer, the session, the tool, the poster editor and
 * the saved file, on a server of their own. The model is scripted; what a real one does with the
 * tool is in the change's live run.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { pageOf, readPage } from "@pi-outpost/posters/format";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/scripted-tools-provider.mjs", import.meta.url));
const MODEL = { provider: "scripted-tools-test", id: "scripted-tools-test" };
const FIND = { tool: "tool_search", args: { query: "save an attached picture" } };

test.describe.configure({ timeout: 120_000 });

type Server = Awaited<ReturnType<typeof startServer>>;
let root: string;
let server: Server;
let client: ReturnType<typeof connect>;
let log: string;

test.beforeEach(async ({ page }) => {
  root = await makeWorkspace();
  log = path.join(root, "requests.jsonl");
  server = await startServer(root, { extensionPaths: [provider], allowedModels: [MODEL], terminal: { enabled: false } }, { env: { SCRIPTED_TOOLS_LOG: log } });
  client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed");
  await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  client.close();
  await server.stop();
  await fs.rm(root, { recursive: true, force: true });
});

/** A photo of noise, which compresses as badly as a real one, or worse. */
async function photo(page: Page, width: number, height: number, type = "image/jpeg"): Promise<Buffer> {
  const data = await page.evaluate(([w, h, mime]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d")!;
    const cell = Math.max(2, Math.round(w / 300));
    for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
      context.fillStyle = `hsl(${(x * 360) / w}, 60%, ${30 + Math.random() * 40}%)`;
      context.fillRect(x, y, cell, cell);
    }
    return canvas.toDataURL(mime, 0.7).split(",")[1]!;
  }, [width, height, type] as const);
  return Buffer.from(data, "base64");
}

const composerOf = (page: Page) => page.getByRole("textbox", { name: /message pi/i });

async function drop(page: Page, files: { name: string; type: string; bytes: Buffer }[]): Promise<void> {
  await composerOf(page).evaluate((target, dropped) => {
    const transfer = new DataTransfer();
    for (const { name, type, data } of dropped) {
      transfer.items.add(new File([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], name, { type }));
    }
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, files.map(({ name, type, bytes }) => ({ name, type, data: bytes.toString("base64") })));
  for (const { name } of files) await expect(page.getByText(name).first()).toBeVisible();
}

async function send(page: Page, text: string): Promise<string[]> {
  const seen = client.received.length;
  await composerOf(page).fill(text);
  await composerOf(page).press("Enter");
  await client.waitFor((message: { type: string }) => client.received.indexOf(message as never) >= seen && message.type === "agent_end", 60_000);
  const requests = (await fs.readFile(log, "utf8")).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as { results: string[] });
  return requests.at(-1)!.results;
}

async function writePoster(name: string, html: string, css: string): Promise<string> {
  const file = path.join(root, "posters", name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, pageOf(name.replace(/\.poster\.html$/, ""), { html, css, format: "A4-portrait" }));
  return file;
}

async function openPoster(page: Page, name: string) {
  if (await page.getByTitle("Show files").count()) await page.getByTitle("Show files").click();
  await expect(page.getByText("posters", { exact: true })).toBeVisible();
  if (!(await page.getByText(name, { exact: true }).count())) await page.getByText("posters", { exact: true }).click();
  await page.getByText(name, { exact: true }).dblclick();
  // By name: the poster open before it may still be on its way out.
  return page.frameLocator(`[data-testid="poster-frame"][title="posters/${name}"]`);
}

test("pictures attached in the composer leave no file until saved, then fill the poster's frames and reach its file", async ({ page }) => {
  const before = (await fs.readdir(root)).sort();
  const [cat, dog] = [await photo(page, 900, 600), await photo(page, 400, 400, "image/png")];
  await drop(page, [{ name: "IMG_1.jpg", type: "image/jpeg", bytes: cat }, { name: "IMG_2.png", type: "image/png", bytes: dog }]);
  await send(page, "Here are my cat and my dog");
  expect((await fs.readdir(root)).filter((name) => name !== path.basename(log)).sort(), "attaching wrote nothing").toEqual(before.filter((name) => name !== path.basename(log)));

  // Asked for later, in another message: the pictures are still there.
  const results = await send(page, `Put them in a poster. STEPS:${JSON.stringify([
    FIND,
    { tool: "attached_pictures", args: {} },
    { tool: "attached_pictures", args: { save: [{ picture: 1, path: "posters/images/cat.jpg" }, { picture: 2, path: "posters/images/dog.png" }] } },
  ])}`);
  expect(results[1]).toContain('With the message "Here are my cat and my dog":\n- 1: JPEG, 900 x 600\n- 2: PNG, 400 x 400');
  expect(results[2]).toContain("Picture 1: written to posters/images/cat.jpg");
  expect(await fs.readFile(path.join(root, "posters", "images", "cat.jpg"))).toEqual(cat);
  expect(await fs.readFile(path.join(root, "posters", "images", "dog.png"))).toEqual(dog);

  const file = await writePoster(
    "Pets.poster.html",
    '<div class="sheet"><h1>Our pets</h1><img class="photo" data-poster-picture="cat" data-picture-file="images/cat.jpg" alt="cat"><img class="photo" data-poster-picture="dog" data-picture-file="images/dog.png" alt="dog"></div>',
    ".sheet { width: 100%; height: 100%; } .photo { width: 200px; height: 200px; object-fit: cover; border: 4px dashed #90a4ae; }",
  );
  const editor = await openPoster(page, "Pets.poster.html");
  await expect(editor.locator(".poster-status")).toContainText("2 pictures are in their frames", { timeout: 30_000 });
  await editor.locator('button[data-action="save"]').click();
  await expect(editor.locator(".poster-status")).toHaveText(/Saved/);
  const saved = readPage(await fs.readFile(file, "utf8")).html;
  expect(saved.match(/src="data:image\/(jpeg|png);base64,/g)).toEqual(['src="data:image/jpeg;base64,', 'src="data:image/png;base64,']);
});

// openlore: scenario=ABorderOfPhotosCanBeSaved spec=poster-files
// openlore: scenario=ALargeFrameKeepsItsSharpness spec=poster-files
test("ABorderOfPhotosCanBeSaved and ALargeFrameKeepsItsSharpness: 24 small photos are sized to their frames, a large one keeps 1200 pixels", async ({ page }) => {
  await fs.mkdir(path.join(root, "posters", "images"), { recursive: true });
  const names = ["a", "b", "c", "d"];
  for (const name of names) await fs.writeFile(path.join(root, "posters", "images", `${name}.jpg`), await photo(page, 3000, 2000));
  const small = Array.from({ length: 24 }, (_, index) => `<img class="small" data-poster-picture="p${index}" data-picture-file="images/${names[index % 4]}.jpg" alt="">`).join("");
  const css = ".sheet { width: 100%; height: 100%; } .small { width: 90px; height: 90px; object-fit: cover; } .large { width: 700px; height: 460px; }";
  const border = await writePoster("Border.poster.html", `<div class="sheet">${small}</div>`, css);
  await writePoster("Large.poster.html", '<div class="sheet"><img class="large" data-poster-picture="a" data-picture-file="images/a.jpg" alt=""></div>', css);

  const editor = await openPoster(page, "Border.poster.html");
  await expect(editor.locator(".poster-status")).toContainText("24 pictures are in their frames", { timeout: 60_000 });
  const sizes = await editor.frameLocator("iframe.gjs-frame").locator(".small").evaluateAll((images) => images.map((image) => [(image as HTMLImageElement).naturalWidth, (image as HTMLImageElement).naturalHeight]));
  expect(sizes).toHaveLength(24);
  for (const [width, height] of sizes) {
    expect(width).toBe(405);
    expect(height).toBe(270);
  }
  await editor.locator('button[data-action="save"]').click();
  await expect(editor.locator(".poster-status")).toHaveText(/Saved/);
  const weight = (await fs.stat(border)).size;
  console.log(`24 photos: ${Math.round(weight / 1000)} kB`);
  expect(weight).toBeLessThan(2_000_000);

  const large = await openPoster(page, "Large.poster.html");
  await expect(large.locator(".poster-status")).toContainText("The picture is in its frame", { timeout: 30_000 });
  expect(await large.frameLocator("iframe.gjs-frame").locator(".large").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1200);
});

test("Monkey: attached while the agent works, a saved file deleted before the poster opens, saving twice, the page reloaded", async ({ page }) => {
  const first = await photo(page, 300, 200);
  const late = await photo(page, 200, 300);
  await drop(page, [{ name: "first.jpg", type: "image/jpeg", bytes: first }]);
  const save = { tool: "attached_pictures", args: { save: [{ picture: 1, path: "posters/images/first.jpg" }] } };
  await composerOf(page).fill(`Save it twice. STEPS:${JSON.stringify([FIND, save, save])}`);
  await composerOf(page).press("Enter");
  // Read before the first save, the next message would take the script's place in the model.
  await expect.poll(() => fs.stat(path.join(root, "posters", "images", "first.jpg")).then(() => true, () => false), { timeout: 30_000 }).toBe(true);
  // Sent without waiting for the end: it joins the turn, or follows it.
  await drop(page, [{ name: "late.jpg", type: "image/jpeg", bytes: late }]);
  await composerOf(page).fill("and this one");
  await composerOf(page).press("Enter");
  // The end of the turn that read it, whichever that is.
  const read = await client.waitFor((message: { type: string; text?: string }) => message.type === "user" && message.text === "and this one", 60_000);
  await client.waitFor((message: { type: string }) => client.received.indexOf(message as never) > client.received.indexOf(read as never) && message.type === "agent_end", 60_000);
  await expect(page.getByText("working…")).toHaveCount(0);
  expect(await fs.readFile(path.join(root, "posters", "images", "first.jpg"))).toEqual(first);

  await page.reload();
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
  const results = await send(page, `Now the late one. STEPS:${JSON.stringify([
    FIND,
    save,
    { tool: "attached_pictures", args: { save: [{ picture: 2, path: "posters/images/late.jpg" }] } },
  ])}`);
  expect(results[1]).toMatch(/already exists and is kept/);
  expect(results[2]).toContain("written to posters/images/late.jpg");
  expect(await fs.readFile(path.join(root, "posters", "images", "late.jpg"))).toEqual(late);

  await fs.rm(path.join(root, "posters", "images", "first.jpg"));
  await writePoster(
    "Gone.poster.html",
    '<div class="sheet"><img class="p" data-poster-picture="first" data-picture-file="images/first.jpg" alt=""><img class="p" data-poster-picture="late" data-picture-file="images/late.jpg" alt=""></div>',
    ".sheet { width: 100%; height: 100%; } .p { width: 100px; height: 100px; }",
  );
  const editor = await openPoster(page, "Gone.poster.html");
  await expect(editor.locator(".poster-status")).toContainText("1 picture placed; not placed, its frame left empty — images/first.jpg", { timeout: 30_000 });
});
