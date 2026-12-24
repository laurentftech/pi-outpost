/**
 * The picture folder's card in the posters extension (mcp-poster-app): shown by itself, before
 * any poster, and over the editor. Driven in the MCP host frame Claude Desktop uses, with files
 * really dropped and read back from the folder on disk, then hurried and pulled about.
 *
 * Needs the view built (`npm run build:viewer-poster --workspace @pi-outpost/mcp-apps`).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { readPage } from "@pi-outpost/posters/format";
import { canvasFrame, hostLog, json, rewrite, usePosterHost } from "./mcp-poster-host.ts";

const { callTool, createPoster, folder, show, showPictures } = usePosterHost();
const images = () => path.join(folder(), "Images");
const onDisk = async () => (await fs.readdir(images()).catch(() => [] as string[])).sort();

test.beforeEach(() => fs.rm(images(), { recursive: true, force: true }));

interface File {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

function picture(name: string, colour: string, width = 300, height = 200): File {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
  return { name, mimeType: "image/png", buffer: canvas.toBuffer("image/png") };
}

/** A photo as a camera makes them: too much detail to be small. */
function photo(name: string, width: number, height: number): File {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  const data = context.createImageData(width, height);
  let seed = 1;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data.data[i] = seed & 255;
    data.data[i + 1] = (seed >> 8) & 255;
    data.data[i + 2] = (seed >> 16) & 255;
    data.data[i + 3] = 255;
  }
  context.putImageData(data, 0, 0);
  return { name, mimeType: "image/jpeg", buffer: canvas.toBuffer("image/jpeg", 92) };
}

const words: File = { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") };
const card = (view: FrameLocator) => view.locator(".picture-card");
const tiles = (view: FrameLocator) => view.locator(".picture-card-tile");
const tile = (view: FrameLocator, name: string) => view.locator(`.picture-card-tile[data-picture="${name}"]`);
const said = (view: FrameLocator) => view.locator(".picture-card-status");
const button = (view: FrameLocator, name: string) => card(view).getByRole("button", { name, exact: true });
const settled = (view: FrameLocator) => expect(card(view)).not.toHaveAttribute("aria-busy", { timeout: 20_000 });

/** Files let go over the card in one gesture, as from the Finder. */
async function drop(view: FrameLocator, files: File[]) {
  await card(view).evaluate((target, dropped) => {
    const transfer = new DataTransfer();
    for (const { name, mimeType, base64 } of dropped) transfer.items.add(new File([Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))], name, { type: mimeType }));
    for (const type of ["dragover", "drop"]) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, files.map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString("base64") })));
}

const contexts = async (page: Page) => (await hostLog(page)).filter(({ method }) => method === "ui/update-model-context").map(({ params }) => JSON.stringify(params));

// openlore: scenario=SeveralPicturesAreAddedAtOnce spec=mcp-poster-app
// openlore: scenario=TheModelLearnsWhatWasAdded spec=mcp-poster-app
test("SeveralPicturesAreAddedAtOnce, TheModelLearnsWhatWasAdded: three pictures and a text file dropped on the card, before any poster", async ({ page }) => {
  const view = await showPictures(page);
  await expect(view.locator(".picture-card-empty")).toBeVisible();
  await expect(view.locator(".poster-shell")).toHaveCount(0);
  await drop(view, [picture("rose.png", "#e91e63"), picture("leaf.png", "#4caf50"), words, picture("sun.png", "#ffc107", 2400, 1200)]);
  await settled(view);
  await expect(tiles(view)).toHaveCount(3);
  expect(await onDisk()).toEqual(["leaf.png", "rose.png", "sun.png"]);
  const sun = await loadImage(path.join(images(), "sun.png"));
  expect([sun.width, sun.height]).toEqual([1200, 600]);
  await expect(said(view)).toContainText('"notes.txt" is not a picture');
  await expect(said(view)).toContainText("3 pictures added. Now ask Claude");
  // Each tile shows its own picture, decoded.
  expect(await tiles(view).locator("img").evaluateAll((shown) => shown.map((img) => (img as HTMLImageElement).naturalWidth > 0))).toEqual([true, true, true]);
  const told = await contexts(page);
  expect(told).toHaveLength(1);
  for (const name of ["rose.png", "leaf.png", "sun.png"]) expect(told[0]).toContain(name);
  expect((await hostLog(page)).filter(({ method }) => method === "ui/message")).toEqual([]);
  // The host gave the card a height of its own that shows all of it.
  const room = await page.locator("#view").evaluate((frame) => frame.clientHeight);
  const { y, height } = (await card(view).boundingBox())!;
  expect(y + height).toBeLessThanOrEqual(room + 1);
  expect(height).toBeGreaterThan(150);
  // And the model can now see and place them.
  const looked = await callTool("list_pictures", { see: ["rose.png"] });
  expect(looked.content.map(({ type }) => type)).toEqual(["text", "text", "image"]);
});

