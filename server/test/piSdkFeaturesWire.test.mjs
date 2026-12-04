/**
 * Three things the Pi SDK reports and pi-outpost now passes on, through a real server:
 * the problems Pi finds when it builds a session, what an extension's dialog waits for, and the
 * model usage /btw records outside the conversation (`pi.appendUsage()`).
 */
import assert from "node:assert/strict";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const MODEL = { provider: "btw-test", id: "btw-test" };
const remove = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/** The first message matching `predicate` received after this call. */
function next(client, predicate, timeoutMs = 30_000) {
  const seen = client.received.length;
  return client.waitFor((message) => client.received.indexOf(message) >= seen && predicate(message), timeoutMs);
}

const notify = (message) => message.type === "extension_ui_request" && message.method === "notify";

// openlore: scenario=PiProblemsAreShown spec=extension-startup
test("a problem Pi finds building the session is shown to the project's clients, and to one connecting later", async (t) => {
  const root = await realpath(await makeWorkspace());
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  // A typo Pi reports as a diagnostic since 1.7.0, instead of failing later on "model not found".
  await writeFile(path.join(root, ".pi-agent", "models.json"), JSON.stringify({ providers: { local: { baseUrl: "http://127.0.0.1:1", api: "openai-completions", models: [{ id: "m", contextWindow: "32000" }] } } }));
  const server = await startServer(root);
  t.after(() => server.stop());
  const first = connect(server.wsUrl());
  t.after(() => first.close());
  await first.waitFor("hello");
  const shown = await first.waitFor((message) => notify(message) && /models\.json/.test(message.message));
  assert.match(shown.message, /^pi: /, "said as Pi's");
  assert.ok(shown.notifyType === "warning" || shown.notifyType === "error", shown.notifyType);

  const later = connect(server.wsUrl());
  t.after(() => later.close());
  await later.waitFor("hello");
  const again = await later.waitFor((message) => notify(message) && /models\.json/.test(message.message));
  assert.equal(again.message, shown.message, "a client connecting later is told too");
});

// openlore: scenario=ADialogSaysWhatItWaitsFor spec=components
test("an extension's dialog says what it waits for, and its answer still comes back", async (t) => {
  const root = await realpath(await makeWorkspace());
  const server = await startServer(root, { extensionPaths: [fixture("dialog-kind-extension.mjs")] });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello");
  const dialog = next(client, (message) => message.type === "extension_ui_request" && message.method === "confirm");
  client.send({ type: "prompt", text: "/ask-permission" });
  const request = await dialog;
  assert.equal(request.blockedKind, "permission");
  assert.equal(request.title, "Run the deploy script?");
  const answer = next(client, (message) => notify(message) && /^answered:/.test(message.message));
  client.send({ type: "extension_ui_response", id: request.id, confirmed: true });
  assert.equal((await answer).message, "answered: true");
});

// openlore: scenario=SideQuestionsAreCounted spec=session-usage
test("/btw's usage is recorded in the session, sent as it arrives and with the snapshot, and a new conversation starts without it", async (t) => {
  const root = await realpath(await makeWorkspace({ "notes.md": "We decided to ship on Friday.\n" }));
  const server = await startServer(root, { extensionPaths: [fixture("btw-provider.mjs")], allowedModels: [MODEL] });
  t.after(async () => {
    await server.stop();
    await remove(root);
  });
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const hello = await client.waitFor("hello");
  assert.deepEqual(hello.recordedUsage ?? [], [], "nothing recorded yet");
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed");

  const recorded = next(client, (message) => message.type === "recorded_usage");
  client.send({ type: "prompt", text: "/btw what did we decide?" });
  const first = (await recorded).recordedUsage;
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, "btw");
  assert.deepEqual(
    { input: first[0].usage.input, output: first[0].usage.output, totalTokens: first[0].usage.totalTokens },
    { input: 120, output: 30, totalTokens: 150 },
  );
  assert.ok(Math.abs(first[0].usage.cost - 0.0021) < 1e-9, String(first[0].usage.cost));

  const second = next(client, (message) => message.type === "recorded_usage" && message.recordedUsage.length === 2);
  client.send({ type: "prompt", text: "/btw and when?" });
  await second;

  const later = connect(server.wsUrl());
  t.after(() => later.close());
  assert.equal((await later.waitFor("hello")).recordedUsage?.length, 2, "a client connecting later gets them in the snapshot");

  client.send({ type: "new_session" });
  const replaced = await next(client, (message) => message.type === "session_replaced");
  assert.deepEqual(replaced.recordedUsage ?? [], [], "a new conversation starts without them");
});
