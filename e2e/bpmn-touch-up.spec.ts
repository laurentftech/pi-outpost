/**
 * Touch-up of a `.bpmn` file in the running app, with the real `bpmn-js` modelling and the file
 * on disk read back after each save.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeWorkspace, startServer, type HarnessServer } from "../server/test/harness.mjs";
import { checkBpmn } from "../server/src/bpmn";
import { BPMN_EXAMPLE } from "./fixtures/bpmn-conversation";
import { action, bareEnvironment, drag, middle, save, shape } from "./fixtures/bpmn-editing";

const TOKEN = "bpmn-touch-up-token";
const EXAMPLE = BPMN_EXAMPLE.replace(/\r\n/g, "\n");
/** The example with a second task above, a bent arrow, a vendor extension and comments. */
const ORDER = EXAMPLE
  .replace('    <bpmn:sequenceFlow id="Flow_Review"', `    <!-- asked for by the warehouse -->
    <bpmn:task id="Task_Pack" name="Pack order" />
    <bpmn:sequenceFlow id="Flow_Review"`)
  .replace("<bpmndi:BPMNShape id=\"Shape_End\"", `<bpmndi:BPMNShape id="Shape_Pack" bpmnElement="Task_Pack">
        <dc:Bounds x="240" y="300" width="120" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_End"`)
  .replace(/<di:waypoint x="360" y="178" \/>\s*<di:waypoint x="460" y="178" \/>/, `<di:waypoint x="360" y="178" />
        <di:waypoint x="400" y="178" />
        <di:waypoint x="400" y="110" />
        <di:waypoint x="430" y="110" />
        <di:waypoint x="430" y="178" />
        <di:waypoint x="460" y="178" />`)
  .replace("<bpmn:process", '<!-- the process -->\n  <bpmn:process');

let server: HarnessServer | undefined;
let root = "";
let errors: string[] = [];
const file = () => path.join(root, "order.bpmn");
const onDisk = () => readFile(file(), "utf8");

test.beforeAll(async () => {
  test.setTimeout(120_000);
  root = await realpath(await makeWorkspace({ "order.bpmn": ORDER, "other.bpmn": EXAMPLE }));
  server = await startServer(root, { terminal: { enabled: false } }, { env: bareEnvironment(TOKEN) });
});

test.afterAll(async () => {
  await server?.stop();
});

