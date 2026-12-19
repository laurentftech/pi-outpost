/**
 * Building and completing a BPMN process in the running app: the palette, the type menu, pools
 * and lanes, the details, a file that starts empty, and the same inside the embedded widget.
 * The file on disk is read back after each save, and checked as the agent's is.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, startServer, type HarnessServer } from "../server/test/harness.mjs";
import { checkBpmn } from "../server/src/bpmn";
import { BPMN_EXAMPLE } from "./fixtures/bpmn-conversation";
import { action, bareEnvironment, drag, middle, save, shape } from "./fixtures/bpmn-editing";

const TOKEN = "bpmn-editor-token";
const COMMENT = "<!-- agreed with the warehouse -->";
const ORDER = BPMN_EXAMPLE.replace(/\r\n/g, "\n").replace("<bpmn:process", `${COMMENT}\n  <bpmn:process`);

/** A reference to something the file does not hold, and an extension of another tool. */
const FOREIGN = ORDER.replace("<bpmn:task ", `<bpmn:receiveTask id="Wait" messageRef="vendor:unspecified"><bpmn:extensionElements><v:meta xmlns:v="http://example.org/vendor" key="a &gt; b"></v:meta></bpmn:extensionElements></bpmn:receiveTask>
    <bpmn:task `);

let server: HarnessServer | undefined;
let root = "";
let errors: string[] = [];
const onDisk = (name = "order.bpmn") => readFile(path.join(root, name), "utf8");

test.beforeAll(async () => {
  test.setTimeout(120_000);
  root = await realpath(await makeWorkspace({ "order.bpmn": ORDER, "blank.bpmn": "", "latin.bpmn": "" }));
  await writeFile(path.join(root, "foreign.bpmn"), FOREIGN);
  await writeFile(path.join(root, "latin.bpmn"), Buffer.from(ORDER.replace("UTF-8", "ISO-8859-1").replace("Review order", "Vérifier"), "latin1"));
  server = await startServer(root, {
    terminal: { enabled: false },
    server: { allowedOrigins: [new URL(process.env.PI_E2E_HOST_URL!).origin] },
  }, { env: bareEnvironment(TOKEN) });
});

test.afterAll(async () => {
  await server?.stop();
});

