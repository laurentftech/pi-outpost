/**
 * Pictures and copies of shapes in a draw.io touch-up, as somebody adds them: a file dropped from
 * the desktop, a picture pasted, one chosen in the bar, shapes copied and pasted. Each is read
 * back from the file on disk, since only the file says what was really saved.
 *
 * The drops are the browser's own, routed through the frames, and the clipboard is the real one:
 * the frame is sandboxed with an opaque origin, which a dispatched event would not meet.
 */
import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { SERVICES_DIAGRAM, SERVICES_DIAGRAM_PATH } from "./fixtures/drawio-conversation";

const FILE = () => path.join(process.env.PI_E2E_DRAWIO_CHAT_ROOT!, SERVICES_DIAGRAM_PATH);
const PICTURE_CELL = /<mxCell [^>]*shape=image;[^>]*>\s*<mxGeometry [^>]*>/g;

test.beforeEach(async () => { await writeFile(FILE(), SERVICES_DIAGRAM); });
test.afterAll(async () => { await writeFile(FILE(), SERVICES_DIAGRAM); });

interface Opened { overlay: Locator; frame: Locator; graph: FrameLocator; save: Locator }

async function openFullSize(page: Page): Promise<Opened> {
  await page.goto(process.env.PI_E2E_DRAWIO_CHAT_URL!);
  const block = page.getByTestId("drawio-block-reply").filter({ has: page.getByTitle(SERVICES_DIAGRAM_PATH, { exact: true }) });
  await block.getByRole("button", { name: "Show diagram at full size" }).click();
  const overlay = page.getByTestId("drawio-enlarged");
  const frame = overlay.locator("iframe");
  const graph = frame.contentFrame();
  await expect(graph.getByText("Bravo", { exact: true }).last()).toBeVisible();
  return { overlay, frame, graph, save: overlay.getByRole("button", { name: "✓ save" }) };
}

async function touchUp(page: Page): Promise<Opened> {
  const opened = await openFullSize(page);
  await opened.overlay.getByRole("button", { name: "✎ touch up" }).click();
  await expect(opened.graph.locator("[tabindex='-1']").first()).toBeAttached();
  return opened;
}

/** A PNG file `width` × `height`: plain, or `noise`, which no compression shrinks. */
async function pictureFile(page: Page, file: string, width: number, height: number, noise = false): Promise<string> {
  const base64 = await page.evaluate(([w, h, noisy]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w as number;
    canvas.height = h as number;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#2a9d8f";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (noisy) {
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let at = 0; at < data.data.length; at += 1) if (at % 4 !== 3) data.data[at] = Math.floor(Math.random() * 256);
      context.putImageData(data, 0, 0);
    }
    return canvas.toDataURL("image/png").split(",")[1]!;
  }, [width, height, noise] as const);
  await writeFile(file, Buffer.from(base64, "base64"));
  return file;
}

async function drop(page: Page, files: string[], at: { x: number; y: number }) {
  const browser = await page.context().newCDPSession(page);
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) await browser.send("Input.dispatchDragEvent", { type, ...at, data });
  await browser.detach();
}

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Below the drawing, where nothing is: a place to drop on. */
async function emptySpot(frame: Locator): Promise<{ x: number; y: number }> {
  const box = (await frame.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.7 };
}

const pictures = (graph: FrameLocator) => graph.locator('svg image[*|href^="data:image/png"], svg image[*|href^="data:image/jpeg"]');
const saved = () => readFile(FILE(), "utf8");
const label = (graph: FrameLocator, name: string) => graph.locator("svg foreignObject div").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).last();
const labelled = async (text: string, name: string) => (text.match(new RegExp(`value="${name}"`, "g")) ?? []).length;

async function copyPicture(page: Page) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(async () => {
    window.focus();
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 150;
    canvas.getContext("2d")!.fillRect(0, 0, 300, 150);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!)));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  });
}