// openlore: scenario=AHostWithoutContextStillGuides spec=mcp-poster-app
test("AHostWithoutContextStillGuides: the picture is kept, no error, and the card says what to ask", async ({ page }) => {
  const view = await showPictures(page, { modelContext: false, theme: "dark" });
  await card(view).locator('input[type="file"]').setInputFiles([picture("rose.png", "#e91e63")]);
  await expect(said(view)).toContainText("1 picture added. Now ask Claude");
  await expect(said(view)).toHaveAttribute("data-kind", "ok");
  expect(await onDisk()).toEqual(["rose.png"]);
  expect(await contexts(page)).toEqual([]);
});

// openlore: scenario=RemovingAsksFirst spec=mcp-poster-app
test("RemovingAsksFirst, SeveralPicturesAreRemoved: nothing goes before Erase, and what goes is what was asked", async ({ page }) => {
  const view = await showPictures(page);
  await drop(view, ["a", "b", "c"].map((name, n) => picture(`${name}.png`, ["red", "green", "blue"][n]!)));
  await settled(view);
  await expect(button(view, "Remove…")).toBeDisabled();
  await tile(view, "a.png").click();
  await tile(view, "b.png").click();
  await button(view, "Remove…").click();
  const question = view.getByRole("alertdialog");
  await expect(question).toContainText("Erase 2 pictures from this computer? This cannot be undone.");
  await button(view, "Keep").click();
  await expect(question).toBeHidden();
  await button(view, "Remove…").click();
  await page.keyboard.press("Escape");
  await expect(question).toBeHidden();
  // A question asked for two is not an answer for three.
  await button(view, "Remove…").click();
  await tile(view, "c.png").click();
  await expect(question).toBeHidden();
  expect(await onDisk()).toEqual(["a.png", "b.png", "c.png"]);
  expect((await hostLog(page)).filter(({ params }) => params.name === "remove_folder_pictures")).toEqual([]);

  await tile(view, "c.png").click();
  await button(view, "Remove…").click();
  await button(view, "Erase").dblclick();
  await settled(view);
  await expect(tiles(view)).toHaveCount(1);
  await expect(said(view)).toContainText("2 pictures erased.");
  expect(await onDisk()).toEqual(["c.png"]);
  const last = (await contexts(page)).at(-1)!;
  expect(last).toContain("c.png");
  expect(last).not.toContain("a.png");
});

// openlore: scenario=AReplacedFileIsNotErased spec=mcp-poster-app
test("AReplacedFileIsNotErased: the card keeps it, says so, and shows the new one", async ({ page }) => {
  const view = await showPictures(page);
  await drop(view, [picture("rose.png", "red")]);
  await settled(view);
  const before = await tile(view, "rose.png").locator("img").getAttribute("src");
  await tile(view, "rose.png").click();
  const other = picture("rose.png", "blue", 500, 500).buffer;
  await fs.writeFile(path.join(images(), "rose.png"), other);
  await button(view, "Remove…").click();
  await button(view, "Erase").click();
  await settled(view);
  await expect(said(view)).toContainText("Kept, since the file has changed in the folder: rose.png");
  expect((await fs.readFile(path.join(images(), "rose.png"))).equals(other)).toBe(true);
  await expect(tile(view, "rose.png").locator("img")).toBeVisible();
  expect(await tile(view, "rose.png").locator("img").getAttribute("src")).not.toBe(before);
});

