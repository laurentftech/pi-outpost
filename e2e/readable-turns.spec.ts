/**
 * A turn as its reader sees it, in the running app: a scripted model thinks, writes and answers, and
 * is held between two sentences so the page can be reloaded in the middle.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const FENCE = "```";
const CALLS = [
  { name: "edit", arguments: { path: "a.md", edits: [{ oldText: "alpha", newText: "omega\nand more" }] } },
  { name: "write", arguments: { path: "notes/new.md", content: "# New\n" } },
];

/** First request: thinks in three pieces, held before the last — or in one, then held. Then the two calls, then the answer. */
async function scriptedModel({ atOnce = false } = {}) {
  let release = () => {};
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { messages } = JSON.parse(body) as { messages: { role: string }[] };
    const results = messages.length - 1 - messages.findLastIndex((message) => message.role === "user");
    const turns = messages.filter((message) => message.role === "user").length;
    const done = messages.slice(messages.length - results).filter((message) => message.role === "tool").length;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    if (done === 0 && turns === 1 && atOnce) {
      send({ role: "assistant", reasoning_content: "The grid comes first. Its width is wrong. " });
      await new Promise<void>((resolve) => { release = resolve; });
    } else if (done === 0 && turns === 1) {
      send({ role: "assistant", reasoning_content: "The grid comes first. " });
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      send({ reasoning_content: "Its width is wrong. " });
      await new Promise<void>((resolve) => { release = resolve; });
      send({ reasoning_content: `So:\n\n- nine columns\n\n${FENCE}js\nconst columns = 9;\n${FENCE}\n\nNow the edit. ` });
    }
    const call = turns === 1 ? CALLS[done] : undefined;
    if (call) {
      send({ tool_calls: [{ index: 0, id: `call_${messages.length}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] });
      send({}, "tool_calls");
    } else {
      send({ role: "assistant", content: `ANSWER ${turns}\n\n${FENCE}js\nconst done = true;\n${FENCE}\n` });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, release: () => release(), close: () => server.close() };
}

/** A project whose agent talks to the model at `baseUrl`. */
async function workspace(files: Record<string, string>, baseUrl: string) {
  const root = await makeWorkspace(files);
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(
    path.join(root, ".pi-agent", "models.json"),
    JSON.stringify({ providers: { scripted: { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "scripted", reasoning: true, contextWindow: 32768, maxTokens: 4096 }] } } }),
  );
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted" }));
  return root;
}

// openlore: scenario=AMissingPartKeepsThePage spec=conversation-turns
test("a page left open across an update still shows a source file, and offers to reload", async ({ page }) => {
  const root = await workspace({ "sum.ts": "export const sum = 1;\n" }, "http://127.0.0.1:9/v1");
  const server = await startServer(root, { terminal: { enabled: false } });
  try {
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible({ timeout: 60_000 });
    // After an update, the parts the page has not fetched yet are gone.
    await page.route("**/assets/*.js", (route) => route.fulfill({ status: 404, body: "" }));
    if (!(await page.getByText("sum.ts", { exact: true }).isVisible())) await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.getByText("sum.ts", { exact: true }).dblclick(); // a file row opens on double-click
    await expect(page.getByRole("alert")).toContainText("reload it");
    await expect(page.getByText("export const sum = 1;")).toBeVisible();
    await page.unroute("**/assets/*.js");
    await page.getByRole("button", { name: "Reload the page" }).click();
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

const composer = (page: Page) => page.getByRole("textbox", { name: /message pi/i });
const closeViewer = (page: Page) => page.getByRole("button", { name: /^close/i }).last().click();
const seconds = async (page: Page) => Number.parseInt(await page.getByTestId("turn-time").innerText(), 10);

// openlore: scenario=AReasoningReceivedAtOnceIsInSight spec=conversation-turns
test("a reasoning received in one piece is in sight while the model goes on, then folds", async ({ page }) => {
  const model = await scriptedModel({ atOnce: true });
  const root = await workspace({ "a.md": "alpha\n" }, model.baseUrl);
  const server = await startServer(root, { terminal: { enabled: false } });
  const thinking = page.getByTestId("thinking").first();
  try {
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(composer(page)).toBeEditable({ timeout: 60_000 });
    await composer(page).fill("go");
    await composer(page).press("Enter");
    await expect(thinking).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("thinking-text")).toHaveText(/The grid comes first\. Its width is wrong\./, { timeout: 5_000 });
    model.release();
    await expect(page.getByText("ANSWER 1")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("thinking-text")).toHaveCount(0);
  } finally {
    model.release();
    await server.stop();
    model.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
});

// openlore: scenario=TheReasoningIsFollowed spec=conversation-turns
// openlore: scenario=ItFoldsOnceWritten spec=conversation-turns
// openlore: scenario=TheReasoningIsTimed spec=conversation-turns
// openlore: scenario=TheReasoningIsReadable spec=conversation-turns
// openlore: scenario=TheTimeRuns spec=conversation-turns
// openlore: scenario=AReloadKeepsTheTime spec=conversation-turns
// openlore: scenario=AReloadKeepsTheBeginning spec=conversation-turns
// openlore: scenario=TheFilesAreListed spec=conversation-turns
// openlore: scenario=AFileIsOneClickAway spec=conversation-turns
// openlore: scenario=ANamedLanguageIsColoured spec=conversation-turns
for (const reload of [false, true]) {
  test(`a turn says what it is about, for how long and what it wrote${reload ? ", across a reload" : ""}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const model = await scriptedModel();
    const root = await workspace({ "a.md": "alpha\n" }, model.baseUrl);
    const server = await startServer(root, { terminal: { enabled: false } });
    const thinking = page.getByTestId("thinking").first();
    const files = page.getByTestId("turn-files");
    try {
      await page.goto(`${server.base}/?token=${server.token}`);
      await expect(composer(page)).toBeEditable({ timeout: 60_000 });
      await composer(page).fill("go");
      await composer(page).press("Enter");

      // Held after its second sentence: the line follows, the time runs.
      await expect(thinking).toHaveText(/^thinking for 1s/, { timeout: 30_000 });
      await expect(page.getByTestId("thinking-text")).toHaveText(/Its width is wrong\./);
      await expect.poll(() => seconds(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
      await expect(files).toHaveCount(0);
      const before = await seconds(page);
      if (reload) {
        await page.reload();
        await expect(page.getByTestId("turn-time")).toBeVisible({ timeout: 60_000 });
        expect(await seconds(page)).toBeGreaterThanOrEqual(before);
        // Its beginning was not seen by this page: no duration is made up.
        await expect(thinking).toHaveText(/^thinking\s*[▾▸]/);
        await expect(page.getByTestId("thinking-text")).toHaveText(/The grid comes first\. Its width is wrong\./);
        // Folded, then opened by its reader: it stays open once written.
        await thinking.click();
        await expect(thinking).toHaveText(/^thinking\s*Its width is wrong\./);
        await thinking.click();
      }
      model.release();
      await expect(page.getByText("ANSWER 1")).toBeVisible({ timeout: 30_000 });
      if (!reload) {
        // Nobody touched it: it has folded, saying how long it lasted.
        await page.getByTestId("steps-row").first().or(thinking).first().waitFor();
        await expect(thinking).toHaveText(/^thought for \d+s\s*Now the edit\./);
        await expect(page.getByTestId("thinking-text")).toHaveCount(0);
      } else {
        // The beginning written before the reload and what came after it, once each.
        await expect(page.getByText("The grid comes first. Its width is wrong.")).toHaveCount(1);
        await expect(page.getByRole("listitem").filter({ hasText: "nine columns" })).toHaveCount(1);
      }
      await expect(page.getByTestId("turn-time")).toHaveCount(0);

      // The turn's files: both, one click from their content and their versions.
      await expect(files).toHaveText(/^2 files written\s*a\.md, new\.md/);
      const toggle = files.getByRole("button", { name: /files written/ });
      for (let i = 0; i < 9; i++) await toggle.click({ delay: 0 });
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(files.getByRole("listitem").first()).toHaveText(/^a\.md\s*\+2 −1\s*versions/);
      await files.getByRole("button", { name: "Versions of a.md" }).click();
      const dialog = page.getByTestId("file-versions");
      await expect(dialog.getByRole("listitem")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await files.getByRole("button", { name: "notes/new.md", exact: true }).click();
      await expect(page.getByRole("heading", { name: "New", exact: true })).toBeVisible();
      await closeViewer(page);

      // The answer's code is coloured.
      await expect(page.locator(".prose-chat .hljs-keyword").filter({ hasText: "const" }).last()).toBeVisible();

      // Copied without its language's name.
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      const code = page.getByTestId("code-block").filter({ hasText: "const done = true;" });
      await expect(code).toHaveText(/^js/);
      await code.getByRole("button").click();
      expect((await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe("const done = true;");

      // Removed underneath: the link says so and the page lives.
      await rm(path.join(root, "a.md"));
      await files.getByRole("button", { name: "a.md", exact: true }).click();
      await expect(page.getByText('"a.md" does not exist')).toBeVisible();
      await closeViewer(page);
      await expect(page.getByText("ANSWER 1")).toBeVisible();

      // A second turn that writes nothing has no row; the first keeps its own.
      await composer(page).fill("again");
      await composer(page).press("Enter");
      await expect(page.getByText("ANSWER 2")).toBeAttached({ timeout: 30_000 });
      await expect(files).toHaveCount(1);

      // Read back from the session: the reasoning has no duration, and unfolds into formatted text.
      await page.reload();
      await expect(files).toHaveCount(1, { timeout: 60_000 });
      await expect(thinking).toHaveText(/^thinking\s*Now the edit\./);
      if (!(await thinking.isVisible())) await page.getByTestId("steps-row").first().click();
      await thinking.click();
      await expect(page.getByRole("listitem").filter({ hasText: "nine columns" })).toBeVisible();
      await expect(page.getByTestId("code-block").filter({ hasText: "const columns = 9;" })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      model.release();
      await server.stop();
      model.close();
    }
  });
}