test.beforeEach(async ({ page }) => {
  await writeFile(path.join(root, "order.bpmn"), ORDER);
  await writeFile(path.join(root, "blank.bpmn"), "");
  errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

async function open(page: Page, name = "order.bpmn", url = `${server!.base}/?token=${TOKEN}`): Promise<Locator> {
  await page.goto(url);
  await expect(page.getByTitle("connected")).toBeVisible();
  await page.getByTitle("Show files").click();
  await page.getByText(name, { exact: true }).dblclick();
  const viewer = page.getByTestId("file-bpmn");
  await viewer.getByRole("button", { name: "✎ touch up" }).click();
  await expect(viewer.locator(".djs-palette")).toBeVisible();
  return viewer;
}

const palette = (viewer: Locator, entry: string) => viewer.locator(`.djs-palette [data-action="${entry}"]`);
const pad = (viewer: Locator, entry: string) => viewer.locator(`.djs-context-pad [data-action="${entry}"]`);

async function centre(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function select(page: Page, viewer: Locator, id: string) {
  // A click on what is selected lets go of it
  if (/selected/.test(await shape(viewer, id).getAttribute("class") ?? "")) return;
  const at = await middle(viewer, id);
  await page.mouse.click(at.x, at.y);
  await expect(shape(viewer, id)).toHaveClass(/selected/);
}

/** Changes the selected element's type, through the menu a reader uses. */
async function change(viewer: Locator, entry: string | RegExp) {
  await pad(viewer, "replace").click();
  await viewer.locator(".djs-popup").getByText(entry, { exact: typeof entry === "string" }).first().click();
  await expect(viewer.locator(".djs-popup")).toHaveCount(0);
}

async function type(viewer: Locator, label: string, text: string) {
  const field = viewer.getByTestId("bpmn-details").getByLabel(label, { exact: true });
  await field.fill(text);
  await field.blur();
}

async function noError(xml: string) {
  expect((await checkBpmn(xml)).issues).toEqual([]);
}

// openlore: scenario=AStepIsAdded spec=bpmn-diagrams
test("AStepIsAdded: from the palette and after another step, and the rest of the file stays", async ({ page }, testInfo) => {
  const viewer = await open(page);
  const review = await middle(viewer, "Task_Review");
  // Beside the palette, not under it
  const bar = (await viewer.locator(".djs-palette").boundingBox())!;
  expect((await viewer.locator('[data-element-id="Start_Order"] .djs-hit').first().boundingBox())!.x).toBeGreaterThan(bar.x + bar.width);

  await drag(page, await centre(palette(viewer, "create.task")), { x: review.x, y: review.y + 150 });
  await expect(viewer.locator(".djs-direct-editing-content")).toBeVisible();
  await page.keyboard.type("Pack order");
  await page.mouse.click(review.x + 250, review.y + 200);
  await page.mouse.click(review.x, review.y + 150);
  await pad(viewer, "append.end-event").click();
  await page.screenshot({ path: testInfo.outputPath("editing.png") });
  await page.keyboard.press("Escape");
  await save(viewer);

  const xml = await onDisk();
  const id = /<bpmn:task id="(\w+)" name="Pack order">/.exec(xml)![1]!;
  expect(xml).toMatch(new RegExp(`<bpmn:sequenceFlow id="\\w+" sourceRef="${id}" targetRef="\\w+" ?/>`));
  expect(xml.match(/<bpmn:endEvent /g)).toHaveLength(2);
  expect(xml).toMatch(new RegExp(`<bpmndi:BPMNShape id="\\w+" bpmnElement="${id}"`));
  for (const line of ORDER.split("\n")) expect(xml).toContain(line);
  await noError(xml);
});

// openlore: scenario=AStepChangesType spec=bpmn-diagrams
test("AStepChangesType: the menu turns a task into a user task, its name and arrows kept, and undo turns it back", async ({ page }) => {
  const viewer = await open(page);
  await select(page, viewer, "Task_Review");
  await change(viewer, "User task");
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toContain('<bpmn:userTask id="Task_Review" name="Review order">');
  expect(xml).not.toContain("<bpmn:task ");
  expect(xml).toMatch(/id="Flow_Review"[^>]*targetRef="Task_Review"/);
  expect(xml).toMatch(/id="Flow_Done"[^>]*sourceRef="Task_Review"/);
  expect(xml).toContain(COMMENT);
  await noError(xml);
  await action(viewer, "↶ undo").click();
  await save(viewer);
  expect(await onDisk()).toContain('<bpmn:task id="Task_Review" name="Review order">');
});

// openlore: scenario=AStepKeepsItsDataWhenItsTypeChanges spec=bpmn-diagrams
test("AStepKeepsItsDataWhenItsTypeChanges: a task tied to a data object still is, as a user task and once undone", async ({ page }) => {
  const tied = ORDER
    .replace(/(<bpmn:task id="Task_Review"[^>]*>)([\s\S]*?)(<\/bpmn:task>)/, `$1$2  <bpmn:ioSpecification id="Io"><bpmn:dataInput id="In" /><bpmn:inputSet id="Is"><bpmn:dataInputRefs>In</bpmn:dataInputRefs></bpmn:inputSet><bpmn:outputSet id="Os" /></bpmn:ioSpecification>
      <bpmn:dataInputAssociation id="Reads"><bpmn:sourceRef>Ref</bpmn:sourceRef><bpmn:targetRef>In</bpmn:targetRef></bpmn:dataInputAssociation>
    $3
    <bpmn:dataObject id="Data" /><bpmn:dataObjectReference id="Ref" name="Form" dataObjectRef="Data" />`)
    .replace("</bpmndi:BPMNPlane>", `  <bpmndi:BPMNShape id="Ref_di" bpmnElement="Ref"><dc:Bounds x="282" y="300" width="36" height="50" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Reads_di" bpmnElement="Reads"><di:waypoint x="300" y="300" /><di:waypoint x="300" y="220" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>`);
  expect(tied).toContain('id="Reads"');
  await writeFile(path.join(root, "order.bpmn"), tied);
  const viewer = await open(page);
  await select(page, viewer, "Task_Review");
  await change(viewer, "User task");
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toContain('<bpmn:userTask id="Task_Review"');
  expect(xml).toContain('<bpmn:dataInput id="In" />');
  expect(xml).toContain("<bpmn:targetRef>In</bpmn:targetRef>");
  expect(xml).toContain("<bpmn:dataInputRefs>In</bpmn:dataInputRefs>");
  await noError(xml);
  await action(viewer, "↶ undo").click();
  await save(viewer);
  const undone = await onDisk();
  expect(undone).toContain('<bpmn:task id="Task_Review"');
  expect(undone).toContain("<bpmn:targetRef>In</bpmn:targetRef>");
});

// openlore: scenario=APoolAndLanesAreDrawn spec=bpmn-diagrams
test("APoolAndLanesAreDrawn: the process goes into a pool, split into lanes that hold its steps", async ({ page }) => {
  const viewer = await open(page);
  const review = await middle(viewer, "Task_Review");
  // A first pool takes in the process already there
  await drag(page, await centre(palette(viewer, "create.participant-expanded")), { x: review.x, y: review.y + 40 });
  const participant = viewer.locator('[data-element-id^="Participant_"]').first();
  await expect(participant).toBeVisible();
  await page.mouse.click(review.x + 400, review.y + 320);
  const box = (await participant.boundingBox())!;
  await page.mouse.click(box.x + 8, box.y + box.height / 2);
  await pad(viewer, "lane-divide-two").click();
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toMatch(/<bpmn:participant id="\w+" processRef="Process_Order"/);
  expect(xml.match(/<bpmn:lane id=/g)).toHaveLength(2);
  expect(xml.match(/<bpmn:flowNodeRef>/g)).toHaveLength(3);
  expect(xml).toContain(COMMENT);
  expect(xml).toMatch(/<bpmndi:BPMNPlane [^>]*bpmnElement="Collaboration_\w+"/);
  await noError(xml);

  // A step dragged into the other lane is listed there, and no longer where it was
  const lanes = (text: string) => [...text.matchAll(/<bpmn:lane id="\w+"[\s\S]*?(?:<\/bpmn:lane>|\/>)/g)].map(([lane]) => lane.includes("Task_Review"));
  const before = lanes(xml);
  const task = await middle(viewer, "Task_Review");
  const border = box.y + box.height / 2;
  await drag(page, task, { x: task.x, y: task.y < border ? border + 60 : border - 60 });
  await save(viewer);
  const after = await onDisk();
  expect(lanes(after)).toEqual(before.map((held) => !held));
  expect(after.match(/<bpmn:flowNodeRef>/g)).toHaveLength(3);
  expect(after).toContain(COMMENT);
  await noError(after);
});

// openlore: scenario=DetailsTheDrawingDoesNotShow spec=bpmn-diagrams
test("DetailsTheDrawingDoesNotShow: documentation, a condition, a timer and a message are written, each one undo", async ({ page }, testInfo) => {
  const viewer = await open(page);
  const details = viewer.getByTestId("bpmn-details");
  await details.getByRole("button").click();
  // Nothing selected: the process itself
  await expect(details).toContainText("Details · process");
  await expect(details.getByLabel("Process name")).toHaveValue("Order review");

  await select(page, viewer, "Task_Review");
  // Typed and not left yet is already something to save, and saving writes it
  await details.getByLabel("Documentation").fill("Within <two> days & signed\nby the buyer");
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await page.screenshot({ path: testInfo.outputPath("details.png") });
  await save(viewer);
  expect(await onDisk()).toContain("<bpmn:documentation>Within &lt;two&gt; days &amp; signed\nby the buyer</bpmn:documentation>");
  await action(viewer, "↶ undo").click();
  await expect(details.getByLabel("Documentation")).toHaveValue("");
  await action(viewer, "↷ redo").click();
  await expect(details.getByLabel("Documentation")).toHaveValue(/signed/);

  const start = await middle(viewer, "Start_Order");
  const review = await middle(viewer, "Task_Review");
  // A flow out of an event takes no condition; one out of a step does
  await page.mouse.click((start.x + review.x) / 2 - 10, start.y);
  await expect(details).toContainText("id: Flow_Review");
  await expect(details.getByLabel("Condition")).toHaveCount(0);
  const end = await middle(viewer, "End_Reviewed");
  await page.mouse.click(end.x - 40, end.y);
  await expect(details).toContainText("id: Flow_Done");
  await type(viewer, "Condition", "${amount > 1000}");

  await select(page, viewer, "Start_Order");
  await change(viewer, /^Timer start event$/i);
  await type(viewer, "Repeating", "R3/P1D");
  // One timer, one of the three ways to say when
  await type(viewer, "After a duration", "PT2H");
  await expect(details.getByLabel("Repeating")).toHaveValue("");

  await select(page, viewer, "End_Reviewed");
  await change(viewer, /^Message end event$/i);
  await type(viewer, "Message name", "Order accepted");
  await save(viewer);

  const xml = await onDisk();
  expect(xml).toMatch(/<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">\$\{amount (>|&gt;) 1000\}</);
  expect(xml).toMatch(/<bpmn:timeDuration xsi:type="bpmn:tFormalExpression">PT2H</);
  expect(xml).not.toContain("timeCycle");
  const message = /<bpmn:message id="(\w+)" name="Order accepted" ?\/>/.exec(xml)![1]!;
  expect(xml).toMatch(new RegExp(`<bpmn:messageEventDefinition id="\\w+" messageRef="${message}" ?/>`));
  expect(xml).toContain(COMMENT);
  await noError(xml);
  // One undo takes the message and what refers to it together
  await action(viewer, "↶ undo").click();
  await expect(details.getByLabel("Message name")).toHaveValue("");
  await save(viewer);
  expect(await onDisk()).not.toContain("Order accepted");
});

// openlore: scenario=AnEmptyBpmnFileStartsADiagram spec=bpmn-diagrams
test("AnEmptyBpmnFileStartsADiagram: an empty file opens on a start event, and is untouched until saved", async ({ page }) => {
  const viewer = await open(page, "blank.bpmn");
  await expect(shape(viewer, "StartEvent_1")).toBeVisible();
  await expect(action(viewer, "✓ save")).toBeDisabled();
  expect(await onDisk("blank.bpmn")).toBe("");
  await select(page, viewer, "StartEvent_1");
  await pad(viewer, "append.append-task").click();
  await page.keyboard.type("First step");
  const start = await middle(viewer, "StartEvent_1");
  await page.mouse.click(start.x, start.y + 120);
  await save(viewer);
  const xml = await onDisk("blank.bpmn");
  expect(xml).toMatch(/<bpmn:task id="\w+" name="First step">/);
  await noError(xml);
  await action(viewer, "done").click();
  await expect(viewer.getByTestId("bpmn-canvas")).toContainText("First step");
});

// openlore: scenario=StepsAreCopied spec=bpmn-diagrams
// openlore: scenario=EscapeClosesAMenuFirst spec=bpmn-diagrams
test("StepsAreCopied and EscapeClosesAMenuFirst: copy and paste, then Escape ends one thing at a time", async ({ page }) => {
  const viewer = await open(page);
  await select(page, viewer, "Task_Review");
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  const review = await middle(viewer, "Task_Review");
  await page.mouse.move(review.x, review.y + 140, { steps: 5 });
  await page.mouse.click(review.x, review.y + 140);
  await save(viewer);
  const xml = await onDisk();
  expect(xml.match(/<bpmn:task id="\w+" name="Review order"/g)).toHaveLength(2);
  await noError(xml);

  await page.waitForTimeout(450);
  await select(page, viewer, "Task_Review");
  await pad(viewer, "replace").click();
  const menu = viewer.locator(".djs-popup");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await select(page, viewer, "Task_Review");
  await page.keyboard.press("ControlOrMeta+f");
  await expect(viewer.locator(".djs-search-container")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer.locator(".djs-search-container")).toBeHidden();
  // A shape on its way from the palette is let go, and nothing is added
  await palette(viewer, "create.task").click();
  await page.mouse.move(review.x, review.y - 100, { steps: 4 });
  await page.keyboard.press("Escape");
  await expect(viewer.getByTestId("bpmn-touchup-status")).toContainText("touching up");
  await page.keyboard.press("Escape");
  await expect(viewer.getByTestId("bpmn-canvas")).toBeVisible();
});

// openlore: scenario=TheEmbeddedWidgetEditsToo spec=bpmn-diagrams
test("TheEmbeddedWidgetEditsToo: styled, with its icons, and its palette, drags and menus work in the shadow root", async ({ page }, testInfo) => {
  const url = new URL(process.env.PI_E2E_HOST_URL!);
  url.searchParams.set("server", server!.base);
  url.searchParams.set("token", TOKEN);
  const viewer = await open(page, "order.bpmn", url.toString());
  const entry = palette(viewer, "create.task");
  expect(await entry.evaluate((element) => element.getRootNode() instanceof ShadowRoot)).toBe(true);
  expect(await viewer.locator(".djs-palette").evaluate((element) => getComputedStyle(element).position)).toBe("absolute");
  const glyph = await entry.evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    return { family: style.fontFamily, content: style.content, loaded: [...document.fonts].some((font) => font.family.replace(/"/g, "") === "bpmn" && font.status === "loaded") };
  });
  expect(glyph.family).toContain("bpmn");
  expect(glyph.content).not.toBe("none");
  expect(glyph.loaded).toBe(true);

  const review = await middle(viewer, "Task_Review");
  await drag(page, await centre(entry), { x: review.x, y: review.y + 110 });
  await page.keyboard.type("Pack order");
  await page.mouse.click(review.x + 130, review.y + 130);
  await select(page, viewer, "Task_Review");
  await pad(viewer, "replace").click();
  await page.screenshot({ path: testInfo.outputPath("embedded.png") });
  // The menu stays in the drawing, where nothing of the application lies over it
  const menu = (await viewer.locator(".djs-popup").boundingBox())!;
  const canvas = (await viewer.getByTestId("bpmn-editor").boundingBox())!;
  expect(menu.y).toBeGreaterThanOrEqual(canvas.y);
  expect(menu.x + menu.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  await viewer.locator(".djs-popup").getByText("User task", { exact: true }).click();
  await expect(viewer.locator(".djs-popup")).toHaveCount(0);
  // A click outside still closes the menu
  await pad(viewer, "replace").click();
  await expect(viewer.locator(".djs-popup")).toBeVisible();
  await page.mouse.click(review.x - 170, review.y + 130);
  await expect(viewer.locator(".djs-popup")).toHaveCount(0);
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toMatch(/<bpmn:userTask id="\w+" name="Review order">/);
  expect(xml).toMatch(/<bpmn:task id="\w+" name="Pack order"/);
  expect(xml).toContain(COMMENT);
  await noError(xml);
});

// openlore: scenario=UnreadPartsAreSaidAndKept spec=bpmn-diagrams
// openlore: scenario=DiagramsOfOtherToolsAreEdited spec=bpmn-diagrams
test("UnreadPartsAreSaidAndKept and DiagramsOfOtherToolsAreEdited: another tool's file is drawn, edited, and keeps the rest", async ({ page }) => {
  const viewer = await open(page, "foreign.bpmn");
  await expect(viewer.getByTestId("bpmn-unread")).toContainText("vendor:unspecified");
  const at = await middle(viewer, "Task_Review");
  await page.mouse.dblclick(at.x, at.y);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Approuvé à la main");
  await page.mouse.click(at.x, at.y + 160);
  await save(viewer);
  const after = await onDisk("foreign.bpmn");
  const lines = (text: string) => text.split("\n");
  // The editor gives a step it renames an empty label, beside the name itself
  const added = lines(after).filter((line) => !lines(FOREIGN).includes(line) && !/^\s*<bpmndi:BPMNLabel \/>\s*$/.test(line));
  expect(added).toEqual([expect.stringContaining('name="Approuvé à la main"')]);
  expect(lines(FOREIGN).filter((line) => !lines(after).includes(line))).toHaveLength(1);
});

// openlore: scenario=AMisreadFileIsNotTouchedUp spec=bpmn-diagrams
test("AMisreadFileIsNotTouchedUp: a file that is not UTF-8 is drawn, says so, and offers no touch-up", async ({ page }) => {
  await page.goto(`${server!.base}/?token=${TOKEN}`);
  await page.getByTitle("Show files").click();
  await page.getByText("latin.bpmn", { exact: true }).dblclick();
  const viewer = page.getByTestId("file-bpmn");
  await expect(shape(viewer, "Task_Review")).toBeVisible();
  await expect(viewer.getByTestId("bpmn-unread")).toContainText("not UTF-8");
  await expect(viewer.getByRole("button", { name: "✎ touch up" })).toHaveCount(0);
});

// openlore: scenario=DataIsDrawnByItsReference spec=bpmn-diagrams
test("DataIsDrawnByItsReference: data added from the palette passes the agent's check", async ({ page }) => {
  const viewer = await open(page);
  const review = await middle(viewer, "Task_Review");
  await drag(page, await centre(palette(viewer, "create.data-object")), { x: review.x, y: review.y + 130 });
  await page.keyboard.press("Escape");
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toMatch(/<bpmn:dataObject id=/);
  await noError(xml);
});

/** How light what is painted there is, from 0 to 255: on the whole, or at its lightest. */
async function lightness(page: Page, locator: Locator, of: "mean" | "lightest" = "mean"): Promise<number> {
  const png = (await locator.screenshot()).toString("base64");
  return page.evaluate(async ({ data, of }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: "image/png" }));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let sum = 0;
    let lightest = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const light = (pixels[i]! + pixels[i + 1]! + pixels[i + 2]!) / 3;
      sum += light;
      lightest = Math.max(lightest, light);
    }
    return of === "mean" ? sum / (pixels.length / 4) : lightest;
  }, { data: png, of });
}

/** WCAG contrast of what is written in `locator`: its commonest colour against the one furthest from it. */
async function contrast(page: Page, locator: Locator): Promise<number> {
  const { x, y, width, height } = (await locator.boundingBox())!;
  // Inside its edges, whose border or shadow is not what is read
  const png = (await page.screenshot({ clip: { x: x + 3, y: y + 3, width: width - 6, height: height - 6 } })).toString("base64");
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: "image/png" }));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const counts = new Map<number, number>();
    const linear = (value: number) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    for (let i = 0; i < pixels.length; i += 4) {
      const light = 0.2126 * linear(pixels[i]!) + 0.7152 * linear(pixels[i + 1]!) + 0.0722 * linear(pixels[i + 2]!);
      counts.set(light, (counts.get(light) ?? 0) + 1);
    }
    const ground = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
    return Math.max(...[...counts.keys()].map((light) => (Math.max(light, ground) + 0.05) / (Math.min(light, ground) + 0.05)));
  }, png);
}