// openlore: scenario=ALargePhotoBecomesUsable spec=mcp-poster-app
test("ALargePhotoBecomesUsable: refused, prepared by the card alone, then placed at 1200 pixels, its file untouched", async ({ page }) => {
  await fs.mkdir(images());
  const { buffer } = photo("garden.jpg", 3600, 2400);
  expect(buffer.length).toBeGreaterThan(6_000_000);
  await fs.writeFile(path.join(images(), "garden.jpg"), buffer);
  const content = { title: "Garden", html: '<div><img src="folder-picture:garden.jpg" alt="garden"></div>', css: "", format: "A4-portrait" };
  const refused = await callTool("create_poster", content);
  expect(refused.isError).toBe(true);
  expect(json(refused).error).toContain("show_pictures");
  const view = await showPictures(page);
  await expect(tile(view, "garden.jpg").locator("img")).toBeVisible({ timeout: 20_000 });
  const created = await callTool("create_poster", content);
  expect(created.isError).toBeFalsy();
  const { html } = readPage(await fs.readFile(path.join(folder(), "Garden.poster.html"), "utf8"));
  const placed = await loadImage(Buffer.from(/base64,([^"]+)/.exec(html)![1]!, "base64"));
  expect([placed.width, placed.height]).toEqual([1200, 800]);
  expect((await fs.readFile(path.join(images(), "garden.jpg"))).equals(buffer)).toBe(true);
});

// openlore: scenario=PicturesAreAddedFromTheEditor spec=mcp-poster-app
// openlore: scenario=UnsavedChangesAreMentioned spec=mcp-poster-app
test("PicturesAreAddedFromTheEditor, UnsavedChangesAreMentioned: added over the poster and put on the page, the correction still there", async ({ page }) => {
  const id = await createPoster("From the editor");
  const { view, canvas } = await show(page, id);
  await rewrite(page, canvas, "h1", "Corrected title");
  await expect(view.locator('[data-action="save"]')).toBeEnabled();
  await view.locator('[data-action="insert"]').click();
  await view.locator('[data-insert="my-pictures"]').click();
  await settled(view);
  await expect(said(view)).toContainText("unsaved changes");
  await drop(view, [picture("rose.png", "#e91e63")]);
  await expect(said(view)).toContainText("1 picture added. Save your poster first, then ask Claude");
  expect(await onDisk()).toEqual(["rose.png"]);
  const count = await canvas.locator("img[src^='data:']").count();
  await tile(view, "rose.png").click();
  await button(view, "Put on the page").click();
  await expect(card(view)).toBeHidden();
  await expect(canvas.locator("img[src^='data:']")).toHaveCount(count + 1);
  await expect(canvas.locator("h1")).toHaveText("Corrected title");
  await view.locator('[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toContainText("Saved (revision 2)");
  const saved = json(await callTool("get_poster", { id }));
  expect(saved.html).toContain("Corrected title");
  expect(saved.html).toContain("poster-picture:1");
  // Saved: the panel no longer asks for it.
  await view.locator('[data-action="insert"]').click();
  await view.locator('[data-insert="my-pictures"]').click();
  await settled(view);
  await expect(said(view)).toHaveText("");
});

// openlore: scenario=ABorderStoresEachPictureOnce spec=mcp-poster-app
test("ABorderStoresEachPictureOnce, AFinishedPosterIsDecorated: the editor draws all twenty, and saving keeps two pictures", async ({ page }) => {
  await fs.mkdir(images());
  await fs.writeFile(path.join(images(), "red.png"), picture("red.png", "rgb(200, 0, 0)", 60, 60).buffer);
  await fs.writeFile(path.join(images(), "blue.png"), picture("blue.png", "rgb(0, 0, 200)", 60, 60).buffer);
  const id = await createPoster("Border", { html: '<div class="page"><h1>Finished</h1></div>', css: ".page { width: 100%; height: 100%; position: relative; } h1 { margin: 0; padding-top: 200px; }" });
  const read = json(await callTool("get_poster", { id }));
  const spots = Array.from({ length: 20 }, (_, n) => `<i class="deco ${n % 2 ? "red" : "blue"}" style="left:${20 + (n % 10) * 75}px;top:${n < 10 ? 10 : 1050}px"></i>`).join("");
  const updated = await callTool("update_poster", {
    id,
    base_revision: 1,
    html: (read.html as string).replace("</h1>", `</h1>${spots}`),
    css: `${read.css as string} .deco { position: absolute; width: 50px; height: 50px; background-size: contain; background-repeat: no-repeat; } .red { background-image: url("folder-picture:red.png"); } .blue { background-image: url("folder-picture:blue.png"); }`,
    format: "A4-portrait",
  });
  expect(updated.isError).toBeFalsy();
  const { view, canvas } = await show(page, id);
  await expect(canvas.locator(".deco")).toHaveCount(20);
  const frame = await canvasFrame(page);
  const colours = await frame.evaluate(async () => {
    const seen: string[] = [];
    for (const spot of document.querySelectorAll(".deco")) {
      const source = /^url\("(data:[^"]+)"\)$/.exec(getComputedStyle(spot).backgroundImage)?.[1];
      const box = spot.getBoundingClientRect();
      if (!source || box.width === 0) continue;
      const image = new Image();
      image.src = source;
      await image.decode();
      const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d")!;
      context.drawImage(image, 0, 0);
      seen.push([...context.getImageData(0, 0, 1, 1).data].join());
    }
    return seen;
  });
  expect(colours.filter((colour) => colour === "200,0,0,255")).toHaveLength(10);
  expect(colours.filter((colour) => colour === "0,0,200,255")).toHaveLength(10);
  await rewrite(page, canvas, "h1", "Retouched", ".page");
  await view.locator('[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toContainText("Saved (revision 3)");
  const { structuredContent } = await callTool("poster_pictures", { id, revision: 3 });
  expect(structuredContent!.pictures).toHaveLength(2);
});

test("Hurried: drops during a drop, a panel opened twice, files deleted underneath, a folder gone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const id = await createPoster("Hurried");
  const { view, canvas } = await show(page, id);
  const open = async () => {
    await view.locator('[data-action="insert"]').click();
    await view.locator('[data-insert="my-pictures"]').click();
  };
  await open();
  await settled(view);
  // The same files dropped twice in a row: the second drop is refused aloud, and nothing is doubled.
  const three = ["a", "b", "c"].map((name, n) => picture(`${name}.png`, ["red", "green", "blue"][n]!, 900, 900));
  await drop(view, three);
  await drop(view, three);
  await settled(view);
  expect(await onDisk()).toEqual(["a.png", "b.png", "c.png"]);
  await drop(view, three);
  await settled(view);
  expect(await onDisk()).toEqual(["a.png", "b.png", "c.png"]);

  // Closed and opened while it works.
  await drop(view, [picture("d.png", "black", 1500, 1500)]);
  await button(view, "Close").click();
  await open();
  await settled(view);
  await expect(tiles(view)).toHaveCount(4);

  // Chosen, then deleted in the Finder: placing says so, and the card shows what is left.
  await tile(view, "a.png").click();
  await fs.rm(path.join(images(), "a.png"));
  await button(view, "Put on the page").click();
  await settled(view);
  await expect(said(view)).toContainText('no picture "a.png"');
  await expect(tiles(view)).toHaveCount(3);
  await expect(button(view, "Put on the page")).toBeDisabled();

  // The whole folder removed: erasing finds nothing left to do, and adding makes it again.
  await tile(view, "b.png").click();
  await fs.rm(images(), { recursive: true });
  await button(view, "Remove…").click();
  await button(view, "Erase").click();
  await settled(view);
  await expect(tiles(view)).toHaveCount(0);
  await drop(view, [picture("again.png", "orange")]);
  await settled(view);
  expect(await onDisk()).toEqual(["again.png"]);

  // A double click on Put on the page places it once.
  const before = await canvas.locator("img[src^='data:']").count();
  await tile(view, "again.png").click();
  await button(view, "Put on the page").dblclick({ force: true });
  await expect(card(view)).toBeHidden();
  await expect(canvas.locator("img[src^='data:']")).toHaveCount(before + 1);
  // The editor still works under it all.
  await rewrite(page, canvas, "h1", "Still here");
  await view.locator('[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toContainText("Saved (revision 2)");
  expect(errors).toEqual([]);
});
