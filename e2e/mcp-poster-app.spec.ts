/**
 * The posters extension's editor as an MCP Apps host draws it (mcp-poster-host.ts): editing
 * the text, styles and layout the model wrote. Pictures, shapes and text boxes the person adds
 * are in mcp-poster-elements.spec.ts.
 *
 * Needs the view built (`npm run build:viewer-poster --workspace @pi-outpost/mcp-apps`).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { pageOf, readPage } from "@pi-outpost/posters/format";
import { POSTER_EXAMPLE } from "@pi-outpost/posters/guide";
import { readAllZipEntries } from "@pi-outpost/office/zip.ts";
import { canvasFrame, hostLog, json, rewrite, usePosterHost } from "./mcp-poster-host.ts";
import { exportPoster, readPosterPdf } from "./posterExport.ts";

const { callTool, createPoster, show, folder } = usePosterHost();

// openlore: scenario=ThePageFitsWhenOpened spec=poster-editor
test("ThePageFitsWhenOpened: the whole page is in view, its CSS-variable colours drawn", async ({ page }) => {
  const id = await createPoster("Fits when opened");
  const { view } = await show(page, id);
  const area = (await view.locator(".poster-canvas").boundingBox())!;
  const frame = (await view.locator("iframe.gjs-frame").boundingBox())!;
  const pageBox = await (await canvasFrame(page)).evaluate(() => {
    const wrapper = document.querySelector('[data-gjs-type="wrapper"]')!.getBoundingClientRect();
    return { width: wrapper.width, height: wrapper.height };
  });
  // The page, at the zoom fit chose, lies inside the visible canvas area.
  const zoom = frame.width / 794;
  expect(frame.y).toBeGreaterThanOrEqual(area.y - 1);
  expect(frame.y + pageBox.height * zoom).toBeLessThanOrEqual(area.y + area.height + 1);
  expect(frame.x).toBeGreaterThanOrEqual(area.x - 1);
  expect(frame.x + frame.width).toBeLessThanOrEqual(area.x + area.width + 1);
  // Colours given through var(--c) are drawn, not dropped by the parser.
  const border = await (await canvasFrame(page)).evaluate(() => getComputedStyle(document.querySelector(".rule.c2")!).borderTopColor);
  expect(border).toBe("rgb(79, 195, 247)");
});

// openlore: scenario=ALongerTextRewraps spec=poster-editor
// openlore: scenario=TheModelReadsTheTouchUps spec=poster-editor
test("ALongerTextRewraps and TheModelReadsTheTouchUps: the text wraps in its card, and saving reaches the model", async ({ page }) => {
  const id = await createPoster("Rewraps");
  const { view, canvas } = await show(page, id);
  await rewrite(page, canvas, ".rule.c3 h2", "I am kind and I respect everyone in our class");
  const fit = await (await canvasFrame(page)).evaluate(() => {
    const card = document.querySelector(".rule.c3")!;
    const title = card.querySelector("h2")!;
    const cardBox = card.getBoundingClientRect();
    const titleBox = title.getBoundingClientRect();
    // More than one line: a single line of 32 px type is under 1.5 times its size.
    return { wrapped: titleBox.height > parseFloat(getComputedStyle(title).fontSize) * 1.5, inside: titleBox.right <= cardBox.right + 0.5, overflow: card.scrollWidth > card.clientWidth };
  });
  expect(fit.inside).toBe(true);
  expect(fit.overflow).toBe(false);
  expect(fit.wrapped).toBe(true);
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toHaveText(/Saved \(revision 2\)\. Claude will start from this version\./);
  const read = json(await callTool("get_poster", { id }));
  expect(read.revision).toBe(2);
  expect(read.last_changed_by).toBe("the user, in the editor");
  expect(read.html).toContain("I am kind and I respect everyone in our class");
});

// openlore: scenario=APictogramIsMoved spec=poster-editor
test("APictogramIsMoved: a dragged pictogram moves by the distance dragged, the others stay", async ({ page }) => {
  const id = await createPoster("Moves");
  const { view, canvas } = await show(page, id);
  const positions = async () => (await canvasFrame(page)).evaluate(() => [...document.querySelectorAll(".star, .icon")].map((element) => element.getBoundingClientRect()).map(({ x, y }) => [Math.round(x), Math.round(y)]));
  const before = await positions();
  const star = canvas.locator(".star").first();
  await star.click();
  const box = (await star.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  const after = await positions();
  const zoom = ((await view.locator("iframe.gjs-frame").boundingBox())!.width) / 794;
  // In page pixels, the star moved by the screen distance over the zoom.
  expect(after[0]![0]! - before[0]![0]!).toBeCloseTo(60 / zoom, -1);
  expect(after[0]![1]! - before[0]![1]!).toBeCloseTo(40 / zoom, -1);
  expect(after.slice(1)).toEqual(before.slice(1));
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toHaveText(/Saved/);
  expect(json(await callTool("get_poster", { id })).css).toMatch(/translate/);
});

// openlore: scenario=AColourChangeTouchesOneElement spec=poster-editor
test("AColourChangeTouchesOneElement: a background set in the style panel changes that card only", async ({ page }) => {
  const id = await createPoster("One colour");
  const { view, canvas } = await show(page, id);
  await canvas.locator(".rule.c2").click({ position: { x: 6, y: 6 } });
  // The style panel styles what is selected: a click that missed the card must fail here, by name.
  await expect.poll(async () => (await canvasFrame(page)).evaluate(() => document.querySelector(".gjs-selected")?.className ?? "")).toMatch(/\brule c2\b/);
  await view.locator('button[data-action="style"]').click();
  const input = view.locator(".gjs-sm-property__background-color input").first();
  await input.fill("#ff0000");
  await input.press("Enter");
  // The style manager applies the value asynchronously: read it once it has landed, not right after Enter.
  const backgrounds = async () => (await canvasFrame(page)).evaluate(() => [...document.querySelectorAll(".rule")].map((card) => getComputedStyle(card).backgroundColor));
  await expect.poll(backgrounds).toEqual(["rgb(255, 255, 255)", "rgb(255, 0, 0)", "rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
});

// openlore: scenario=AnEditIsUndone spec=poster-editor
test("AnEditIsUndone: undo puts the text back", async ({ page }) => {
  const id = await createPoster("Undo");
  const { view, canvas } = await show(page, id);
  await rewrite(page, canvas, ".rule.c1 h2", "Changed");
  await expect(canvas.locator(".rule.c1 h2")).toHaveText("Changed");
  await view.locator('button[data-action="undo"]').click();
  await expect(canvas.locator(".rule.c1 h2")).toHaveText("I raise my hand");
  await view.locator('button[data-action="redo"]').click();
  await expect(canvas.locator(".rule.c1 h2")).toHaveText("Changed");
});

// openlore: scenario=TheModelChangedThePosterMeanwhile spec=poster-editor
test("TheModelChangedThePosterMeanwhile: a stale save is refused, naming the newer revision, which is kept", async ({ page }) => {
  const id = await createPoster("Stale");
  const { view, canvas } = await show(page, id);
  const read = json(await callTool("get_poster", { id }));
  await callTool("update_poster", { id, base_revision: 1, html: (read.html as string).replace("Together", "Model's motto"), css: read.css, format: "A4-portrait" });
  await rewrite(page, canvas, ".rule.c1 h2", "My edit");
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toHaveText(/Not saved: .*revision 2.*made by the model/);
  const now = json(await callTool("get_poster", { id }));
  expect(now.revision).toBe(2);
  expect(now.html).toContain("Model's motto");
  expect(now.html).not.toContain("My edit");
});

// openlore: scenario=InlineThePageHasTheRoom spec=poster-editor
// openlore: scenario=InlineTheEditorIsSeen spec=poster-editor
test("InlineThePageHasTheRoom and InlineTheEditorIsSeen: inline, the panel is closed and the editor keeps its own height", async ({ page }) => {
  const id = await createPoster("Inline");
  const { view } = await show(page, id);
  await expect(view.locator(".poster-side")).toBeHidden();
  // Claude reads the frame's height from the page itself.
  const ownHeight = await page.frames().find((frame) => frame.parentFrame() === page.mainFrame())!.evaluate(() => document.documentElement.scrollHeight);
  expect(ownHeight).toBeGreaterThanOrEqual(760);
  await view.locator('button[data-action="style"]').click();
  await expect(view.locator(".poster-side")).toBeVisible();
  await view.locator('button[data-action="style"]').click();
  await expect(view.locator(".poster-side")).toBeHidden();
  // Full screen opens it, and leaves room above Claude's reply bar.
  await view.locator('button[data-action="fullscreen"]').click();
  await expect.poll(async () => (await hostLog(page)).filter((entry) => entry.method === "ui/request-display-mode").map((entry) => entry.params.mode)).toEqual(["fullscreen"]);
  await expect(view.locator(".poster-side")).toBeVisible();
  const padding = await page.frames().find((frame) => frame.parentFrame() === page.mainFrame())!.evaluate(() => getComputedStyle(document.querySelector(".poster-shell")!).paddingBottom);
  expect(padding).toBe("96px");
});

// openlore: scenario=FullScreenLeavesTheReplyBarClear spec=poster-editor
test("FullScreenLeavesTheReplyBarClear: in full screen the editor ends 96 px above the window's bottom", async ({ page }) => {
  const id = await createPoster("Full screen");
  const { view } = await show(page, id);
  await view.locator('button[data-action="fullscreen"]').click();
  await page.evaluate(() => ((document.getElementById("view") as HTMLIFrameElement).style.height = "900px"));
  const viewFrame = page.frames().find((frame) => frame.parentFrame() === page.mainFrame())!;
  await expect.poll(() => viewFrame.evaluate(() => document.documentElement.dataset.display)).toBe("fullscreen");
  const bottom = await viewFrame.evaluate(() => ({ status: document.querySelector(".poster-status")!.getBoundingClientRect().bottom, window: innerHeight }));
  expect(bottom.window - bottom.status).toBeGreaterThanOrEqual(95);
});

// openlore: scenario=TheThemeChangesWhileOpen spec=poster-editor
test("TheThemeChangesWhileOpen: the editor turns dark, the poster keeps its colours", async ({ page }) => {
  const id = await createPoster("Theme");
  const { view } = await show(page, id);
  const barBefore = await view.locator(".poster-bar").evaluate((bar) => getComputedStyle(bar.closest("body")!).backgroundColor);
  const posterBefore = await (await canvasFrame(page)).evaluate(() => getComputedStyle(document.querySelector(".poster")!).backgroundColor);
  await page.evaluate(() => window.setHostTheme("dark"));
  await expect.poll(() => view.locator(".poster-bar").evaluate((bar) => getComputedStyle(bar.closest("body")!).backgroundColor)).not.toBe(barBefore);
  expect(await (await canvasFrame(page)).evaluate(() => getComputedStyle(document.querySelector(".poster")!).backgroundColor)).toBe(posterBefore);
});

// openlore: scenario=TheBottomOfAZoomedPageIsReachable spec=poster-editor
test("TheBottomOfAZoomedPageIsReachable: scrolling over a zoomed page brings its bottom into view", async ({ page }) => {
  const id = await createPoster("Scroll");
  const { view, canvas } = await show(page, id);
  await view.locator('button[data-action="zoom-in"]').click();
  await view.locator('button[data-action="zoom-in"]').click();
  await view.locator('button[data-action="zoom-in"]').click();
  const area = (await view.locator(".poster-canvas").boundingBox())!;
  const motto = canvas.locator(".motto");
  const below = async () => (await motto.boundingBox())!.y > area.y + area.height;
  expect(await below()).toBe(true);
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  for (let i = 0; i < 30 && (await below()); i++) await page.mouse.wheel(0, 200);
  const box = (await motto.boundingBox())!;
  expect(box.y).toBeLessThan(area.y + area.height);
  expect(box.y).toBeGreaterThan(area.y);
});

// openlore: scenario=AWordExportIsDownloaded spec=mcp-poster-app
// openlore: scenario=TheExportMatchesTheEditor spec=poster-documents
test("AWordExportIsDownloaded and TheExportMatchesTheEditor: kept in the folder, downloaded under the poster's name, unsaved edits included", async ({ page }) => {
  const id = await createPoster("Prepositions of Place");
  const { view, canvas } = await show(page, id);
  await exportPoster(view, "word");
  await expect(view.locator(".poster-status")).toHaveText(/Downloaded, and kept in your posters folder as "Prepositions of Place\.docx"\./, { timeout: 30_000 });
  await rewrite(page, canvas, ".rule.c1 h2", "An edit that was never saved");
  await exportPoster(view, "word");
  await expect(view.locator(".poster-status")).toHaveText(/as "Prepositions of Place \(2\)\.docx"/, { timeout: 30_000 });
  const downloads = (await hostLog(page)).filter((entry) => entry.method === "ui/download-file");
  const resources = downloads.map((entry) => (entry.params.contents as Array<{ resource: { uri: string; mimeType: string; blob: string } }>)[0]!.resource);
  expect(resources.map((resource) => resource.uri)).toEqual(["file:///Prepositions of Place.docx", "file:///Prepositions of Place.docx"]);
  expect(resources[0]!.mimeType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const limits = { maxEntries: 50, maxInflatedBytes: 60_000_000, maxTotalBytes: 100_000_000 };
  const picture = (bytes: Buffer) => readAllZipEntries(bytes, limits).get("word/media/poster.png")!;
  const first = picture(await fs.readFile(path.join(folder(), "Prepositions of Place.docx")));
  const second = picture(await fs.readFile(path.join(folder(), "Prepositions of Place (2).docx")));
  expect(first.readUInt32BE(16)).toBe(2481);
  expect(first.readUInt32BE(20)).toBe(3509);
  // The unsaved edit is in the second picture: the two differ, and the poster was never saved.
  expect(first.equals(second)).toBe(false);
  expect(json(await callTool("get_poster", { id })).revision).toBe(1);
  // The HTML export holds the edited text itself.
  await exportPoster(view, "html");
  await expect.poll(async () => (await hostLog(page)).filter((entry) => entry.method === "ui/download-file").length).toBe(3);
  const html = ((await hostLog(page)).filter((entry) => entry.method === "ui/download-file")[2]!.params.contents as Array<{ resource: { blob: string } }>)[0]!.resource.blob;
  expect(Buffer.from(html, "base64").toString("utf8")).toContain("An edit that was never saved");
});

// openlore: scenario=APdfIsKeptAndDownloaded spec=mcp-poster-app
test("APdfIsKeptAndDownloaded: in the folder and through the host, the same bytes, numbered the second time", async ({ page }) => {
  const id = await createPoster("Rules to print");
  const { view } = await show(page, id);
  await exportPoster(view, "pdf");
  await expect(view.locator(".poster-status")).toHaveText('Downloaded, and kept in your posters folder as "Rules to print.pdf".', { timeout: 30_000 });
  await exportPoster(view, "pdf");
  await expect(view.locator(".poster-status")).toHaveText(/as "Rules to print \(2\)\.pdf"/, { timeout: 30_000 });
  const download = (await hostLog(page)).find((entry) => entry.method === "ui/download-file")!;
  const { resource } = (download.params.contents as Array<{ resource: { uri: string; mimeType: string; blob: string } }>)[0]!;
  expect([resource.uri, resource.mimeType]).toEqual(["file:///Rules to print.pdf", "application/pdf"]);
  const kept = await fs.readFile(path.join(folder(), "Rules to print.pdf"));
  expect(kept.equals(Buffer.from(resource.blob, "base64"))).toBe(true);
  expect((await readPosterPdf(kept)).title).toBe("Rules to print");
});

test("Monkey: double-clicking Save adds one revision; theme, full screen and export during a save change nothing saved", async ({ page }) => {
  const id = await createPoster("Monkey");
  const { view, canvas } = await show(page, id);
  await rewrite(page, canvas, ".rule.c4 h2", "Double save");
  await view.locator('button[data-action="save"]').dblclick();
  await page.evaluate(() => window.setHostTheme("dark"));
  await view.locator('button[data-action="fullscreen"]').click();
  await exportPoster(view, "powerpoint");
  await expect(view.locator(".poster-status")).toHaveText(/Downloaded|kept/, { timeout: 30_000 });
  const read = json(await callTool("get_poster", { id }));
  expect(read.revision).toBe(2);
  expect(read.html).toContain("Double save");
  const saves = (await hostLog(page)).filter((entry) => entry.method === "tools/call" && (entry.params as { name: string }).name === "save_poster");
  expect(saves.length).toBe(1);
  // A second save from the same card goes from the revision it saved, not the one it opened.
  await rewrite(page, canvas, ".rule.c4 h2", "Saved twice in a row");
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toHaveText(/Saved \(revision 3\)/);
});

// openlore: scenario=ADroppedPosterIsRetouched spec=mcp-poster-app
test("ADroppedPosterIsRetouched: a file put in the folder by hand is corrected and saved in place", async ({ page }) => {
  const file = path.join(folder(), "Dropped by hand.poster.html");
  await fs.writeFile(file, pageOf("Dropped by hand", POSTER_EXAMPLE));
  const listed = json(await callTool("list_posters", {})).posters as Array<{ id: string; file: string }>;
  const id = listed.find((entry) => entry.file === "Dropped by hand.poster.html")!.id;
  const { view, canvas } = await show(page, id);
  await rewrite(page, canvas, ".rule.c3 h2", "Corrected by hand");
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toHaveText(/Saved \(revision 2\)\./);
  expect(readPage(await fs.readFile(file, "utf8")).html).toContain("Corrected by hand");
  expect((await fs.readdir(folder())).filter((name) => name.startsWith("Dropped by hand"))).toEqual(["Dropped by hand.poster.html"]);
  expect(json(await callTool("get_poster", { id, revision: 1 })).html).toBe(POSTER_EXAMPLE.html);
});