test.beforeEach(async ({ page }) => {
  await writeFile(file(), ORDER);
  errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

async function open(page: Page, touchUp = true): Promise<Locator> {
  await page.goto(`${server!.base}/?token=${TOKEN}`);
  await expect(page.getByTitle("connected")).toBeVisible();
  await page.getByTitle("Show files").click();
  await page.getByText("order.bpmn", { exact: true }).dblclick();
  const viewer = page.getByTestId("file-bpmn");
  await expect(shape(viewer, "Task_Review")).toBeVisible();
  if (touchUp) await begin(viewer);
  return viewer;
}

async function begin(scope: Locator) {
  await scope.getByRole("button", { name: "✎ touch up" }).click();
  await expect(scope.getByTestId("bpmn-editor").locator('[data-element-id="Task_Review"]')).toBeVisible();
}

/** A shape's place and an arrow's ends and points, read from the XML. */
const bounds = (xml: string, id: string) => {
  const [, x, y, width, height] = new RegExp(`bpmnElement="${id}"[^>]*>\\s*<dc:Bounds x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"`).exec(xml)!;
  return { x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
};
const points = (xml: string, id: string) => {
  const edge = new RegExp(`<bpmndi:BPMNEdge[^>]*bpmnElement="${id}"[^>]*>([\\s\\S]*?)</bpmndi:BPMNEdge>`).exec(xml)![1]!;
  return [...edge.matchAll(/<di:waypoint x="([\d.-]+)" y="([\d.-]+)"/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
};
const without = (xml: string, others: string) => others.split("\n").filter((line) => !xml.split("\n").includes(line));

// openlore: scenario=BpmnShapesMoveAndArrowsFollow spec=bpmn-diagrams
// openlore: scenario=BpmnSavingKeepsTheRestOfTheFile spec=bpmn-diagrams
test("BpmnShapesMoveAndArrowsFollow: the saved file holds the new place, its arrows attached, and nothing else changed", async ({ page }, testInfo) => {
  const viewer = await open(page);
  await expect(action(viewer, "✓ save")).toBeDisabled();
  const from = await middle(viewer, "Task_Review");
  await drag(page, from, { x: from.x, y: from.y - 60 });
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await page.screenshot({ path: testInfo.outputPath("touching-up.png") });
  await save(viewer);

  const xml = await onDisk();
  const moved = bounds(xml, "Task_Review");
  expect(moved.y).toBeLessThan(140);
  const arrival = points(xml, "Flow_Review").at(-1)!;
  expect(arrival.x).toBeGreaterThanOrEqual(moved.x - 1);
  expect(arrival.x).toBeLessThanOrEqual(moved.x + moved.width + 1);
  expect(arrival.y).toBeGreaterThanOrEqual(moved.y - 1);
  expect(arrival.y).toBeLessThanOrEqual(moved.y + moved.height + 1);
  // Only the drawing's lines differ: comments, the process and the other shapes are as they were
  for (const line of without(xml, ORDER)) expect(line).toMatch(/^\s*<(dc:Bounds|di:waypoint) /);
  for (const line of without(ORDER, xml)) expect(line).toMatch(/^\s*<(dc:Bounds|di:waypoint|\/?bpmndi:BPMNLabel)\b/);
  expect(without(ORDER, xml).length).toBeGreaterThan(0);
  expect((await checkBpmn(xml)).issues).toEqual([]);
});

// openlore: scenario=AnArrowIsReattached spec=bpmn-diagrams
test("AnArrowIsReattached: dragging an arrow's end to another task rewrites its target under the same id", async ({ page }) => {
  const viewer = await open(page);
  const start = await middle(viewer, "Start_Order");
  const review = await middle(viewer, "Task_Review");
  await page.mouse.click((start.x + review.x) / 2 - 10, start.y);
  await expect(shape(viewer, "Flow_Review")).toHaveClass(/selected/);
  // Where the arrow meets the task's left side
  const task = (await shape(viewer, "Task_Review").locator(".djs-hit").first().boundingBox())!;
  await drag(page, { x: task.x - 1, y: start.y }, await middle(viewer, "Task_Pack"));
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toMatch(/<bpmn:sequenceFlow id="Flow_Review"[^>]*targetRef="Task_Pack"/);
  expect(xml).toMatch(/<bpmn:task id="Task_Pack"[^>]*>\s*<bpmn:incoming>Flow_Review<\/bpmn:incoming>/);
  expect(xml).toContain("<!-- asked for by the warehouse -->");
  expect((await checkBpmn(xml)).issues).toEqual([]);
});

// openlore: scenario=ABpmnLabelIsEditedInPlace spec=bpmn-diagrams
// openlore: scenario=BpmnEscapeCancelsTheGestureFirst spec=bpmn-diagrams
test("ABpmnLabelIsEditedInPlace: Escape drops the typing alone, and a label typed is saved", async ({ page }) => {
  const viewer = await open(page);
  const at = await middle(viewer, "Task_Review");
  const box = viewer.locator(".djs-direct-editing-content");
  await page.mouse.dblclick(at.x, at.y);
  await expect(box).toBeVisible();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Dropped");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(viewer.getByTestId("bpmn-editor")).toBeVisible();

  // Escape in the middle of a drag puts the shape back, and the touch-up goes on
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 50, at.y + 40, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(viewer.getByTestId("bpmn-touchup-status")).toContainText("touching up");

  await page.mouse.dblclick(at.x, at.y);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Vérifier <b>tout</b> & signer");
  // Clicking elsewhere confirms, as in any field
  await page.mouse.click(at.x + 250, at.y + 120);
  await save(viewer);
  const xml = await onDisk();
  expect(xml).toContain('<bpmn:task id="Task_Review" name="Vérifier &lt;b&gt;tout&lt;/b&gt; &amp; signer">');
  expect(without(xml, ORDER)).toEqual([expect.stringContaining('name="Review order"')]);
  expect(xml).toContain("<!-- asked for by the warehouse -->");
  await page.keyboard.press("Escape");
  await expect(viewer.getByTestId("bpmn-canvas")).toBeVisible();
});

// openlore: scenario=AnArrowIsDrawn spec=bpmn-diagrams
// openlore: scenario=TheSelectionIsDeleted spec=bpmn-diagrams
test("AnArrowIsDrawn and TheSelectionIsDeleted: a task is connected from its handle, and Delete takes one and joins its neighbours", async ({ page }) => {
  const viewer = await open(page);
  const pack = await middle(viewer, "Task_Pack");
  await page.mouse.click(pack.x, pack.y);
  const connect = viewer.locator('.djs-context-pad [data-action="connect"]');
  await expect(connect).toBeVisible();
  const from = (await connect.boundingBox())!;
  await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, await middle(viewer, "End_Reviewed"));
  await save(viewer);
  let xml = await onDisk();
  expect(xml).toMatch(/<bpmn:sequenceFlow id="Flow_\w+" sourceRef="Task_Pack" targetRef="End_Reviewed"/);
  expect((await checkBpmn(xml)).issues).toEqual([]);

  const review = await middle(viewer, "Task_Review");
  await page.mouse.click(review.x, review.y);
  await page.keyboard.press("Delete");
  await expect(viewer.locator('[data-element-id="Task_Review"]')).toHaveCount(0);
  await save(viewer);
  xml = await onDisk();
  for (const gone of ["Task_Review", "Flow_Done"]) expect(xml).not.toContain(gone);
  // The step was alone between two others: they are joined, not left apart
  expect(xml).toMatch(/<bpmn:sequenceFlow id="Flow_Review"[^>]*sourceRef="Start_Order" targetRef="End_Reviewed"/);
  expect(xml).toContain("<!-- the process -->");
  expect((await checkBpmn(xml)).issues).toEqual([]);
});

// openlore: scenario=UndoRestoresTheBpmnDiagram spec=bpmn-diagrams
// openlore: scenario=TheBendsOfArrowsAreRemoved spec=bpmn-diagrams
test("TheBendsOfArrowsAreRemoved and UndoRestoresTheBpmnDiagram: one change, one undo, and the file as it was", async ({ page }) => {
  const viewer = await open(page);
  await action(viewer, "remove bends").click();
  await expect(action(viewer, "remove bends")).toBeDisabled();
  await action(viewer, "↶ undo").click();
  await expect(viewer.getByTestId("bpmn-touchup-status")).toContainText("touching up");
  await expect(action(viewer, "↶ undo")).toBeDisabled();
  await expect(action(viewer, "✓ save")).toBeDisabled();
  await action(viewer, "↷ redo").click();
  await save(viewer);
  expect(points(await onDisk(), "Flow_Done")).toHaveLength(2);
  // After the save the history is still there: undoing it and saving gives the first file back,
  // but for the place of the arrow's name, which the editor now writes
  const at = await middle(viewer, "Task_Pack");
  await page.mouse.click(at.x, at.y + 60);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await save(viewer);
  const xml = await onDisk();
  const name = /\n *<bpmndi:BPMNLabel>\s*<dc:Bounds [^>]*>\s*<\/bpmndi:BPMNLabel>/;
  expect(xml).toMatch(name);
  expect(xml.replace(name, "")).toBe(ORDER);
});

// openlore: scenario=ReadingBpmnIsReadOnly spec=bpmn-diagrams
test("ReadingBpmnIsReadOnly: dragging outside touch-up, and in split mode, changes nothing", async ({ page }) => {
  const viewer = await open(page, false);
  const at = await middle(viewer, "Task_Review");
  await drag(page, at, { x: at.x + 60, y: at.y + 60 });
  await page.mouse.dblclick(at.x, at.y);
  await expect(viewer.locator(".djs-direct-editing-content, .djs-context-pad.open")).toHaveCount(0);
  expect(await onDisk()).toBe(ORDER);
  await page.getByRole("button", { name: /split/ }).click();
  const draft = page.getByTestId("file-split-rendering");
  await expect(shape(draft, "Task_Review")).toBeVisible();
  await expect(draft.getByRole("button", { name: "✎ touch up" })).toHaveCount(0);
});

// openlore: scenario=BpmnFileChangedOnDiskIsNotOverwritten spec=bpmn-diagrams
test("BpmnFileChangedOnDiskIsNotOverwritten: the save is refused, then an untouched touch-up follows the file", async ({ page }) => {
  const viewer = await open(page);
  const at = await middle(viewer, "Task_Pack");
  await drag(page, at, { x: at.x + 60, y: at.y });
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  const theirs = ORDER.replace("Review order", "Theirs");
  await writeFile(file(), theirs);
  await action(viewer, "✓ save").click();
  await expect(viewer.getByTestId("bpmn-touchup-problem")).toContainText("was not saved");
  expect(await onDisk()).toBe(theirs);

  page.once("dialog", (dialog) => void dialog.accept());
  await action(viewer, "done").click();
  await expect(shape(viewer.getByTestId("bpmn-canvas"), "Task_Review")).toContainText("Theirs");
  await begin(viewer);
  await writeFile(file(), ORDER.replace("Review order", "Again"));
  await expect(shape(viewer.getByTestId("bpmn-editor"), "Task_Review")).toContainText("Again");
});

// openlore: scenario=UnsavedBpmnTouchUpIsNotLostSilently spec=bpmn-diagrams
test("UnsavedBpmnTouchUpIsNotLostSilently: at full size, closing asks, and refusing keeps the change", async ({ page }) => {
  const viewer = await open(page, false);
  await viewer.getByRole("button", { name: "Show BPMN diagram at full size" }).click();
  const overlay = page.getByTestId("bpmn-enlarged");
  await begin(overlay);
  const at = await middle(overlay, "Task_Pack");
  await drag(page, at, { x: at.x + 80, y: at.y });
  await expect(overlay.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  const asked: string[] = [];
  page.once("dialog", (dialog) => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.keyboard.press("Escape");
  expect(asked).toHaveLength(1);
  await expect(overlay.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await save(overlay);
  expect(bounds(await onDisk(), "Task_Pack").x).toBeGreaterThan(240);
  await action(overlay, "done").click();
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
});

test("hammering: double clicks, hurried modes and a file deleted underneath leave no broken state", async ({ page }) => {
  const viewer = await open(page, false);
  for (let round = 0; round < 4; round += 1) {
    await viewer.getByRole("button", { name: "✎ touch up" }).dblclick({ force: true });
    await expect(shape(viewer.getByTestId("bpmn-editor"), "Task_Review")).toBeVisible();
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
  }
  await expect(viewer.getByTestId("bpmn-canvas")).toBeVisible();
  expect(await onDisk()).toBe(ORDER);

  await begin(viewer);
  const at = await middle(viewer, "Task_Pack");
  // Letters that select tools, one upon the other, then let go
  await page.mouse.click(at.x, at.y);
  for (const key of ["s", "l", "h", "c"]) await page.keyboard.press(key);
  await page.keyboard.press("Escape");
  if (!/selected/.test(await shape(viewer, "Task_Pack").getAttribute("class") ?? "")) await page.mouse.click(at.x, at.y);
  await page.keyboard.press("r");
  await expect(viewer.locator(".djs-popup")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer.locator(".djs-popup")).toHaveCount(0);
  await drag(page, at, { x: at.x + 60, y: at.y });
  for (let i = 0; i < 12; i += 1) await page.keyboard.press(i % 3 === 2 ? "ControlOrMeta+Shift+z" : "ControlOrMeta+z");
  await drag(page, await middle(viewer, "Task_Pack"), { x: at.x + 90, y: at.y });
  await action(viewer, "✓ save").dblclick();
  await expect(viewer.getByTestId("bpmn-touchup-status")).toContainText("touching up");
  await expect(viewer.getByTestId("bpmn-touchup-problem")).toHaveCount(0);

  await drag(page, await middle(viewer, "Task_Pack"), at);
  await rm(file());
  await action(viewer, "✓ save").click();
  await expect(viewer.getByTestId("bpmn-touchup-problem")).toBeVisible();
  await expect(readFile(file())).rejects.toThrow("ENOENT");
});
