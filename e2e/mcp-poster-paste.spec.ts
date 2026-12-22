/**
 * Copying and pasting in the posters extension's editor (poster-elements), in the MCP host frame
 * Claude Desktop uses (mcp-poster-host.ts): real key presses and the browser's real clipboard,
 * filled from another page as another application would.
 *
 * Needs the view built (`npm run build:viewer-poster --workspace @pi-outpost/mcp-apps`).
 */
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { canvasFrame, json, usePosterHost } from "./mcp-poster-host.ts";

const { callTool, createPoster, show } = usePosterHost();

const LESSON = {
  html: `<div class="poster"><h1 class="title">Bonfire Night</h1><div class="grid"><div class="cell c1"><h2>Fire</h2><img class="slot" data-poster-picture="fire" alt="fire"></div><div class="cell c2"><h2>Guy</h2><p class="note">A dummy</p></div></div></div>`,
  css: `.poster { width: 100%; height: 100%; padding: 40px; font-family: Verdana, sans-serif; background: #fffdf7; }
.title { margin: 0; font-size: 48px; color: #2b4c7e; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
.cell { height: 400px; border: 4px solid #2b4c7e; }
.cell .note { font-size: 28px; color: #00695c; }
.slot { width: 260px; height: 260px; border: 3px dashed #9fb3cf; background: #eef3fa; }`,
};

/** Two sentences and a list as Word writes them, in a font its stylesheet names. */
const word = (font = "OpenDyslexic") => `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator content="Microsoft Word 15"><style><!--
 @import url("https://example.org/word.css");
 @font-face {font-family:${font}; panose-1:0 0 5 0 0 0 0 0 0 0;}
 p.MsoNormal {margin:0cm; font-size:12.0pt; font-family:${font}; mso-fareast-language:EN-US;}
--></style></head><body lang=FR><!--StartFragment--><p class=MsoNormal>People light a <b>big fire</b>.<o:p></o:p></p>
<p class=MsoNormal>They set <span style='color:#C00000'>fireworks</span>!<o:p></o:p></p>
<p class=MsoNormal style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>dummy<o:p></o:p></p><!--EndFragment--></body></html>`;

/** Another application: a page of a secure origin that fills the clipboard. */
async function otherApplication(page: Page) {
  const other = await page.context().newPage();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await other.route("http://127.0.0.1:9/", (route) => route.fulfill({ contentType: "text/html", body: "<body>other</body>" }));
  await other.goto("http://127.0.0.1:9/");
  return {
    async copies(data: Record<string, string>) {
      await other.bringToFront();
      // Through a copy event: the clipboard API would clean the markup, which Word does not.
      await other.evaluate((wanted) => {
        document.addEventListener("copy", (event) => {
          event.preventDefault();
          for (const [type, value] of Object.entries(wanted)) event.clipboardData!.setData(type, value);
        }, { once: true });
      }, data);
      await other.keyboard.press("ControlOrMeta+C");
      await page.bringToFront();
    },
    async copiesPicture(width: number, height: number, colour: string) {
      await other.bringToFront();
      await other.evaluate(async (asked) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: asked.width, height: asked.height });
        const context = canvas.getContext("2d")!;
        context.fillStyle = asked.colour;
        context.fillRect(0, 0, asked.width, asked.height);
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      }, { width, height, colour });
      await page.bringToFront();
    },
  };
}

const paste = (page: Page) => page.keyboard.press("ControlOrMeta+V");
const status = (view: FrameLocator) => view.locator(".poster-status");

async function box(page: Page, selector: string) {
  return (await canvasFrame(page)).evaluate((wanted) => {
    const { x, y, width, height } = document.querySelector(wanted)!.getBoundingClientRect();
    return { x, y, width, height };
  }, selector);
}

async function saved(view: FrameLocator, id: string) {
  await view.locator('button[data-action="save"]').click();
  await expect(status(view)).toHaveText(/Saved/);
  return json(await callTool("get_poster", { id })) as { html: string; css: string };
}