async function exported(page: Page, viewer: Locator): Promise<string> {
  const download = page.waitForEvent("download");
  await action(viewer, "⤓ download SVG").click();
  return readFile((await (await download).path())!, "utf8");
}

// openlore: scenario=BpmnIsDrawnDark spec=bpmn-diagrams
// openlore: scenario=AThemeChangeKeepsTheEdits spec=bpmn-diagrams
test("BpmnIsDrawnDark and AThemeChangeKeepsTheEdits: everything turns with the theme, and nothing is lost", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const viewer = await open(page);
  const box = (name: string) => viewer.locator(name).first();
  const step = shape(viewer, "Task_Review");
  expect(await lightness(page, viewer.getByTestId("bpmn-editor"))).toBeGreaterThan(200);
  await select(page, viewer, "Task_Review");
  await viewer.getByTestId("bpmn-details").getByRole("button").click();
  const at = await middle(viewer, "Task_Review");
  await page.mouse.dblclick(at.x, at.y);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Check order");
  await page.mouse.click(at.x, at.y + 130);
  await expect(step).toContainText("Check order");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(viewer.locator(".bpmn-dark")).toHaveCount(1);
  await expect(step).toContainText("Check order");
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await select(page, viewer, "Task_Review");
  await pad(viewer, "replace").click();
  await expect(box(".djs-popup")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("dark.png") });
  for (const part of [viewer.getByTestId("bpmn-editor"), step, box(".djs-palette"), box(".djs-popup"), viewer.getByTestId("bpmn-details")]) {
    expect(await lightness(page, part)).toBeLessThan(80);
  }
  // And what is written on it is light, typed text included
  await box(".djs-popup input").fill("task");
  const entry = viewer.locator(".djs-popup").getByText("Send task", { exact: true });
  for (const written of [step, entry, box(".djs-popup .djs-popup-title"), box(".djs-popup input"), box('.djs-palette [data-action="create.task"]')]) {
    expect(await lightness(page, written, "lightest")).toBeGreaterThan(150);
  }
  // The menu is still placed in the drawing
  const menu = (await box(".djs-popup").boundingBox())!;
  const drawing = (await viewer.getByTestId("bpmn-editor").boundingBox())!;
  expect(menu.y).toBeGreaterThanOrEqual(drawing.y);
  expect(menu.y + menu.height).toBeLessThanOrEqual(drawing.y + drawing.height);
  await page.keyboard.press("Escape");
  await action(viewer, "↶ undo").click();
  await expect(step).toContainText("Review order");
  await action(viewer, "↷ redo").click();
  await save(viewer);
  expect(await onDisk()).toContain('id="Task_Review" name="Check order"');

  await action(viewer, "done").click();
  await expect(viewer.getByTestId("bpmn-canvas")).toContainText("Check order");
  expect(await lightness(page, viewer.getByTestId("bpmn-canvas"))).toBeLessThan(60);
  // Markers are numbered anew in each drawing
  const plain = (svg: string) => svg.replace(/(marker-)\w+/g, "$1");
  const dark = await exported(page, viewer);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(viewer.locator(".bpmn-dark")).toHaveCount(0);
  expect(await lightness(page, viewer.getByTestId("bpmn-canvas"))).toBeGreaterThan(200);
  expect(plain(await exported(page, viewer))).toBe(plain(dark));
});