// openlore: scenario=APictureIsDroppedOnTheDiagram spec=drawio-diagrams
test("APictureIsDroppedOnTheDiagram: centred where it is dropped, embedded in the file, and one undo removes it", async ({ page }, info) => {
  const { overlay, frame, graph, save } = await touchUp(page);
  const at = await emptySpot(frame);
  const before = await frame.boundingBox();
  await drop(page, [await pictureFile(page, info.outputPath("tree.png"), 400, 200)], at);
  await expect(pictures(graph)).toHaveCount(1);
  // The diagram stays where it was: the bar's words change, not its size
  expect(await frame.boundingBox()).toEqual(before);
  const placed = await middleOf(pictures(graph));
  // On the grid, so within half a step of the pointer
  expect(Math.abs(placed.x - at.x)).toBeLessThan(8);
  expect(Math.abs(placed.y - at.y)).toBeLessThan(8);

  await overlay.getByRole("button", { name: "↶ undo" }).click();
  await expect(pictures(graph)).toHaveCount(0);
  await overlay.getByRole("button", { name: "↷ redo" }).click();
  await save.click();
  await expect(overlay.getByTestId("drawio-touchup-status")).toContainText("touching up");
  const text = await saved();
  const [cell] = text.match(PICTURE_CELL)!;
  // draw.io's own form, which has no ";base64": ";" would end the value
  expect(cell).toMatch(/image=data:image\/png,[A-Za-z0-9+/=]+;/);
  expect(cell).toMatch(/width="160"/);
  expect(cell).toMatch(/height="80"/);
  expect(await labelled(text, "Alpha")).toBe(1);
});

// openlore: scenario=APictureIsPastedOnTheDiagram spec=drawio-diagrams
test("APictureIsPastedOnTheDiagram: in the middle of what is shown, twice without hiding the first, and it moves and is deleted like a shape", async ({ page }) => {
  const { graph, save, frame } = await touchUp(page);
  await copyPicture(page);
  const spot = await emptySpot(frame);
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press("ControlOrMeta+V");
  await expect(pictures(graph)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+V");
  await expect(pictures(graph)).toHaveCount(2);
  const [first, second] = [(await pictures(graph).nth(0).boundingBox())!, (await pictures(graph).nth(1).boundingBox())!];
  expect(second.x).toBeGreaterThan(first.x + 5);
  // Selected as it lands: Delete takes it away at once
  await page.keyboard.press("Delete");
  await expect(pictures(graph)).toHaveCount(1);
  const from = await middleOf(pictures(graph));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 60, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await middleOf(pictures(graph))).x).toBeGreaterThan(from.x + 30);
  await save.click();
  await expect.poll(async () => (await saved()).match(PICTURE_CELL)?.length).toBe(1);
});

// openlore: scenario=APictureIsInsertedFromTheBar spec=drawio-diagrams
test("APictureIsInsertedFromTheBar: chosen in a file dialog; a photo is scaled down, an SVG is drawn", async ({ page }, info) => {
  const { overlay, graph, save } = await touchUp(page);
  const svg = info.outputPath("star.svg");
  await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="gold"/></svg>');
  const chooser = page.waitForEvent("filechooser");
  await overlay.getByRole("button", { name: "insert picture" }).click();
  await (await chooser).setFiles([await pictureFile(page, info.outputPath("big.png"), 3000, 1500), svg]);
  await expect(pictures(graph)).toHaveCount(2);
  await save.click();
  await expect.poll(async () => (await saved()).match(PICTURE_CELL)?.length).toBe(2);
  const [big] = (await saved()).match(PICTURE_CELL)!;
  const base64 = /image=data:image\/png,([^;]+);/.exec(big)![1]!;
  // A PNG's width and height are its bytes 16 to 23
  const bytes = Buffer.from(base64, "base64");
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([800, 400]);
});

// openlore: scenario=AFileWithPicturesOpensAndSaves spec=drawio-diagrams
test("AFileWithPicturesOpensAndSaves: past the 1 MB of an ordinary text file, saved, drawn again and touched up again", async ({ page }, info) => {
  const { frame, graph, save } = await touchUp(page);
  await drop(page, [await pictureFile(page, info.outputPath("noise.png"), 800, 800, true)], await emptySpot(frame));
  await expect(pictures(graph)).toHaveCount(1);
  await save.click();
  await expect.poll(async () => (await saved()).length).toBeGreaterThan(1_500_000);
  const again = await touchUp(page);
  await expect(pictures(again.graph)).toHaveCount(1);
});

