/**
 * Folded steps in the running app: a scripted model makes real calls, one of them held open, so the
 * row is seen forming under the reader rather than drawn from a finished conversation.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/** Reads a.md, b.md and a missing file, then edits a.md, then waits to be released before answering. */
async function scriptedModel() {
  const CALLS = [
    { name: "read", arguments: { path: "a.md" } },
    { name: "read", arguments: { path: "b.md" } },
    { name: "read", arguments: { path: "missing.md" } },
    { name: "edit", arguments: { path: "a.md", edits: [{ oldText: "alpha", newText: "omega" }] } },
  ];
  let release = () => {};
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { messages } = JSON.parse(body) as { messages: { role: string }[] };
    const done = messages.length - 1 - messages.findLastIndex((message) => message.role === "user");
    const results = messages.slice(messages.length - done).filter((message) => message.role === "tool").length;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    const call = CALLS[results];
    // Long enough for the row to have a duration to say.
    if (results === 1) await new Promise((resolve) => setTimeout(resolve, 1_500));
    if (call) {
      send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${messages.length}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] });
      send({}, "tool_calls");
    } else {
      await new Promise<void>((resolve) => { release = resolve; });
      send({ role: "assistant", content: "ALL DONE" });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, release: () => release(), close: () => server.close() };
}

const composer = (page: Page) => page.getByRole("textbox", { name: /message pi/i });
const row = (page: Page) => page.getByTestId("steps-row");
const card = (page: Page, file: string) => page.locator("[data-item-index]").filter({ has: page.locator("[data-card-toggle]") }).filter({ hasText: file });

// openlore: scenario=StepsShareOneRow spec=conversation-steps
// openlore: scenario=UnfoldAndFold spec=conversation-steps
// openlore: scenario=AFailureIsCounted spec=conversation-steps
// openlore: scenario=AResultIsNotFolded spec=conversation-steps
// openlore: scenario=EveryStepUnfolded spec=conversation-steps
// openlore: scenario=TheRowSaysHowLong spec=conversation-steps
// openlore: scenario=TheDurationSurvivesAReload spec=conversation-steps
test("an agent's steps fold into one row while it works, and survive rough handling", async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const model = await scriptedModel();
  const root = await makeWorkspace({ "a.md": "alpha\n", "b.md": "beta\n" });
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(
    path.join(root, ".pi-agent", "models.json"),
    JSON.stringify({ providers: { scripted: { baseUrl: model.baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "scripted", contextWindow: 32768, maxTokens: 4096 }] } } }),
  );
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted" }));
  const server = await startServer(root, { terminal: { enabled: false } });
  try {
    await page.goto(`${server.base}/?token=${server.token}`);
    await expect(composer(page)).toBeEditable({ timeout: 60_000 });
    await composer(page).fill("go");
    await composer(page).press("Enter");

    // The agent is still at work: the row is already there, and the edit beside it.
    await expect(row(page)).toHaveText(/^3 steps\s*[1-9]\d*s\s*read ×3\s*1 failed/, { timeout: 30_000 });
    await expect(row(page)).toHaveAttribute("aria-expanded", "false");
    await expect(card(page, "b.md")).toBeHidden();
    await expect(page.getByText("omega").first()).toBeVisible();

    // Opened during the turn, it stays open when the answer comes.
    await row(page).click();
    await expect(card(page, "b.md")).toBeVisible();
    model.release();
    await expect(page.getByText("ALL DONE")).toBeVisible();
    await expect(card(page, "b.md")).toBeVisible();

    // Monkey: an even burst of clicks leaves it as it was, an odd one folds it.
    for (let i = 0; i < 10; i++) await row(page).click({ delay: 0 });
    await expect(row(page)).toHaveAttribute("aria-expanded", "true");
    await row(page).click();
    await expect(card(page, "b.md")).toBeHidden();

    // A second turn has a row of its own; opening it leaves the first one folded.
    await composer(page).fill("again");
    await composer(page).press("Enter");
    await expect(row(page)).toHaveCount(2, { timeout: 30_000 });
    await row(page).nth(1).click();
    await expect(row(page).nth(0)).toHaveAttribute("aria-expanded", "false");
    // Its row is there from its first call: released only once it has made them all.
    await expect(row(page).nth(1)).toHaveText(/^3 steps/);
    await expect(page.getByText("omega").nth(1)).toBeAttached();
    model.release();
    await expect(page.getByText("ALL DONE")).toHaveCount(2);

    // Read back from the session file, the same steps fold the same way, timed the same.
    await page.reload();
    await expect(row(page)).toHaveCount(2, { timeout: 60_000 });
    for (const nth of [0, 1]) await expect(row(page).nth(nth)).toHaveText(/^3 steps\s*[1-9]\d*s\s*read ×3/);
    await expect(card(page, "b.md").first()).toBeHidden();

    // The preference, toggled back and forth, then kept across a reload.
    await page.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: /^Choose what is shown/ }).click();
    const every = page.getByRole("menuitemcheckbox", { name: "Steps and reasoning unfolded" });
    for (let i = 0; i < 5; i++) await every.click();
    await expect(every).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(card(page, "b.md").first()).toBeVisible({ timeout: 60_000 });
    await expect(row(page)).toHaveCount(0);

    // A new session inherits nothing of the old one's rows.
    await page.getByRole("button", { name: "New session", exact: true }).click();
    await expect(page.locator("[data-card-toggle]")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    model.release();
    await server.stop();
    model.close();
  }
});