// openlore: scenario=BpmnIsReadableInBothThemes spec=bpmn-diagrams
for (const colorScheme of ["light", "dark"] as const) {
  test(`BpmnIsReadableInBothThemes: ${colorScheme}, texts stand out and the pad is beside its shape`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    const viewer = await open(page);
    await viewer.getByTestId("bpmn-details").getByRole("button").click();
    await select(page, viewer, "Start_Order");
    const start = (await shape(viewer, "Start_Order").boundingBox())!;
    const beside = (await viewer.locator(".djs-context-pad").boundingBox())!;
    expect(Math.abs(beside.y - start.y)).toBeLessThan(40);
    expect(beside.x - (start.x + start.width)).toBeLessThan(40);
    const readable = async (name: string, locator: Locator) => expect(await contrast(page, locator), name).toBeGreaterThanOrEqual(4.5);
    await readable("a step", shape(viewer, "Task_Review"));
    await readable("the pad", pad(viewer, "replace"));

    await change(viewer, /^Timer start event$/i);
    const details = viewer.getByTestId("bpmn-details");
    await readable("a field's label", details.getByText("On date"));
    await readable("a field's example", details.getByLabel("On date"));
    await readable("the id", details.getByText("id: Start_Order"));

    await palette(viewer, "create.task").hover();
    const tooltip = viewer.locator(".djs-hover-tooltip");
    await expect(tooltip).toBeVisible();
    await page.waitForTimeout(300);
    await readable("a tooltip", tooltip);

    await select(page, viewer, "Task_Review");
    await pad(viewer, "replace").click();
    await readable("the menu's title", viewer.locator(".djs-popup-title").first());
    await readable("a menu entry", viewer.locator(".djs-popup").getByText("Send task", { exact: true }));
    await page.screenshot({ path: testInfo.outputPath(`readable-${colorScheme}.png`) });
    await page.keyboard.press("Escape");

    // One search, the diagram's, and the typing goes to it
    await page.keyboard.press("ControlOrMeta+f");
    await page.keyboard.type("Review");
    await expect(viewer.locator(".djs-search-container input")).toHaveValue("Review");
    await expect(page.getByPlaceholder(/find/i)).toHaveCount(0);
    await readable("a search result", viewer.locator(".djs-search-result").first());
    await readable("a result's id", viewer.locator(".djs-search-result-secondary").first());
    await page.keyboard.press("Escape");
    // From a button of the bar too, but not from the conversation
    await action(viewer, "↶ undo").click();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(viewer.locator(".djs-search-container input")).toBeFocused();
    await page.keyboard.press("Escape");
    await page.getByRole("textbox", { name: /message pi/i }).click();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(viewer.locator(".djs-search-container")).toBeHidden();
  });
}