// openlore: scenario=ADropOutsideTouchUpOpensNothing spec=drawio-diagrams
test("ADropOutsideTouchUpOpensNothing: a file dropped on a diagram being read opens no tab and changes nothing", async ({ page }, info) => {
  const { frame, graph } = await openFullSize(page);
  await drop(page, [await pictureFile(page, info.outputPath("stray.png"), 60, 60)], await emptySpot(frame));
  // Long enough for the tab the browser used to open
  await page.waitForTimeout(1000);
  expect(page.context().pages()).toHaveLength(1);
  await expect(graph.getByText("Bravo", { exact: true }).last()).toBeVisible();
  await expect(pictures(graph)).toHaveCount(0);
  expect(await saved()).toBe(SERVICES_DIAGRAM);
});

// openlore: scenario=ShapesAreCopiedAndPasted spec=drawio-diagrams
test("ShapesAreCopiedAndPasted: two boxes and the wire between them, beside the first ones, under ids of their own", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const { graph, save, overlay } = await touchUp(page);
  const a = await middleOf(label(graph, "Alpha"));
  const b = await middleOf(label(graph, "Bravo"));
  const wiresBefore = (SERVICES_DIAGRAM.match(/edge="1"/g) ?? []).length;
  await page.mouse.click(a.x, a.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(b.x, b.y);
  await page.keyboard.up("Shift");
  await page.keyboard.press("ControlOrMeta+C");
  await page.keyboard.press("ControlOrMeta+V");
  await page.keyboard.press("ControlOrMeta+V");
  await save.click();
  await expect(overlay.getByTestId("drawio-touchup-status")).toContainText("touching up");
  const text = await saved();
  expect(await labelled(text, "Alpha")).toBe(3);
  expect(await labelled(text, "Bravo")).toBe(3);
  expect(await labelled(text, "Charlie")).toBe(await labelled(SERVICES_DIAGRAM, "Charlie"));
  expect((text.match(/edge="1"/g) ?? []).length).toBe(wiresBefore + 2);
  const page1 = text.slice(0, text.indexOf("</diagram>"));
  const ids = [...page1.matchAll(/<mxCell [^>]*?\bid="([^"]+)"/g)].map((match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  // Every wire still ends on shapes of the page
  for (const [, end] of page1.matchAll(/\b(?:source|target)="([^"]+)"/g)) expect(ids).toContain(end);
  // Each copy one step further than the last
  const xs = [...page1.matchAll(/value="Alpha"[^>]*>\s*<mxGeometry [^>]*?\bx="(\d+)"/g)].map((match) => Number(match[1]));
  expect([xs[1]! - xs[0]!, xs[2]! - xs[1]!]).toEqual([20, 20]);
});

// openlore: scenario=AShapeIsDuplicatedOrCut spec=drawio-diagrams
test("AShapeIsDuplicatedOrCut: ⌘/Ctrl+D copies it beside itself; cut and pasted, it comes back once, without its wire", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const { graph, save } = await touchUp(page);
  const at = await middleOf(label(graph, "Charlie"));
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("ControlOrMeta+D");
  await expect(graph.locator("svg foreignObject").filter({ hasText: "Charlie" })).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+X");
  await expect(graph.locator("svg foreignObject").filter({ hasText: "Charlie" })).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+V");
  await expect(graph.locator("svg foreignObject").filter({ hasText: "Charlie" })).toHaveCount(2);
  await save.click();
  await expect.poll(async () => labelled(await saved(), "Charlie")).toBe(2);
});

// openlore: scenario=ShapesPastedFromDrawio spec=drawio-diagrams
test("ShapesPastedFromDrawio: the text draw.io copies is pasted as shapes; other text is refused, saying what can be pasted", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const { overlay, frame, graph } = await touchUp(page);
  const copy = (text: string) => page.evaluate((value) => { window.focus(); return navigator.clipboard.writeText(value); }, text);
  const spot = await emptySpot(frame);
  await copy(encodeURIComponent('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Delta" style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="40" y="200" width="120" height="60" as="geometry"/></mxCell><mxCell id="3" edge="1" parent="1" source="2"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel>'));
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press("ControlOrMeta+V");
  await expect(label(graph, "Delta")).toBeVisible();
  await copy("a shopping list");
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press("ControlOrMeta+V");
  await expect(overlay.getByText("Nothing to paste here: copy a picture, or shapes of a diagram.")).toBeVisible();
  // Typed into a label, the same text is the label's
  const delta = await middleOf(label(graph, "Delta"));
  await page.mouse.dblclick(delta.x, delta.y);
  const editor = graph.locator(".mxCellEditor");
  await expect(editor).toBeVisible();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+V");
  // The browser reads the clipboard after the key: a click before it lands would end the label first
  await expect(editor).toHaveText("a shopping list");
  await page.mouse.click(spot.x, spot.y);
  await expect(graph.getByText("a shopping list").last()).toBeVisible();
});

