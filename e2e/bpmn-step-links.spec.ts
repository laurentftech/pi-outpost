/**
 * Following a requirement to the step of a process that answers it: a real table from the agent's
 * tool, the link in its row, and the diagram it opens.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { connect, makeWorkspace, startServer, type HarnessServer } from "../server/test/harness.mjs";
import { BPMN_EXAMPLE } from "./fixtures/bpmn-conversation";
import { action, bareEnvironment, middle, save, shape } from "./fixtures/bpmn-editing";

const TOKEN = "bpmn-step-links-token";
const row = (id: string, step: string) => ({ id, kind: "requirement", cells: [id, `Answered by ${step}`], locations: [{ uri: `order.bpmn#${step}` }] });
const TABLE = JSON.stringify({
  schema: "urn:structured-exchange:2",
  kind: "table",
  data: { columns: ["Requirement", "Text"], rows: [row("REQ-1", "Task_Review"), row("REQ-2", "End_Reviewed"), row("REQ-3", "Task_Gone")] },
});

let server: HarnessServer | undefined;
let root = "";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  root = await realpath(await makeWorkspace({ "order.bpmn": BPMN_EXAMPLE }));
  server = await startServer(root, {
    extensionPaths: [path.join(import.meta.dirname, "../server/test/fixtures/scripted-tools-provider.mjs")],
    allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }],
    terminal: { enabled: false },
  }, { env: bareEnvironment(TOKEN) });
});

test.afterAll(async () => {
  await server?.stop();
});

/** The table in the conversation, with every row's links unfolded. */
async function table(page: Page): Promise<(link: string) => Promise<Locator>> {
  await writeFile(path.join(root, "order.bpmn"), BPMN_EXAMPLE);
  const client = connect(server!.wsUrl());
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "new_session" });
    await client.waitFor("session_replaced", 30_000);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
  } finally {
    client.close();
  }
  await page.goto(`${server!.base}/?token=${TOKEN}`);
  const composer = page.getByRole("textbox", { name: /message pi/i });
  await expect(composer).toBeEnabled();
  await composer.fill(`STEPS:${JSON.stringify([{ tool: "present_structure", args: { document: TABLE, summary: "Requirements" } }])}`);
  await composer.press("Enter");
  const details = page.getByTestId("structured-enrichment");
  await expect(details).toHaveCount(3, { timeout: 30_000 });
  for (const each of await details.all()) await each.locator("summary").click();
  return async (step) => {
    const back = page.getByRole("button", { name: /^conversation/ });
    if (await back.isVisible()) await back.click();
    await page.getByRole("button", { name: `order.bpmn#${step}` }).click();
    const viewer = page.getByTestId("file-bpmn");
    await expect(shape(viewer, "Task_Review")).toBeVisible();
    return viewer;
  };
}

const linked = (viewer: Locator) => viewer.locator(".bpmn-linked").evaluateAll((all) => all.map((each) => each.getAttribute("data-element-id")));