test("hammering: tools, menus and modes in a hurry leave a file that still reads", async ({ page }) => {
  const viewer = await open(page);
  const review = await middle(viewer, "Task_Review");
  for (const entry of ["create.task", "lasso-tool", "create.group", "global-connect-tool", "space-tool", "hand-tool", "create.data-store"]) {
    await palette(viewer, entry).click();
    await page.mouse.move(review.x + 10, review.y + 90, { steps: 2 });
  }
  await page.mouse.click(review.x, review.y + 110);
  for (let i = 0; i < 4 && await viewer.locator(".djs-drag-active, .djs-direct-editing-parent").count() > 0; i += 1) await page.keyboard.press("Escape");
  // A type changed twice, undone past the start, done again, with the menu left open under it
  await page.waitForTimeout(450);
  await select(page, viewer, "Task_Review");
  await change(viewer, "User task");
  await pad(viewer, "replace").dblclick();
  for (let i = 0; i < 6; i += 1) await action(viewer, "↶ undo").click({ force: true });
  for (let i = 0; i < 6; i += 1) await action(viewer, "↷ redo").click({ force: true });
  await page.mouse.click(review.x + 200, review.y + 180);
  await viewer.getByTestId("bpmn-details").getByRole("button").dblclick();
  await page.mouse.click(review.x, review.y);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Delete");
  await action(viewer, "✓ save").dblclick();
  await expect(viewer.getByTestId("bpmn-touchup-status")).toContainText("touching up");
  const xml = await onDisk();
  expect(xml).toContain(COMMENT);
  expect(xml).not.toContain("Review order");
  await noError(xml);
});