// openlore: scenario=APictureIsSentToTheBack spec=drawio-diagrams
test("APictureIsSentToTheBack: a background goes behind the boxes, comes back in front, and nothing is offered without a selection", async ({ page }, info) => {
  const { overlay, graph, save, frame } = await touchUp(page);
  const back = overlay.getByRole("button", { name: "send to back" });
  const front = overlay.getByRole("button", { name: "bring to front" });
  await expect(back).toBeDisabled();
  await drop(page, [await pictureFile(page, info.outputPath("sky.png"), 400, 300)], await middleOf(label(graph, "Alpha")));
  await expect(pictures(graph)).toHaveCount(1);
  const order = async () => {
    await save.click();
    await expect(overlay.getByTestId("drawio-touchup-status")).toContainText("touching up");
    const text = await saved();
    return text.indexOf("shape=image;") < text.indexOf('value="Alpha"') ? "behind" : "in front";
  };
  expect(await order()).toBe("in front");
  await back.click();
  expect(await order()).toBe("behind");
  await front.click();
  expect(await order()).toBe("in front");
  const spot = await emptySpot(frame);
  await page.mouse.click(spot.x, spot.y);
  await expect(front).toBeDisabled();
});

test("Monkey: a file that is no picture, a broken picture, a drop left at once, a drop over a label being typed, five quick pastes", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const { overlay, frame, graph } = await touchUp(page);
  const spot = await emptySpot(frame);
  const notes = info.outputPath("notes.txt");
  await writeFile(notes, "not a picture");
  await drop(page, [notes], spot);
  await expect(overlay.getByText("Only pictures can be added to a diagram.")).toBeVisible();
  const broken = info.outputPath("broken.png");
  await writeFile(broken, "not a PNG");
  await drop(page, [broken], spot);
  await expect(overlay.getByText("This file could not be read as a picture.")).toBeVisible();
  // One good, one broken: the good one lands, and the other is named
  const good = await pictureFile(page, info.outputPath("good.png"), 80, 80);
  await drop(page, [good, broken], spot);
  await expect(pictures(graph)).toHaveCount(1);
  await expect(overlay.getByText("1 of these files could not be read as pictures.")).toBeVisible();
  // Over a label being typed: what was typed is kept
  const bravo = await middleOf(label(graph, "Bravo"));
  await page.mouse.dblclick(bravo.x, bravo.y);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Renamed");
  await drop(page, [good], spot);
  await expect(pictures(graph)).toHaveCount(2);
  await expect(label(graph, "Renamed")).toBeVisible();
  await expect(overlay.getByText("1 of these files could not be read as pictures.")).toHaveCount(0);
  await copyPicture(page);
  await page.mouse.click(spot.x + 200, spot.y + 40);
  for (let time = 0; time < 5; time += 1) await page.keyboard.press("ControlOrMeta+V");
  await expect(pictures(graph)).toHaveCount(7);
  for (let time = 0; time < 7; time += 1) await page.keyboard.press("ControlOrMeta+Z");
  await expect(pictures(graph)).toHaveCount(1);
  // Dropped, then the touch-up left before the picture is read: nothing of it stays
  page.on("dialog", (dialog) => void dialog.accept());
  await drop(page, [await pictureFile(page, info.outputPath("late.png"), 3000, 3000, true)], spot);
  await overlay.getByRole("button", { name: "done", exact: true }).click();
  await expect(overlay.getByRole("button", { name: "✎ touch up" })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(pictures(graph)).toHaveCount(0);
  expect(await saved()).toBe(SERVICES_DIAGRAM);
  expect(errors).toEqual([]);
});
