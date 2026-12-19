import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer, type HarnessServer } from "../server/test/harness.mjs";
import { BPMN_EXAMPLE, BPMN_FILES, BPMN_GONE_PATH, BPMN_PATH, BPMN_REPLY_TEXT } from "./fixtures/bpmn-conversation";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = "bpmn-browser-test-token";
let fileServer: HarnessServer | undefined;
let agentServer: HarnessServer | undefined;
let fileRoot = "";
let agentRoot = "";
let agentLog = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  fileRoot = await realpath(await makeWorkspace({ "readme.md": "# BPMN viewer\n", ...BPMN_FILES }));
  agentRoot = await realpath(await makeWorkspace({ "readme.md": "# BPMN agent\n", ...BPMN_FILES }));
  agentLog = path.join(agentRoot, "requests.jsonl");
  const env: Record<string, string | undefined> = { PORT: undefined, PI_OUTPOST_PORT: undefined, PI_OUTPOST_TOKEN: TOKEN };
  for (const name of Object.keys(process.env)) {
    if (name.includes("API_KEY") || name.includes("AUTH_TOKEN") || name.endsWith("_TOKEN")) env[name] = undefined;
  }
  env.ANTHROPIC_API_KEY = "sk-ant-not-a-real-key";
  env.PI_OUTPOST_TOKEN = TOKEN;
  fileServer = await startServer(fileRoot, { terminal: { enabled: false } }, { env });
  agentServer = await startServer(agentRoot, {
    extensionPaths: [path.join(REPO, "server/test/fixtures/scripted-tools-provider.mjs")],
    allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }],
    noSkills: false,
    terminal: { enabled: false },
  }, {
    env: {
      ...env,
      SCRIPTED_TOOLS_LOG: agentLog,
      SCRIPTED_TOOLS_FINAL_TEXT: BPMN_REPLY_TEXT,
    },
  });
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  try {
    await agentServer?.stop();
  } finally {
    await fileServer?.stop();
  }
});

test.beforeEach(async () => {
  await Promise.all([
    writeFile(path.join(fileRoot, BPMN_PATH), BPMN_EXAMPLE),
    writeFile(path.join(agentRoot, BPMN_PATH), BPMN_EXAMPLE),
    rm(agentLog, { force: true }),
  ]);
});

async function openFile(page: Page, name: string) {
  await page.goto(`${fileServer!.base}/?token=${TOKEN}`);
  await expect(page.getByTitle("connected")).toBeVisible();
  await page.getByTitle("Show files").click();
  await page.getByText("diagrams", { exact: true }).click();
  await page.getByText(name, { exact: true }).dblclick();
  await expect(page.getByTestId("file-bpmn")).toBeVisible();
}

async function openReply(page: Page): Promise<Locator> {
  const client = connect(agentServer!.wsUrl());
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "new_session" });
    await client.waitFor("session_replaced", 30_000);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
    await page.goto(`${agentServer!.base}/?token=${TOKEN}`);
    const composer = page.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeEnabled();
    await composer.fill("STEPS:[]");
    await composer.press("Enter");
    const block = page.getByTestId("bpmn-block-reply").first();
    await expect(block).toBeVisible({ timeout: 30_000 });
    return block;
  } finally {
    client.close();
  }
}

async function labels(scope: Locator): Promise<string[]> {
  const texts = await scope.locator('[data-testid="bpmn-canvas"] svg text').allTextContents();
  return [...new Set(texts.map((text) => text.trim()).filter(Boolean))];
}