// openlore: scenario=TextIsPastedOnThePage spec=poster-elements
// openlore: scenario=WordTextKeepsItsLook spec=poster-elements
test("TextIsPastedOnThePage and WordTextKeepsItsLook: a Word passage becomes a text box in its font, size and colours, kept when saved and reopened", async ({ page }) => {
  const id = await createPoster("Word text", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  const before = await box(page, ".grid");
  await other.copies({ "text/html": word(), "text/plain": "People light a big fire." });
  await canvas.locator(".title").click();
  await paste(page);
  const pasted = canvas.locator(".poster-text");
  await expect(pasted).toHaveCount(1);
  await expect(status(view)).toContainText("Text pasted.");
  const look = () => pasted.evaluate((element) => {
    const style = getComputedStyle(element);
    const colourOf = (text: string) => {
      const found = [...element.querySelectorAll("*")].findLast((candidate) => candidate.textContent === text)!;
      return { color: getComputedStyle(found).color, weight: getComputedStyle(found).fontWeight };
    };
    return { text: (element as HTMLElement).innerText.replace(/\r/g, ""), font: style.fontFamily, size: style.fontSize, bold: colourOf("big fire").weight, red: colourOf("fireworks").color };
  });
  const expected = { text: "People light a big fire.\nThey set fireworks!\n• dummy", font: "OpenDyslexic, sans-serif", size: "16px", bold: "700", red: "rgb(192, 0, 0)" };
  expect(await look()).toEqual(expected);
  expect(await box(page, ".grid")).toEqual(before);
  const placed = await box(page, ".poster-text");
  expect(placed.x + placed.width / 2).toBeCloseTo(397, -1);
  expect(placed.y + placed.height / 2).toBeCloseTo(1123 / 2, -1);
  const poster = await saved(view, id);
  expect(poster.html).toContain("They set");
  expect(poster.html + poster.css).not.toMatch(/Mso|mso-|<o:p/);
  // One undo takes the whole paste back.
  await view.locator('button[data-action="undo"]').click();
  await expect(pasted).toHaveCount(0);
  await expect(canvas.locator(".title")).toHaveText("Bonfire Night");
  await view.locator('button[data-action="redo"]').click();
  await expect(pasted).toHaveCount(1);
  expect(await look()).toEqual(expected);
});

// openlore: scenario=APastedTextIsOneBlock spec=poster-elements
test("APastedTextIsOneBlock: a press on its bold words selects the box, which moves whole, and its font changes in Format", async ({ page }) => {
  const id = await createPoster("One block", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copies({ "text/html": word() });
  await canvas.locator(".title").click();
  await paste(page);
  await canvas.locator(".title").click();
  await canvas.getByText("big fire", { exact: true }).click();
  await expect(canvas.locator(".poster-text")).toHaveClass(/gjs-selected/);
  await view.locator('button[data-action="style"]').click();
  const font = view.locator(".gjs-sm-property__font-family select");
  await expect(font.locator("option:checked")).toHaveText("OpenDyslexic");
  await font.selectOption({ label: "Verdana" });
  await expect.poll(() => canvas.getByText("big fire", { exact: true }).evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Verdana");
});

// openlore: scenario=TextIsPastedIntoATextBeingCorrected spec=poster-elements
test("TextIsPastedIntoATextBeingCorrected: at the cursor, in Word's font, at the text's own size and colour, saved whole", async ({ page }) => {
  const id = await createPoster("Into a text", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copies({ "text/html": word() });
  const note = canvas.locator(".note");
  await note.click();
  await note.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await paste(page);
  await expect(note).toContainText("People light a big fire.");
  await canvas.locator(".title").click();
  await expect(canvas.locator(".poster-text")).toHaveCount(0);
  const read = await note.evaluate((element) => {
    const bold = [...element.querySelectorAll("*")].findLast((candidate) => candidate.textContent === "big fire")!;
    const style = getComputedStyle(bold);
    return { text: (element as HTMLElement).innerText, font: style.fontFamily, size: style.fontSize, color: style.color, weight: style.fontWeight };
  });
  expect(read).toEqual({ text: "People light a big fire.\nThey set fireworks!\n• dummy", font: "OpenDyslexic, sans-serif", size: "28px", color: "rgb(0, 105, 92)", weight: "700" });
  const poster = await saved(view, id);
  expect(poster.html).toMatch(/<p[^>]*class="note"[^>]*>(?:(?!<\/p>)[\s\S])*dummy(?:(?!<\/p>)[\s\S])*<\/p>/);
  expect(poster.html + poster.css).not.toMatch(/Mso|mso-/);
});

// openlore: scenario=APictureIsPastedOnThePage spec=poster-elements
// openlore: scenario=APictureIsPastedIntoTheSelectedSlot spec=poster-elements
test("APictureIsPastedOnThePage and APictureIsPastedIntoTheSelectedSlot: into the empty frame, then two in a row on the page, none replaced", async ({ page }) => {
  const id = await createPoster("Pictures", LESSON);
  const { canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copiesPicture(2400, 1200, "#e65100");
  await canvas.locator(".slot").click();
  await paste(page);
  await expect(canvas.locator('.slot[src^="data:image/png"]')).toHaveCount(1);
  const filled = await canvas.locator(".slot").evaluate((slot: HTMLImageElement) => ({ natural: [slot.naturalWidth, slot.naturalHeight], border: getComputedStyle(slot).borderTopStyle }));
  expect(filled).toEqual({ natural: [1200, 600], border: "none" });
  const slotPicture = await canvas.locator(".slot").getAttribute("src");
  await other.copiesPicture(300, 300, "#2e7d32");
  await paste(page);
  const loose = canvas.locator("img:not(.slot)");
  await expect(loose).toHaveCount(1);
  await other.copiesPicture(300, 300, "#1565c0");
  await paste(page);
  await expect(loose).toHaveCount(2);
  expect(await canvas.locator(".slot").getAttribute("src")).toBe(slotPicture);
  const [first, second] = await loose.evaluateAll((pictures) => pictures.map((picture) => picture.getBoundingClientRect().x));
  expect(second).not.toBe(first);
});

// openlore: scenario=APicturePastedWhileCorrectingGoesOnThePage spec=poster-elements
test("APicturePastedWhileCorrectingGoesOnThePage: the text keeps its words and holds no picture", async ({ page }) => {
  const id = await createPoster("Picture while typing", LESSON);
  const { canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copiesPicture(300, 300, "#2e7d32");
  await canvas.locator(".note").click();
  await canvas.locator(".note").dblclick();
  await paste(page);
  await expect(canvas.locator("img:not(.slot)")).toHaveCount(1);
  await expect(canvas.locator(".note img")).toHaveCount(0);
  await expect(canvas.locator(".note")).toHaveText("A dummy");
});

// openlore: scenario=WhatCouldNotComeAlongIsSaid spec=poster-elements
test("WhatCouldNotComeAlongIsSaid: a missing font, pictures inside the text, and a clipboard with nothing usable", async ({ page }) => {
  const id = await createPoster("Left out", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copies({ "text/html": word("NoSuchFont").replace("<!--EndFragment-->", '<p class=MsoNormal><img src="file:///tmp/clip_image001.png"></p><!--EndFragment-->') });
  await canvas.locator(".title").click();
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(1);
  await expect(status(view)).toContainText("NoSuchFont is not installed on this computer");
  await expect(status(view)).toContainText("copy and paste each one on its own");
  // Taller than the page: from its top, not centred beyond it.
  await other.copies({ "text/plain": Array.from({ length: 90 }, (_, line) => `Line ${line}`).join("\n") });
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(2);
  await expect(status(view)).toContainText("taller than the page");
  expect((await canvas.locator(".poster-text").last().evaluate((text) => text.getBoundingClientRect().y))).toBe(0);
  await other.copies({ "application/x-nothing": "x" });
  await paste(page);
  await expect(status(view)).toContainText("Nothing to paste here");
  await expect(canvas.locator(".poster-text")).toHaveCount(2);
});

// openlore: scenario=ACopiedElementIsAddedBesideIt spec=poster-elements
// openlore: scenario=WhatWasCopiedLastIsPasted spec=poster-elements
test("ACopiedElementIsAddedBesideIt and WhatWasCopiedLastIsPasted: each copy steps aside, the layout stays, and text copied since wins", async ({ page }) => {
  const id = await createPoster("Duplicate", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  const second = await box(page, ".c2");
  await canvas.locator(".c1").click({ position: { x: 8, y: 8 } });
  await page.keyboard.press("ControlOrMeta+C");
  await expect(status(view)).toContainText("Copied");
  const original = await box(page, ".c1");
  await paste(page);
  await paste(page);
  await expect(canvas.locator(".c1")).toHaveCount(3);
  const places = await canvas.locator(".c1").evaluateAll((cells) => cells.map((cell) => {
    const { x, y, width, height } = cell.getBoundingClientRect();
    return { x, y, width, height };
  }));
  for (const [index, place] of places.entries()) {
    expect(place.x).toBeCloseTo(original.x + 24 * index, -0.5);
    expect(place.y).toBeCloseTo(original.y + 24 * index, -0.5);
    expect(place.width).toBeCloseTo(original.width, -0.5);
    expect(place.height).toBeCloseTo(original.height, -0.5);
  }
  expect(await box(page, ".c2")).toEqual(second);
  await other.copies({ "text/plain": "Remember, remember" });
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveText("Remember, remember");
  await expect(canvas.locator(".c1")).toHaveCount(3);
});

// openlore: scenario=ACopiedThenDeletedElementIsPasted spec=poster-elements
test("ACopiedThenDeletedElementIsPasted: a recoloured, moved shape copied and deleted comes back as it was", async ({ page }) => {
  const id = await createPoster("Copy, delete, paste", LESSON);
  const { view, canvas } = await show(page, id);
  await view.locator('button[data-action="insert"]').click();
  await view.locator('[data-insert="shape:star"]').click();
  await view.locator('button[data-action="style"]').click();
  const fill = view.locator(".gjs-sm-property").filter({ hasText: "Fill" }).locator("input").first();
  await fill.fill("#2e7d32");
  await fill.press("Enter");
  const before = await box(page, ".poster-shape");
  await canvas.locator(".poster-shape").click();
  await page.keyboard.press("ControlOrMeta+C");
  await page.keyboard.press("Delete");
  await expect(canvas.locator(".poster-shape")).toHaveCount(0);
  await paste(page);
  await expect(canvas.locator(".poster-shape")).toHaveCount(1);
  const after = await box(page, ".poster-shape");
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  expect(await canvas.locator(".poster-shape svg > *").evaluate((shape) => getComputedStyle(shape).fill)).toBe("rgb(46, 125, 50)");
});

// openlore: scenario=AFieldTakesItsOwnPaste spec=poster-elements
// openlore: scenario=OpenDyslexicIsOffered spec=poster-elements
test("AFieldTakesItsOwnPaste and OpenDyslexicIsOffered: a colour pasted in Format changes the colour, and the title takes the font", async ({ page }) => {
  const id = await createPoster("Format fields", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  await canvas.locator(".title").click();
  await view.locator('button[data-action="style"]').click();
  await other.copies({ "text/plain": "#2e7d32" });
  const colour = view.locator(".gjs-sm-property__color input").first();
  await colour.click();
  await page.keyboard.press("ControlOrMeta+A");
  await paste(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => canvas.locator(".title").evaluate((title) => getComputedStyle(title).color)).toBe("rgb(46, 125, 50)");
  await expect(canvas.locator(".poster-text")).toHaveCount(0);
  await view.locator(".gjs-sm-property__font-family select").selectOption({ label: "OpenDyslexic" });
  await expect.poll(() => canvas.locator(".title").evaluate((title) => getComputedStyle(title).fontFamily)).toContain("OpenDyslexic");
});

// openlore: scenario=ThePressOnAPictureTakesTheKeyboard spec=poster-elements
test("ThePressOnAPictureTakesTheKeyboard: with the keyboard in the host's message box, a pressed frame takes the paste", async ({ page }) => {
  const id = await createPoster("Message box", LESSON);
  const { canvas } = await show(page, id);
  const other = await otherApplication(page);
  await page.evaluate(() => {
    const message = Object.assign(document.createElement("textarea"), { id: "message" });
    message.style.cssText = "position:fixed;right:0;bottom:0";
    document.body.append(message);
  });
  await other.copiesPicture(300, 300, "#2e7d32");
  await page.locator("#message").click();
  await canvas.locator(".slot").click();
  await paste(page);
  await expect(canvas.locator('.slot[src^="data:image/png"]')).toHaveCount(1);
});

test("Monkey: pastes in a burst, a copy pasted after an undo, a paste in the middle of a picture's scaling, a menu left open", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const id = await createPoster("Monkey paste", LESSON);
  const { view, canvas } = await show(page, id);
  const other = await otherApplication(page);
  await other.copies({ "text/html": word() });
  await canvas.locator(".title").click();
  for (let press = 0; press < 5; press += 1) await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(5);
  // One more, apart: GrapesJS undoes together what is done within one turn of the page's loop.
  await page.waitForTimeout(300);
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(6);
  // Copied, undone, then pasted: its original is gone.
  await page.keyboard.press("ControlOrMeta+C");
  await view.locator('button[data-action="undo"]').click();
  await expect(canvas.locator(".poster-text")).toHaveCount(5);
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(6);
  // A big picture, then text before it is scaled, with the Insert menu open.
  await other.copiesPicture(4000, 3000, "#e65100");
  await view.locator('button[data-action="insert"]').click();
  await paste(page);
  await other.copies({ "text/plain": "Guy" });
  await paste(page);
  await expect(canvas.locator(".poster-text")).toHaveCount(7);
  await expect(canvas.locator("img:not(.slot)")).toHaveCount(1);
  await expect(canvas.locator(".slot")).not.toHaveAttribute("src", /png/);
  await canvas.locator(".title").click();
  const poster = await saved(view, id);
  expect(poster.html.match(/poster-text/g)).toHaveLength(7);
  expect(errors).toEqual([]);
});