// openlore: scenario=ALinkLeadsToAStep spec=bpmn-diagrams
test("ALinkLeadsToAStep: each row opens the process on its own step, and the file and its export are untouched", async ({ page }, testInfo) => {
  const follow = await table(page);
  const viewer = await follow("Task_Review");
  await expect.poll(() => linked(viewer)).toEqual(["Task_Review"]);
  await page.screenshot({ path: testInfo.outputPath("linked.png") });
  const width = (id: string) => shape(viewer, id).locator(".djs-visual > :first-child").evaluate((element) => parseFloat(getComputedStyle(element).strokeWidth));
  expect(await width("Task_Review")).toBeGreaterThan(await width("Start_Order"));
  // Its details are there to read, and the touch-up has not begun
  await expect(viewer.getByTestId("bpmn-inspector")).toContainText("Review order");
  await expect(viewer.locator(".djs-palette")).toHaveCount(0);
  // The file is open already: another link moves to another step
  await follow("End_Reviewed");
  await expect.poll(() => linked(viewer)).toEqual(["End_Reviewed"]);

  const download = page.waitForEvent("download");
  await action(viewer, "⤓ download SVG").click();
  const svg = await readFile((await (await download).path())!, "utf8");
  expect(svg).toContain("Review order");
  expect(svg).not.toMatch(/stroke-width: 5px|hsl\(205/);
  expect(await readFile(path.join(root, "order.bpmn"), "utf8")).toBe(BPMN_EXAMPLE);
});

// openlore: scenario=ALinkedStepIsSelectedInATouchUp spec=bpmn-diagrams
test("ALinkedStepIsSelectedInATouchUp: the step can be changed at once, and is still the linked one after the save", async ({ page }) => {
  const follow = await table(page);
  const viewer = await follow("Task_Review");
  await action(viewer, "✎ touch up").click();
  await expect(shape(viewer.getByTestId("bpmn-editor"), "Task_Review")).toHaveClass(/selected/);
  await viewer.locator('.djs-context-pad [data-action="replace"]').click();
  await viewer.locator(".djs-popup").getByText("User task", { exact: true }).click();
  await save(viewer);
  expect(await readFile(path.join(root, "order.bpmn"), "utf8")).toContain('<bpmn:userTask id="Task_Review"');
  await action(viewer, "done").click();
  await expect.poll(() => linked(viewer)).toEqual(["Task_Review"]);
});

// openlore: scenario=ALinkToAMissingStepIsSaid spec=bpmn-diagrams
test("ALinkToAMissingStepIsSaid: the diagram is drawn and the missing step named, until a link that works", async ({ page }) => {
  const follow = await table(page);
  const viewer = await follow("Task_Gone");
  await expect(viewer.getByTestId("bpmn-unread")).toContainText("Task_Gone");
  expect(await linked(viewer)).toEqual([]);
  await follow("Task_Review");
  await expect(viewer.getByTestId("bpmn-unread")).toHaveCount(0);
});

// openlore: scenario=AStepIsReadWithoutATouchUp spec=bpmn-diagrams
test("AStepIsReadWithoutATouchUp: a click shows what a step holds, changes nothing, and is where a touch-up begins", async ({ page }, testInfo) => {
  const documented = BPMN_EXAMPLE.replace(/(<bpmn:task id="Task_Review"[^>]*>)/, "$1<bpmn:documentation>REQ-5: checked <b>before</b> &amp; after</bpmn:documentation>".replace("<b>before</b>", "&lt;b&gt;before&lt;/b&gt;"));
  const follow = await table(page);
  await writeFile(path.join(root, "order.bpmn"), documented);
  const viewer = await follow("End_Reviewed");
  const panel = viewer.getByTestId("bpmn-inspector");
  await expect(panel).toContainText("nothing more than its drawing shows");
  const click = async (id: string) => {
    const at = await middle(viewer, id);
    await page.mouse.click(at.x, at.y);
  };
  await click("Task_Review");
  await expect(panel).toContainText("REQ-5: checked <b>before</b> & after");
  await expect.poll(() => linked(viewer)).toEqual(["Task_Review"]);
  await page.screenshot({ path: testInfo.outputPath("inspected.png") });
  expect(await readFile(path.join(root, "order.bpmn"), "utf8")).toBe(documented);
  // The same link again, after another step was read, leads to its own
  await follow("End_Reviewed");
  await expect.poll(() => linked(viewer)).toEqual(["End_Reviewed"]);
  await click("Task_Review");
  await action(viewer, "✎ touch up").click();
  await expect(shape(viewer.getByTestId("bpmn-editor"), "Task_Review")).toHaveClass(/selected/);
  await action(viewer, "done").click();
  await expect(panel).toContainText("REQ-5");
  await panel.getByRole("button", { name: "Close the details" }).click();
  await expect(panel).toHaveCount(0);
  expect(await linked(viewer)).toEqual([]);
});

test("hammering: links followed in a hurry, and one followed over an unsaved touch-up, lose nothing", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const follow = await table(page);
  for (const step of ["Task_Review", "End_Reviewed", "Task_Gone", "End_Reviewed"]) await follow(step);
  const viewer = page.getByTestId("file-bpmn");
  await expect.poll(() => linked(viewer)).toEqual(["End_Reviewed"]);

  await action(viewer, "✎ touch up").click();
  await expect(viewer.locator(".djs-palette")).toBeVisible();
  const at = await middle(viewer, "Task_Review");
  await page.mouse.dblclick(at.x, at.y);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Unsaved");
  await page.mouse.click(at.x, at.y + 150);
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await page.getByRole("button", { name: /^conversation/ }).click();
  await page.getByRole("button", { name: "order.bpmn#Task_Review" }).click();
  await page.waitForTimeout(800);
  await expect(viewer.getByTestId("bpmn-touchup-status")).toHaveText("● unsaved");
  await expect(shape(viewer, "Task_Review")).toContainText("Unsaved");
  expect(errors).toEqual([]);
});