async function replaceEditor(page: Page, text: string) {
  const editor = page.getByTestId("file-split").getByTestId("file-editor").locator(".cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

// openlore: scenario=ABpmnFileIsDrawn spec=bpmn-diagrams
test("ABpmnFileIsDrawn: the real viewer draws the process and source stays one click away", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await openFile(page, "order.bpmn");
  const viewer = page.getByTestId("file-bpmn");
  await expect.poll(() => labels(viewer)).toEqual(expect.arrayContaining(["Order received", "Review order", "Order reviewed", "to review", "reviewed"]));
  await expect(page.getByRole("button", { name: /rendered/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /split/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("bpmn-file-viewer.png"), fullPage: true });
  await page.getByRole("button", { name: /source/ }).click();
  await expect(page.getByTestId("file-bpmn")).toHaveCount(0);
  await expect(page.getByText("<bpmn:definitions", { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

// openlore: scenario=TheDraftIsDrawnBesideIt spec=bpmn-diagrams
test("TheDraftIsDrawnBesideIt: typing redraws, a broken draft explains itself, and repair recovers", async ({ page }) => {
  await openFile(page, "order.bpmn");
  await page.getByRole("button", { name: /split/ }).click();
  const rendering = page.getByTestId("file-split-rendering");
  const changed = BPMN_EXAMPLE.replace("Review order", "Draft task");
  await replaceEditor(page, changed);
  await expect.poll(() => labels(rendering)).toContain("Draft task");
  await replaceEditor(page, changed.replace("</bpmn:definitions>", ""));
  await expect(page.getByTestId("bpmn-failure")).toBeVisible();
  await replaceEditor(page, changed);
  await expect(page.getByTestId("bpmn-failure")).toHaveCount(0);
  await expect.poll(() => labels(rendering)).toContain("Draft task");
});

// openlore: scenario=AnUnreadableDiagramSaysWhy spec=bpmn-diagrams
test("AnUnreadableDiagramSaysWhy: the reason and source replace an empty canvas", async ({ page }) => {
  await openFile(page, "broken.bpmn");
  await expect(page.getByTestId("bpmn-failure")).toContainText("could not be drawn");
  await expect(page.getByText("not BPMN", { exact: false })).toBeVisible();
});

// openlore: scenario=DiagramContentStaysInert spec=bpmn-diagrams
test("DiagramContentStaysInert: hostile labels remain text and make no external request", async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://example.com/")) external.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  await openFile(page, "hostile.bpmn");
  const viewer = page.getByTestId("file-bpmn");
  await expect.poll(async () => (await labels(viewer)).join(" ")).toContain("window.__bpmnXss=2");
  await expect(viewer.locator('[data-testid="bpmn-canvas"] img')).toHaveCount(0);
  await expect(viewer.locator('[data-testid="bpmn-canvas"] script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __bpmnXss?: number }).__bpmnXss)).toBeUndefined();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

// openlore: scenario=AReferencedDiagramIsDrawnInTheReply spec=bpmn-diagrams
test("AReferencedDiagramIsDrawnInTheReply: the agent's picture becomes a real BPMN diagram", async ({ page }, testInfo) => {
  const block = await openReply(page);
  await expect.poll(() => labels(block)).toEqual(expect.arrayContaining(["Order received", "Review order", "Order reviewed"]));
  await expect(block.getByRole("button")).toHaveText(["⤢ enlarge", "⤓ download SVG", "⤓ download .bpmn", "↗ open"]);
  expect(await block.evaluate((element) => element.closest("p"))).toBeNull();
  await page.screenshot({ path: testInfo.outputPath("bpmn-conversation.png"), fullPage: true });
  await block.getByRole("button", { name: "Show BPMN diagram at full size" }).click();
  const overlay = page.getByTestId("bpmn-enlarged");
  await expect(overlay).toBeVisible();
  await expect.poll(() => labels(overlay)).toContain("Review order");
  await overlay.screenshot({ path: testInfo.outputPath("bpmn-full-size.png") });
  await page.keyboard.press("Escape");
  await expect(overlay).toHaveCount(0);
  for (let i = 0; i < 3; i += 1) {
    await block.getByRole("button", { name: "Show BPMN diagram at full size" }).click();
    await expect(overlay).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
  }
});

// openlore: scenario=AMissingDiagramSaysSo spec=bpmn-diagrams
test("AMissingDiagramSaysSo: a deleted reference names the file without a broken picture", async ({ page }) => {
  await openReply(page);
  await expect(page.getByTestId("bpmn-block-missing")).toContainText(BPMN_GONE_PATH);
  await expect(page.locator("img")).toHaveCount(0);
});

// openlore: scenario=DiagramControlsAreAvailable spec=bpmn-diagrams
test("DiagramControlsAreAvailable: SVG and BPMN downloads are real, and open shows the file viewer", async ({ page }) => {
  const block = await openReply(page);
  await expect.poll(() => labels(block)).toContain("Review order");
  const svgEvent = page.waitForEvent("download");
  await block.getByRole("button", { name: "⤓ download SVG" }).click();
  const svg = await svgEvent;
  expect(svg.suggestedFilename()).toBe("order.svg");
  expect(await readFile((await svg.path())!, "utf8")).toContain("Review order");

  const fileEvent = page.waitForEvent("download");
  await block.getByRole("button", { name: "⤓ download .bpmn" }).click();
  const file = await fileEvent;
  expect(file.suggestedFilename()).toBe("order.bpmn");
  expect(await readFile((await file.path())!, "utf8")).toBe(BPMN_EXAMPLE);

  await block.getByRole("button", { name: "↗ open" }).click();
  const viewer = page.getByTestId("file-bpmn");
  await expect(viewer).toBeVisible();
  await expect.poll(() => labels(viewer)).toContain("Review order");
});

test("RapidFileSwitchesCannotLeaveAnOlderDiagramOnScreen: the last file opened owns the canvas", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await openFile(page, "order.bpmn");
  await expect.poll(() => labels(page.getByTestId("file-bpmn"))).toContain("Order received");
  await page.getByText("hostile.bpmn", { exact: true }).dblclick();
  await page.getByText("broken.bpmn", { exact: true }).dblclick();
  const active = page.locator('[data-tab="diagrams/broken.bpmn"]');
  const viewer = active.getByTestId("file-bpmn");
  await expect(viewer).toBeVisible();
  await expect(active.getByTestId("bpmn-failure")).toContainText("diagrams/broken.bpmn");
  await expect(active.getByText("not BPMN", { exact: false })).toBeVisible();
  await expect(page.locator('[data-tab="diagrams/order.bpmn"]')).toBeHidden();
  await expect(page.locator('[data-tab="diagrams/hostile.bpmn"]')).toBeHidden();
  expect((await labels(viewer)).join(" ")).not.toContain("Order received");
  expect(errors).toEqual([]);
});

// openlore: scenario=TheDiagramFollowsTheFile spec=bpmn-diagrams
test("TheDiagramFollowsTheFile: rapid saved versions cannot leave an older diagram on screen", async ({ page }) => {
  const block = await openReply(page);
  await expect.poll(() => labels(block)).toContain("Review order");
  const file = path.join(agentRoot, BPMN_PATH);
  for (const name of ["First version", "Second version", "Third version"]) {
    await writeFile(file, BPMN_EXAMPLE.replace("Review order", name));
  }
  await expect.poll(() => labels(block)).toContain("Third version");
  const shown = (await labels(block)).join(" ");
  expect(shown).not.toContain("First version");
  expect(shown).not.toContain("Second version");
  await rm(file);
  await expect(page.getByTestId("bpmn-block-missing").first()).toContainText(BPMN_PATH);
  await expect(page.getByTestId("bpmn-block-reply")).toHaveCount(0);

  await openFile(page, "order.bpmn");
  const viewer = page.getByTestId("file-bpmn");
  await expect.poll(() => labels(viewer)).toContain("Review order");
  const saved = path.join(fileRoot, BPMN_PATH);
  for (const name of ["Saved first", "Saved second", "Saved third"]) {
    await writeFile(saved, BPMN_EXAMPLE.replace("Review order", name));
  }
  await expect.poll(() => labels(viewer)).toContain("Saved third");
  const savedLabels = (await labels(viewer)).join(" ");
  expect(savedLabels).not.toContain("Saved first");
  expect(savedLabels).not.toContain("Saved second");
});

// openlore: scenario=TheGuidanceAsksToShowTheDiagram spec=bpmn-diagrams
// openlore: scenario=ACleanDiagramPasses spec=bpmn-diagrams
// openlore: scenario=AReferencedDiagramIsDrawnInTheReply spec=bpmn-diagrams
test("TheAgentWritesChecksAndShowsBpmn: a real embedded turn writes, searches, checks and draws the file", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const client = connect(agentServer!.wsUrl());
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "new_session" });
    await client.waitFor("session_replaced", 30_000);
    await Promise.all([
      rm(path.join(agentRoot, BPMN_PATH), { force: true }),
      rm(agentLog, { force: true }),
    ]);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
    await page.goto(`${agentServer!.base}/?token=${TOKEN}`);
    const composer = page.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeEnabled();
    const steps = [
      { tool: "write", args: { path: BPMN_PATH, content: BPMN_EXAMPLE } },
      { tool: "tool_search", args: { query: "check a BPMN diagram for errors" } },
      { tool: "bpmn_check", args: { path: BPMN_PATH } },
    ];
    await composer.fill(`Draw the order process. STEPS:${JSON.stringify(steps)}`);
    await composer.press("Enter");
    const block = page.getByTestId("bpmn-block-reply").first();
    await expect(block).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => labels(block), { timeout: 30_000 }).toContain("Review order");
    await page.screenshot({ path: testInfo.outputPath("bpmn-agent-generated.png"), fullPage: true });
    expect(await readFile(path.join(agentRoot, BPMN_PATH), "utf8")).toBe(BPMN_EXAMPLE);
    const requests = (await readFile(agentLog, "utf8"))
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { tools: string[]; results: string[]; scripted: boolean; hint: boolean })
      .filter((request) => request.scripted && request.hint);
    expect(requests).toHaveLength(4);
    expect(requests[0].tools).toContain("write");
    expect(requests[0].tools).not.toContain("bpmn_check");
    expect(requests[1].tools).not.toContain("bpmn_check");
    expect(requests[2].tools).toContain("bpmn_check");
    const report = requests[3].results.join("\n");
    expect(report).toContain("valid BPMN 2.0 structure and can be drawn");
    expect(report).toContain(`![order](./${BPMN_PATH})`);
  } finally {
    client.close();
  }
});

// openlore: scenario=TheAgentArrangesAndShows spec=diagram-arrange
// openlore: scenario=AProcessWithoutADiagramIsDrawn spec=diagram-arrange
test("TheAgentArrangesAndShows: a process written without a diagram is drawn, arranged again and survives its file's removal", async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  const onDisk = path.join(agentRoot, BPMN_PATH);
  const processOnly = BPMN_EXAMPLE.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, "");
  expect(processOnly).not.toContain("BPMNDiagram");
  const client = connect(agentServer!.wsUrl());
  const logged = async () => (await readFile(agentLog, "utf8")).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as { tools: string[]; results: string[]; scripted: boolean; hint: boolean }).filter(({ hint }) => hint);
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "new_session" });
    await client.waitFor("session_replaced", 30_000);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
    await page.goto(`${agentServer!.base}/?token=${TOKEN}`);
    const composer = page.getByRole("textbox", { name: /message pi/i });
    await expect(composer).toBeEnabled();
    const arrange = { tool: "diagram_arrange", args: { path: BPMN_PATH } };
    await composer.fill(`Draw it. STEPS:${JSON.stringify([
      { tool: "write", args: { path: BPMN_PATH, content: processOnly } },
      { tool: "tool_search", args: { query: "arrange a diagram: repair its connectors, place its shapes" } },
      arrange,
      { tool: "diagram_arrange", args: { path: BPMN_PATH, layout: "flow", direction: "down" } },
      arrange,
    ])}`);
    await composer.press("Enter");
    const block = page.getByTestId("bpmn-block-reply").first();
    await expect(block).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => labels(block), { timeout: 30_000 }).toContain("Review order");
    expect(await block.locator(".djs-shape").count()).toBeGreaterThanOrEqual(3);
    expect(await block.locator(".djs-connection").count()).toBe(2);

    // One request per step and one for the reply
    await expect.poll(async () => (await logged()).filter(({ scripted }) => scripted).length, { timeout: 30_000 }).toBe(6);
    const requests = (await logged()).filter(({ scripted }) => scripted);
    expect(requests[0]!.tools).not.toContain("diagram_arrange");
    expect(requests[2]!.tools).toContain("diagram_arrange");
    const reports = requests.at(-1)!.results.slice(2);
    expect(reports[0]).toContain("was arranged");
    expect(reports[0]).toContain("valid BPMN 2.0 structure and can be drawn");
    expect(reports[0]).toContain(`![order](./${BPMN_PATH})`);
    expect(reports[1]).toContain("as a flow downwards");
    expect(reports[2]).toContain("was not changed");
    const written = await readFile(onDisk, "utf8");
    expect(written.replace(/ *<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>\r?\n/, "")).toBe(processOnly);

    // The file goes while the reply still shows it, and the agent arranges it all the same
    await rm(onDisk);
    await composer.fill(`Again. STEPS:${JSON.stringify([arrange])}`);
    await composer.press("Enter");
    await expect.poll(async () => (await logged()).at(-1)!.results.join("\n"), { timeout: 30_000 }).toContain(`No such file: ${BPMN_PATH}`);
    await expect(page.getByTestId("bpmn-block-missing").first()).toBeVisible({ timeout: 30_000 });
    await expect(composer).toBeEnabled();
    expect(pageErrors).toEqual([]);
  } finally {
    client.close();
  }
});
