/**
 * Correcting texts that stand beside something else, in the posters extension's editor
 * (poster-editor): a box to tick, an icon, a picture, or in a table's cell.
 *
 * Needs the view built (`npm run build:viewer-poster --workspace @pi-outpost/mcp-apps`).
 */
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { canvasFrame, json, usePosterHost } from "./mcp-poster-host.ts";

const { callTool, createPoster, show } = usePosterHost();

const DOT = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Ccircle cx='20' cy='20' r='18'/%3E%3C/svg%3E";

const WORKSHEET = {
  html: `<div class="page"><h2 class="title">Guy Fawkes</h2>
<div class="list">
<p class="tick"><span class="ans"></span>London Houses of Parliament</p>
<p class="other"><span class="ans"></span>Barrels of gunpowder</p>
</div>
<table><tr><th class="head">Verb</th><td class="cell">decide</td><td class="ticked"><span class="ans"></span>hide</td></tr></table>
<p class="icon"><svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#b4440e"/></svg> Light a bonfire</p>
<p class="pictured"><img class="photo" src="${DOT}" alt="dot"> A barrel</p>
<video class="film" width="60" height="40">No video here</video>
<div class="row"><span class="caption">Caption:</span><span class="line"></span></div>
</div>`,
  css: `.page { padding: 30px; font-family: Verdana, sans-serif; font-size: 20px; }
.ans { display: inline-block; width: 30px; height: 18px; border: 1.5px solid #555; margin-right: 6px; }
.photo { width: 40px; height: 40px; }
td, th { border: 1px solid #555; padding: 8px 20px; }
.row { display: flex; gap: 8px; } .line { flex: 1; border-bottom: 1.5px dotted #555; }`,
};

/** Double-clicks its last word to open the text, then types `text` over that word, selected from its end with the keyboard. */
async function correctLastWord(page: Page, canvas: FrameLocator, selector: string, text: string) {
  const word = await (await canvasFrame(page)).evaluate((wanted) => {
    const holder = document.querySelector(wanted)!;
    const words = [...holder.childNodes].findLast((node) => node.nodeType === 3 && node.textContent!.trim() !== "")!;
    const range = document.createRange();
    range.setStart(words, words.textContent!.trimEnd().lastIndexOf(" ") + 1);
    range.setEnd(words, words.textContent!.trimEnd().length);
    const at = range.getBoundingClientRect(), around = holder.getBoundingClientRect();
    return { x: at.x + at.width / 2 - around.x, y: at.y + at.height / 2 - around.y, end: at.right - 1 - around.x, letters: range.toString().length, width: around.width };
  }, selector);
  const holder = canvas.locator(selector);
  // The page is drawn smaller than it is
  const zoom = (await holder.boundingBox())!.width / word.width;
  await holder.dblclick({ position: { x: word.x * zoom, y: word.y * zoom } });
  await expect(holder).toHaveAttribute("contenteditable", "true");
  // Later than a third click of the same series, which would select the whole line
  await page.waitForTimeout(600);
  await holder.click({ position: { x: word.end * zoom, y: word.y * zoom } });
  for (let letter = 0; letter < word.letters; letter++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.type(text);
  await canvas.locator(".title").click();
  await expect(holder).not.toHaveAttribute("contenteditable", "true");
}

// openlore: scenario=ATextBesideABoxIsCorrected spec=poster-editor
test("ATextBesideABoxIsCorrected: beside a box to tick, an icon or a picture, and in a table's cell; what stands beside it is kept, saved and undone", async ({ page }) => {
  const id = await createPoster("Worksheet", WORKSHEET);
  const { view, canvas } = await show(page, id);
  await correctLastWord(page, canvas, ".tick", "Westminster");
  await expect(canvas.locator(".tick")).toHaveText("London Houses of Westminster");
  await expect(canvas.locator(".tick > .ans")).toBeVisible();
  // One undo, as for any text
  await view.locator('button[data-action="undo"]').click();
  await expect(canvas.locator(".tick")).toHaveText("London Houses of Parliament");
  await view.locator('button[data-action="redo"]').click();

  for (const [selector, text] of [[".head", "Verbs"], [".cell", "chose"], [".ticked", "hid"], [".icon", "fire"], [".pictured", "cellar"]] as const) await correctLastWord(page, canvas, selector, text);
  await view.locator('button[data-action="save"]').click();
  await expect(view.locator(".poster-status")).toContainText("Saved");
  const { html } = json(await callTool("get_poster", { id })) as { html: string };
  const kept = await page.evaluate((markup) => {
    const read = new DOMParser().parseFromString(markup, "text/html");
    const text = (selector: string) => read.querySelector(selector)!.textContent!.trim();
    return {
      texts: [".tick", ".other", ".head", ".cell", ".ticked", ".icon", ".pictured"].map(text),
      beside: [".tick > .ans", ".ticked > .ans", ".icon > svg > circle", ".pictured > img.photo"].map((selector) => read.querySelectorAll(selector).length),
      editing: read.querySelectorAll("[contenteditable]").length,
    };
  }, html);
  expect(kept).toEqual({
    texts: ["London Houses of Westminster", "Barrels of gunpowder", "Verbs", "chose", "hid", "Light a fire", "A cellar"],
    beside: [1, 1, 1, 1],
    editing: 0,
  });
});

test("A picture beside a text is still selected, and still replaced by a double-click; a video stays a video", async ({ page }) => {
  const { canvas } = await show(page, await createPoster("Beside", WORKSHEET));
  await expect(canvas.locator(".film")).toHaveAttribute("data-gjs-type", "video");
  await canvas.locator(".photo").click();
  await expect(canvas.locator(".photo")).toHaveClass(/gjs-selected/);
  const chooser = page.waitForEvent("filechooser");
  await canvas.locator(".photo").dblclick();
  await chooser;
});
