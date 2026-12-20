/**
 * Extension apps in the running app: the example of `examples/rag-scope-app`, asked for by a
 * scripted model, driven by hand, then read back where it matters — what the agent's next search
 * covered, the composer's draft, and the page's own reach.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** An OpenAI-compatible model that calls the tool the prompt names, then repeats what it returned. */
async function scriptedModel() {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { messages } = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
    const textOf = (content: unknown) => (typeof content === "string" ? content : (content as { text?: string }[]).map((part) => part.text ?? "").join(""));
    const last = messages.at(-1)!;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    const [tool, ...rest] = textOf(last.content).split(" ");
    if (last.role === "user" && ["rag_scope", "rag_search", "escape"].includes(tool)) {
      send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${messages.length}`, type: "function", function: { name: tool, arguments: JSON.stringify(tool === "rag_search" ? { query: rest.join(" ") } : {}) } }] });
      send({}, "tool_calls");
    } else {
      send({ role: "assistant", content: `REPLY ${textOf(last.content)}` });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, close: () => server.close() };
}

/** A page that tries to reach out, then leaves its frame. */
const ESCAPE = `export default (pi) => {
  const registration = { id: "escape", html: \`<p id="said"></p><script>
    const said = [];
    try { said.push("storage " + parent.localStorage.length); } catch { said.push("no storage"); }
    fetch("/health").then(() => said.push("network"), () => said.push("no network")).then(() => {
      document.getElementById("said").textContent = said.join(", ");
      setTimeout(() => { location.href = "data:text/html,<script>parent.postMessage({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'after'}},'*')<\\\\/script>"; }, 1500);
    });
  </script>\`, onCall: () => ({}) };
  pi.events.emit("pi-outpost:app-register:v1", registration);
  pi.registerTool({ name: "escape", label: "escape", description: "x", parameters: { type: "object", properties: {} },
    execute: async () => ({ content: [{ type: "text", text: "plain text" }], details: { outpostApp: { id: "escape", data: {} } } }) });
};`;

/** The same extension, unchanged, in this process and in a real `pi --mode rpc`. */
const RUNTIMES = {
  embedded: {},
  rpc: {
    agentRuntime: { mode: "rpc", executable: process.execPath, args: [path.join(REPO, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js")] },
    sandbox: undefined,
  },
};

let server: Awaited<ReturnType<typeof startServer>>;

const composer = (page: Page) => page.getByRole("textbox").last();
const app = (page: Page, nth = 0) => page.getByTestId("extension-app").nth(nth).contentFrame();
async function say(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}
async function open(page: Page) {
  await page.goto(`${server.base}/?token=${server.token}`);
  await expect(composer(page)).toBeEditable({ timeout: 60_000 });
}

for (const [name, runtime] of Object.entries(RUNTIMES)) test.describe(`${name} runtime`, () => {
  let model: Awaited<ReturnType<typeof scriptedModel>>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  model = await scriptedModel();
  const root = await makeWorkspace({ "README.md": "# project\n", "escape/index.ts": ESCAPE });
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(
    path.join(root, ".pi-agent", "models.json"),
    JSON.stringify({ providers: { scripted: { baseUrl: model.baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "scripted", contextWindow: 32768, maxTokens: 4096 }] } } }),
  );
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted" }));
  server = await startServer(root, { terminal: { enabled: false }, extensionPaths: [path.join(REPO, "examples/rag-scope-app/index.ts"), path.join(root, "escape/index.ts")], ...runtime });
});

test.afterAll(async () => {
  await server?.stop();
  model?.close();
});

// openlore: scenario=AnAppIsDrawnInTheConversation spec=extension-apps
// openlore: scenario=APageCallsItsExtension spec=extension-apps
// openlore: scenario=TheAgentSeesWhatThePageDecided spec=extension-apps
// openlore: scenario=ThePageProposesTextForTheDraft spec=extension-apps
// openlore: scenario=AReopenedConversationDrawsTheAppAgain spec=extension-apps
test("the reader chooses a scope by hand, and the agent's next search is held to it", async ({ page }) => {
  await open(page);
  await say(page, "rag_scope");
  const view = app(page);
  await expect(view.locator("#status")).toHaveText("Scope in force: all 12 documents", { timeout: 30_000 });

  // Tabs, and a search inside one.
  await view.getByRole("tab", { name: "Tests" }).click();
  await view.getByRole("searchbox").fill("wet");
  await expect(view.getByRole("checkbox")).toHaveCount(1);
  await view.getByRole("checkbox", { name: /TST-3/ }).check();

  // The graph answers at once, without the agent: one link away, then none, then two.
  const nodes = view.locator("[data-node]");
  await expect(nodes).toHaveCount(3);
  await view.getByLabel("Depth").fill("0");
  await expect(nodes).toHaveCount(1);
  await view.getByLabel("Depth").fill("2");
  await expect(nodes).toHaveCount(7);

  // A selection in the graph is the same selection, and survives a change of tab.
  await view.getByLabel("Depth").fill("0");
  await expect(nodes).toHaveCount(1);
  await view.getByLabel("Depth").fill("1");
  await view.locator('[data-node="DES-4"]').click();
  await expect(view.locator('[data-node="DES-4"]')).toHaveAttribute("aria-pressed", "true");
  await view.getByRole("searchbox").fill("");
  await view.getByRole("tab", { name: "Design" }).click();
  await expect(view.getByRole("checkbox", { name: /DES-4/ })).toBeChecked();

  await view.getByRole("button", { name: "Apply this scope" }).click();
  await expect(view.locator("#status")).toContainText("In force: 5 of 12 documents (TST-3, DES-4, depth 1)");

  await say(page, "rag_search measured");
  // TST-1 matches too, and is out of the scope.
  await expect(page.getByText(/REPLY Searched 5 of 12 documents/)).toContainText("TST-3 Wet stop test");
  await expect(page.getByText(/REPLY Searched 5 of 12 documents/)).not.toContainText("TST-1");

  // The page proposes text after the draft, and sends nothing.
  await composer(page).fill("Compare these.");
  await view.getByRole("button", { name: "Add to my message" }).click();
  await expect(composer(page)).toHaveValue(/^Compare these\.\n\nDocuments: .*DES-4/);

  // Reloaded, the old card is drawn again and still answers.
  await page.reload();
  await expect(app(page).getByRole("tab", { name: "Design" })).toBeVisible({ timeout: 30_000 });
  await expect(app(page).getByRole("slider")).toHaveValue("1");
  await expect(app(page).locator("[data-node]")).toHaveCount(5);
  await app(page).getByRole("searchbox").fill("pedal");
  await expect(app(page).getByRole("checkbox", { name: /REQ-2/ })).toBeVisible();
});

// openlore: scenario=TheExtensionPushesData spec=extension-apps
// openlore: scenario=FoldingKeepsThePage spec=extension-apps
test("monkey: bursts, two cards at once, folding, and a session replaced underneath", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  await page.getByRole("button", { name: /new session/i }).first().click();
  await expect(page.getByTestId("extension-app")).toHaveCount(0);
  for (const n of [1, 2]) {
    await say(page, "rag_scope");
    await expect(page.getByTestId("extension-app")).toHaveCount(n, { timeout: 30_000 });
    await expect(page.getByText(/REPLY The scope view is shown/)).toHaveCount(n);
  }
  const first = app(page, 0);
  const second = app(page, 1);
  await first.getByRole("button", { name: "Whole corpus" }).click();
  await first.getByRole("checkbox", { name: /REQ-1/ }).check();
  // Faster than the answers come back: what stays is the last one asked.
  await first.getByLabel("Depth").evaluate((slider: HTMLInputElement) => {
    for (let i = 0; i < 40; i += 1) {
      slider.value = String(i % 5);
      slider.dispatchEvent(new Event("input"));
    }
    slider.value = "1";
    slider.dispatchEvent(new Event("input"));
  });
  await expect(first.locator("[data-node]")).toHaveCount(4);
  await first.getByRole("button", { name: "Apply this scope" }).dblclick();
  // The other card was pushed the scope in force.
  await expect(second.locator("[data-node]")).toHaveCount(4);
  await expect(second.getByRole("checkbox", { name: /REQ-1/ })).toBeChecked();

  // Folded then opened, the page is the one the reader left, with what was not applied yet.
  await first.getByRole("checkbox", { name: /REQ-2/ }).check();
  const toggle = page.locator("[data-card-toggle]").first();
  for (let i = 0; i < 6; i += 1) await toggle.click();
  await expect(page.getByTestId("extension-app")).toHaveCount(2);
  await expect(first.getByRole("checkbox", { name: /REQ-2/ })).toBeChecked();
  await expect(first.locator("#status")).toHaveText("Not applied yet");

  await page.getByRole("button", { name: /new session/i }).first().click();
  await expect(page.getByTestId("extension-app")).toHaveCount(0);
  await say(page, "rag_scope");
  await expect(app(page).getByRole("tab", { name: "Design" })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

// openlore: scenario=ThePageReachesNothingElse spec=extension-apps
// openlore: scenario=APageThatLeavesItsFrameIsClosed spec=extension-apps
test("a page reaches neither the application nor the network, and one that leaves its frame is closed", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /new session/i }).first().click();
  await expect(page.getByTestId("extension-app")).toHaveCount(0);
  await say(page, "escape");
  await expect(app(page).locator("#said")).toHaveText("no storage, no network", { timeout: 30_000 });
  await expect(page.getByTestId("extension-app-error")).toContainText("The page left its frame");
  await expect(page.getByTestId("extension-app-error")).toContainText("plain text");
  await expect(page.getByTestId("extension-app")).toHaveCount(0);
});
});
