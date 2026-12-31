/**
 * Queued prompts over a real connection and a real session (queued-prompts). A fake provider
 * holds each request behind a gate file of its own, so a test keeps a turn running while it
 * queues, edits and removes prompts, then releases the gates and reads what the agent was
 * actually sent.
 *
 * Each test boots a server. Keep the count low.
 */
import assert from "node:assert/strict";
import { readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/queued-prompts-provider.mjs", import.meta.url));
const FAKE_RPC = fileURLToPath(new URL("./fixtures/fake-pi-rpc.mjs", import.meta.url));
const REAL_PI = fileURLToPath(new URL("../../node_modules/@earendil-works/pi-coding-agent/dist/cli.js", import.meta.url));
const MODEL = { provider: "queue-test", id: "queue-test" };
const IMAGE = { data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", mimeType: "image/png" };
const SKILL = "---\nname: greet\ndescription: Greets the user.\n---\nSay hello warmly.\n";

async function requests(log) {
  const text = await readFile(log, "utf8").catch(() => "");
  return text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

async function eventually(check, what, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** The first message matching `predicate` received after this call. */
function next(client, predicate, timeoutMs = 30_000) {
  const seen = client.received.length;
  return client.waitFor((message) => client.received.indexOf(message) >= seen && predicate(message), timeoutMs);
}

/** The queue as the client last heard it. */
const latestQueue = (client) => client.received.filter((message) => message.type === "queue").at(-1)?.prompts ?? [];
const queueTexts = (client) => latestQueue(client).map((prompt) => prompt.text);
const users = (client) => client.received.filter((message) => message.type === "user");

async function boot(t, configFor = {}, files = {}) {
  const root = await realpath(await makeWorkspace({ "notes.md": "notes\n", ...files }));
  const config = typeof configFor === "function" ? configFor(root) : configFor;
  const log = path.join(root, "requests.jsonl");
  const gates = path.join(root, "gate");
  const server = await startServer(
    root,
    { ...(config.agentRuntime ? {} : { extensionPaths: [PROVIDER], allowedModels: [MODEL] }), ...config },
    { env: { QUEUE_LOG: log, QUEUE_GATES: gates, FAKE_PI_RPC_CONFIG: config.fakeConfig ?? "" } },
  );
  const clients = [];
  const beforeStop = [];
  const open = async () => {
    const client = connect(server.wsUrl());
    clients.push(client);
    const hello = await client.waitFor("hello", 30_000);
    return { client, hello };
  };
  // One hook, in this order: on Windows the workspace cannot be removed while the server, or its
  // Pi child, still runs in it.
  t.after(async () => {
    for (const client of clients) client.close();
    try {
      for (const cleanup of beforeStop) await cleanup();
    } finally {
      await server.stop();
    }
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const { client, hello } = await open();
  if (!config.fakeConfig && !config.agentRuntime) {
    client.send({ type: "set_model", ...MODEL });
    await client.waitFor("model_changed");
  }
  const gate = (n) => `${gates}-${n}`;
  return { root, log, gate, server, client, hello, open, beforeStop };
}

/** Start a turn held on gate 1, and return once its first request is waiting. */
async function holdTurn({ client, log, gate }, ...gates) {
  for (const n of [1, ...gates]) await writeFile(gate(n), "");
  client.send({ type: "prompt", text: "start" });
  await eventually(async () => (await requests(log)).length >= 1, "the turn's first request");
}

// openlore: scenario=AQueuedPromptWaitsAsAPendingBubble spec=queued-prompts
// openlore: scenario=AQueuedPromptJoinsTheConversationWhenDelivered spec=queued-prompts
// openlore: scenario=ALateClientSeesThePendingPrompts spec=queued-prompts
// openlore: scenario=EditAQueuedPrompt spec=queued-prompts
// openlore: scenario=AnEditStartsFromWhatWasTyped spec=queued-prompts
// openlore: scenario=RemoveAQueuedPrompt spec=queued-prompts
// openlore: scenario=APromptSentDuringAnEditQueuesAfterIt spec=queued-prompts
test("embedded: queued prompts wait as typed, are edited and removed in place, and reach the agent as edited", async (t) => {
  const ctx = await boot(t, (root) => ({ skillPaths: [path.join(root, "skills", "greet")] }), { "skills/greet/SKILL.md": SKILL });
  const { client, log, gate, open } = ctx;
  await holdTurn(ctx);

  // Queued with an image: pending, as typed, editable — and not echoed into the conversation.
  client.send({ type: "prompt", text: "/skill:greet once", images: [IMAGE] });
  await next(client, (message) => message.type === "queue" && message.prompts.length === 1);
  assert.deepEqual(latestQueue(client).map(({ text, images, kind, editable }) => ({ text, images, kind, editable })), [
    { text: "/skill:greet once", images: [IMAGE], kind: "steer", editable: true },
  ]);
  client.send({ type: "prompt", text: "second" });
  await eventually(() => queueTexts(client).length === 2, "the second prompt queued");
  assert.deepEqual(users(client).map((message) => message.text), ["start"], "a queued prompt is not in the conversation yet");

  // Another client sees the same queue on connect.
  const late = await open();
  assert.deepEqual(late.hello.queuedPrompts?.map((prompt) => prompt.text), ["/skill:greet once", "second"]);

  // Edit the first; a prompt sent right behind the edit lands after the re-queue, not inside it.
  const [first, second] = latestQueue(client);
  client.send({ type: "edit_queued_prompt", id: first.id, text: "/skill:greet twice" });
  client.send({ type: "prompt", text: "third" });
  await eventually(() => queueTexts(client).join("|") === "/skill:greet twice|second|third", "edited in place, then the new prompt");
  assert.deepEqual(latestQueue(client)[0].images, [IMAGE], "the edit keeps the image");
  assert.deepEqual(latestQueue(client).slice(0, 2).map((prompt) => prompt.id), [first.id, second.id], "queued again under the same ids");
  await eventually(() => queueTexts(late.client).join("|") === "/skill:greet twice|second|third", "the other client follows");

  client.send({ type: "remove_queued_prompt", id: second.id });
  await eventually(() => queueTexts(client).join("|") === "/skill:greet twice|third", "the second removed");

  // Release: pi delivers the queue one message at a time, each opening the next request.
  await rm(gate(1));
  await eventually(async () => (await requests(log)).length >= 3, "a request per queued prompt");
  await client.waitFor("agent_end");
  const sent = await requests(log);
  const skillTurn = sent[1].users.at(-1);
  assert.match(skillTurn.text, /Say hello warmly/, "the edited prompt, expanded again from what was typed");
  assert.match(skillTurn.text, /twice/);
  assert.doesNotMatch(skillTurn.text, /once/);
  assert.deepEqual(skillTurn.images, ["image/png"], "with its image");
  assert.equal(sent[2].users.at(-1).text, "third");
  assert.ok(sent.every((request) => request.users.every((user) => user.text !== "second")), "the removed prompt never reached the agent");

  // In the conversation once each, as typed, where the agent read them: after the reply before.
  assert.deepEqual(users(client).map((message) => message.text), ["start", "/skill:greet twice", "third"]);
  assert.deepEqual(users(client)[1].images, [IMAGE]);
  const order = client.received.map((message) => (message.type === "user" ? `user:${message.text}` : message.type === "assistant_end" ? "reply" : undefined)).filter(Boolean);
  assert.deepEqual(order, ["user:start", "reply", "user:/skill:greet twice", "reply", "user:third", "reply"]);
  assert.deepEqual(latestQueue(client), [], "nothing left pending");
});

// openlore: scenario=AnEditOfADeliveredPromptIsRefused spec=queued-prompts
// openlore: scenario=RemovingADeliveredPromptIsRefused spec=queued-prompts
// openlore: scenario=APendingPromptOutlivesAnAbort spec=queued-prompts
test("embedded: a prompt the agent received is not changed, and one left by an abort stays pending", async (t) => {
  const ctx = await boot(t);
  const { client, log, gate, open } = ctx;
  await holdTurn(ctx, 2);
  client.send({ type: "prompt", text: "A" });
  client.send({ type: "prompt", text: "B" });
  await eventually(() => queueTexts(client).join("|") === "A|B", "both queued");
  const [a] = latestQueue(client);

  // Gate 1 alone: pi delivers A, and request 2 holds with B still queued.
  await rm(gate(1));
  await eventually(async () => (await requests(log)).length >= 2, "A delivered");
  await eventually(() => queueTexts(client).join("|") === "B", "only B pending");

  const refusedEdit = next(client, (message) => message.type === "queued_prompt_refused");
  client.send({ type: "edit_queued_prompt", id: a.id, text: "A edited" });
  const edit = await refusedEdit;
  assert.match(edit.message, /no longer in the queue/);
  assert.equal(edit.text, "A edited", "the edit goes back to the composer");
  const refusedRemoval = next(client, (message) => message.type === "queued_prompt_refused");
  client.send({ type: "remove_queued_prompt", id: a.id });
  assert.equal((await refusedRemoval).text, undefined);
  assert.deepEqual(users(client).map((message) => message.text), ["start", "A"], "A is in the conversation once, unchanged");
  assert.deepEqual(queueTexts(client), ["B"], "B is still pending");

  // Stopped: pi keeps B queued, and so does the list — for every client.
  client.send({ type: "abort" });
  await client.waitFor("agent_end");
  const late = await open();
  assert.deepEqual(late.hello.queuedPrompts?.map(({ text, editable }) => ({ text, editable })), [{ text: "B", editable: true }]);

  // Edited while idle, it stays queued: an edit never starts a turn.
  const starts = client.received.filter((message) => message.type === "agent_start").length;
  client.send({ type: "edit_queued_prompt", id: latestQueue(client)[0].id, text: "B edited" });
  await eventually(() => queueTexts(client).join("|") === "B edited", "B edited while idle");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(client.received.filter((message) => message.type === "agent_start").length, starts, "no turn started");
  const before = (await requests(log)).length;

  // The next prompt takes it along.
  client.send({ type: "prompt", text: "C" });
  await eventually(async () => (await requests(log)).slice(before).some((request) => request.users.some((user) => user.text === "B edited")), "B edited delivered with the next turn");
  await eventually(() => latestQueue(client).length === 0, "nothing left pending");
});

// openlore: scenario=EditAQueuedPrompt spec=queued-prompts
// openlore: scenario=RemoveAQueuedPrompt spec=queued-prompts
test("rpc: a real Pi child's queue is edited and pruned with clear_queue and steer", async (t) => {
  const ctx = await boot(t, {
    sandbox: false,
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [REAL_PI, "--provider", MODEL.provider, "--model", MODEL.id, "--api-key", "test", "--extension", PROVIDER, "--no-approve"],
      startupTimeoutMs: 15_000,
    },
  });
  const { client, log, gate } = ctx;
  await holdTurn(ctx);
  client.send({ type: "prompt", text: "A", images: [IMAGE] });
  client.send({ type: "prompt", text: "B" });
  await eventually(() => queueTexts(client).join("|") === "A|B", "both queued in the child");
  assert.ok(latestQueue(client).every((prompt) => prompt.editable), "standard pi can take its queue back");
  const [a, b] = latestQueue(client);
  client.send({ type: "edit_queued_prompt", id: a.id, text: "A edited" });
  client.send({ type: "remove_queued_prompt", id: b.id });
  await eventually(() => queueTexts(client).join("|") === "A edited", "edited and pruned");

  await rm(gate(1));
  await client.waitFor("agent_end");
  const sent = await requests(log);
  const delivered = sent.flatMap((request) => request.users.map((user) => user.text));
  assert.ok(delivered.includes("A edited") && !delivered.includes("A") && !delivered.includes("B"), JSON.stringify(delivered));
  assert.deepEqual(sent.find((request) => request.users.some((user) => user.text === "A edited")).users.at(-1).images, ["image/png"]);
  assert.deepEqual(users(client).map((message) => message.text), ["start", "A edited"]);
});

// openlore: scenario=ARuntimeWithoutClearQueueIsReadOnly spec=queued-prompts
test("rpc: a dialect without clear_queue shows its queue read-only and refuses edits", async (t) => {
  const root = await realpath(await makeWorkspace({}));
  const fakeConfig = path.join(root, "fake-rpc.json");
  const commandLog = path.join(root, "commands.jsonl");
  await writeFile(fakeConfig, JSON.stringify({
    commandLog,
    // OMP's dialect: no get_tree, branch messages instead — and so no clear_queue either.
    failures: { get_tree: "Unknown command: get_tree" },
    omitResponseIdsFor: ["get_tree"],
    commands_: {
      get_branch_messages: { data: { messages: [] } },
      prompt: [
        { after: [{ type: "agent_start" }] },
        { data: { disposition: "queued" }, after: [{ type: "queue_update", steering: ["later"], followUp: [] }] },
      ],
    },
  }));
  const ctx = await boot(t, {
    fakeConfig,
    sandbox: false,
    agentRuntime: { mode: "rpc", executable: process.execPath, args: [FAKE_RPC], startupTimeoutMs: 15_000 },
  });
  const { client } = ctx;
  client.send({ type: "prompt", text: "start" });
  await client.waitFor("agent_start");
  client.send({ type: "prompt", text: "later" });
  await eventually(() => queueTexts(client).join("|") === "later", "queued");
  assert.equal(latestQueue(client)[0].editable, false, "no edit or remove action");
  const refused = next(client, (message) => message.type === "queued_prompt_refused");
  client.send({ type: "edit_queued_prompt", id: latestQueue(client)[0].id, text: "sooner" });
  assert.match((await refused).message, /not available with the rpc agent runtime/);
  const commands = (await readFile(commandLog, "utf8")).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line).type);
  assert.ok(!commands.includes("clear_queue"), "the child was never asked to clear");
});

// openlore: scenario=AnExtensionMessageMakesTheQueueReadOnly spec=queued-prompts
test("embedded: a message an extension queued makes the whole queue read-only", async (t) => {
  const ctx = await boot(t);
  const { client } = ctx;
  await holdTurn(ctx);
  client.send({ type: "prompt", text: "mine" });
  await eventually(() => queueTexts(client).join("|") === "mine", "mine queued");
  assert.equal(latestQueue(client)[0].editable, true);

  // The extension queues a follow-up of its own when it sees this text.
  client.send({ type: "prompt", text: "queue one for me" });
  await eventually(() => queueTexts(client).includes("from an extension"), "the extension's follow-up queued").catch((error) => {
    throw new Error(`${error.message}: ${JSON.stringify(client.received.filter((m) => !["block_delta"].includes(m.type)).map((m) => [m.type, m.text ?? m.message ?? m.prompts]))}`);
  });
  assert.deepEqual(latestQueue(client).map(({ text, kind, editable }) => ({ text, kind, editable })), [
    { text: "mine", kind: "steer", editable: false },
    { text: "queue one for me", kind: "steer", editable: false },
    { text: "from an extension", kind: "followUp", editable: false },
  ]);
  const refused = next(client, (message) => message.type === "queued_prompt_refused");
  client.send({ type: "edit_queued_prompt", id: latestQueue(client)[0].id, text: "mine, changed" });
  assert.match((await refused).message, /extension/);
  assert.equal(latestQueue(client)[0].text, "mine", "nothing was taken back");
});

// openlore: scenario=EditCreatesBranch spec=conversation-tree
// openlore: scenario=EditRefusedWhileRunning spec=conversation-tree
test("embedded: a sent prompt is edited by rewinding into a branch, and not while a turn runs", async (t) => {
  const ctx = await boot(t);
  const { client, gate } = ctx;
  client.send({ type: "prompt", text: "first ask" });
  const entries = await client.waitFor((message) => message.type === "user_entries" && message.entries.length === 1);

  // While a turn runs, the server refuses to rewind.
  const held = gate((await requests(ctx.log)).length + 1);
  await writeFile(held, "");
  const started = next(client, (message) => message.type === "agent_start");
  client.send({ type: "prompt", text: "second ask" });
  await started;
  const refused = next(client, (message) => message.type === "error");
  client.send({ type: "edit_prompt", entryId: entries.entries[0].entryId, text: "first ask, edited mid-turn" });
  assert.match((await refused).message, /while the agent is running/);
  const ended = next(client, (message) => message.type === "agent_end");
  client.send({ type: "abort" });
  await ended;
  await rm(held, { force: true });

  // Idle: the edit rewinds to before the first prompt and asks again, beside the original.
  const branched = next(client, (message) => message.type === "tree" && message.roots.length === 2);
  client.send({ type: "edit_prompt", entryId: entries.entries[0].entryId, text: "first ask, edited" });
  const tree = await branched;
  assert.deepEqual(tree.roots.map((root) => root.text).sort(), ["first ask", "first ask, edited"]);
  const last = (await requests(ctx.log)).at(-1);
  assert.deepEqual(last.users.map((user) => user.text), ["first ask, edited"], "the agent is asked the edit, without the rewound turns");
});

// openlore: scenario=TheQueueIsSentAfterAStop spec=queued-prompts
test("embedded: the queue left by a stop is sent now, all of it in the new turn's first request", async (t) => {
  const ctx = await boot(t);
  const { client, log } = ctx;
  await holdTurn(ctx);
  client.send({ type: "prompt", text: "A", images: [IMAGE] });
  client.send({ type: "prompt", text: "B" });
  await eventually(() => queueTexts(client).join("|") === "A|B", "both queued");
  const ended = next(client, (message) => message.type === "agent_end");
  client.send({ type: "abort" });
  await ended;
  // Queued again one at a time once the turn has ended, so not both at the first look.
  await eventually(() => queueTexts(client).join("|") === "A|B", "left pending by the stop");
  const before = (await requests(log)).length;

  client.send({ type: "send_queue_now" });
  await eventually(async () => (await requests(log)).length > before, "a new request");
  const first = (await requests(log))[before];
  assert.deepEqual(first.users.slice(-2).map(({ text, images }) => ({ text, images })), [
    { text: "A", images: ["image/png"] },
    { text: "B", images: [] },
  ], "both, in order, in the first request");
  await eventually(() => latestQueue(client).length === 0, "nothing left pending");
  await client.waitFor((message) => message.type === "agent_end" && client.received.filter((m) => m.type === "agent_end").length >= 2);
  assert.deepEqual(users(client).map((message) => message.text), ["start", "A", "B"], "each once in the conversation");
});

// openlore: scenario=SendingNowStopsTheStepInProgress spec=queued-prompts
test("embedded: sending now mid-turn stops the step in progress and keeps the completed one", async (t) => {
  const ctx = await boot(t);
  const { client, log, gate } = ctx;
  // Request 1 answers at once; the steer X it delivers opens request 2, held: a completed
  // step ("answer 1"), then a step in progress.
  const n = (await requests(log)).length;
  await writeFile(gate(n + 1), "");
  await writeFile(gate(n + 2), "");
  client.send({ type: "prompt", text: "start" });
  await eventually(async () => (await requests(log)).length === n + 1, "request 1");
  client.send({ type: "prompt", text: "X" });
  await eventually(() => queueTexts(client).join("|") === "X", "X queued");
  await rm(gate(n + 1));
  await eventually(async () => (await requests(log)).length === n + 2, "request 2, in progress");
  client.send({ type: "prompt", text: "Y" });
  await eventually(() => queueTexts(client).join("|") === "Y", "Y queued");

  client.send({ type: "send_queue_now" });
  await eventually(async () => (await requests(log)).length === n + 3, "the new turn's request");
  const request = (await requests(log))[n + 2];
  assert.deepEqual(request.users.map((user) => user.text), ["start", "X", "Y"]);
  assert.deepEqual(request.assistants.filter((reply) => reply.stopReason !== "aborted").map((reply) => reply.text), ["answer 1"], "the completed step is kept");
  assert.deepEqual(request.assistants.filter((reply) => reply.stopReason === "aborted").map((reply) => reply.text), [""], "the step in progress was abandoned, with nothing in it");
  await eventually(() => latestQueue(client).length === 0, "nothing left pending");
  assert.deepEqual(users(client).map((message) => message.text), ["start", "X", "Y"]);
  await rm(gate(n + 2), { force: true });
});

// openlore: scenario=SendingNowStopsTheStepInProgress spec=queued-prompts
test("rpc: a real Pi child stops its step and takes the queue in the new turn's first request", async (t) => {
  const ctx = await boot(t, {
    sandbox: false,
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [REAL_PI, "--provider", MODEL.provider, "--model", MODEL.id, "--api-key", "test", "--extension", PROVIDER, "--no-approve"],
      startupTimeoutMs: 15_000,
    },
  });
  const { client, log, gate } = ctx;
  await holdTurn(ctx);
  client.send({ type: "prompt", text: "A" });
  client.send({ type: "prompt", text: "B" });
  await eventually(() => queueTexts(client).join("|") === "A|B", "both queued in the child");
  client.send({ type: "send_queue_now" });
  await eventually(async () => (await requests(log)).length >= 2, "the new turn's request");
  assert.deepEqual((await requests(log))[1].users.map((user) => user.text), ["start", "A", "B"]);
  await eventually(() => latestQueue(client).length === 0, "nothing left pending");
  await rm(gate(1), { force: true });
});

// openlore: scenario=AQueuedPromptWaitsAsAPendingBubble spec=queued-prompts
test("embedded: prompts sent back to back are queued in the order they were sent", async (t) => {
  // A prompt naming files takes a stat per mention before it can be sent; one sent right
  // behind it, plain, used to overtake it.
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`dir${i % 6}/f${i}.md`, "x\n"]));
  const ctx = await boot(t, {}, files);
  const { client } = ctx;
  await holdTurn(ctx);
  const sent = [];
  for (let k = 0; k < 4; k++) sent.push(`A${k} about @notes.md and @dir3/f3.md`, `B${k}`);
  for (const text of sent) client.send({ type: "prompt", text });
  await eventually(() => latestQueue(client).length === sent.length, "all queued");
  assert.deepEqual(queueTexts(client), sent);
});

/** A turn whose step runs a long bash command; returns once the tool has started. */
async function turnInATool({ client, root, beforeStop }) {
  const pidFile = path.join(root, ".queue-tool-pid");
  beforeStop.push(async () => {
    // Abort may kill Git Bash before it can reap its native child on Windows.
    // Release our fixture, then verify it exited before stop() removes its cwd.
    await writeFile(path.join(root, ".queue-tool-release"), "");
    const pid = Number(await readFile(pidFile, "utf8").catch(() => ""));
    if (pid) await eventually(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch (error) {
        if (error.code === "ESRCH") return true;
        throw error;
      }
    }, "the command fixture exits before workspace removal", 5_000);
  });
  client.send({ type: "prompt", text: "run a long command" });
  await client.waitFor((message) => message.type === "tool_start" && message.toolName === "bash", 30_000);
  // tool_start precedes process creation; interrupt an actually running command.
  await eventually(async () => /^\d+$/.test(await readFile(pidFile, "utf8").catch(() => "")), "the command process starts");
}

// openlore: scenario=SendingNowStopsTheStepInProgress spec=queued-prompts
test("embedded: sending now while a tool runs sends the queue in a new turn, instead of losing it to the stopped one", async (t) => {
  const ctx = await boot(t, { sandbox: false });
  const { client, log } = ctx;
  await turnInATool(ctx);
  client.send({ type: "prompt", text: "queued during the tool" });
  await eventually(() => queueTexts(client).join("|") === "queued during the tool", "queued");

  client.send({ type: "send_queue_now" });
  // A stopped tool ends its step, and pi reads the steering queue then: had the queue still been
  // there, the stopped turn would have swallowed it into a request it aborts — no model call.
  await eventually(async () => (await requests(log)).some((request) => request.users.at(-1)?.text === "queued during the tool"), "the model is asked the queued prompt");
  await eventually(() => latestQueue(client).length === 0, "nothing left pending");
  assert.deepEqual(users(client).map((message) => message.text), ["run a long command", "queued during the tool"]);
});

// openlore: scenario=APendingPromptOutlivesAnAbort spec=queued-prompts
test("embedded: Stop while a tool runs leaves the queue pending, unsent, for the next prompt", async (t) => {
  const ctx = await boot(t, { sandbox: false });
  const { client, log } = ctx;
  await turnInATool(ctx);
  client.send({ type: "prompt", text: "keep me queued" });
  await eventually(() => queueTexts(client).join("|") === "keep me queued", "queued");
  const queuedId = latestQueue(client)[0].id;

  client.send({ type: "abort" });
  await client.waitFor((message) => message.type === "agent_end", 30_000);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(latestQueue(client).map(({ id, text }) => ({ id, text })), [{ id: queuedId, text: "keep me queued" }], "still pending, same id");
  assert.deepEqual(users(client).map((message) => message.text), ["run a long command"], "not in the conversation");
  assert.ok(!(await requests(log)).some((request) => request.users.some((user) => user.text === "keep me queued")), "the model was not sent it");

  // The next prompt takes it along, as pi does with anything left queued.
  client.send({ type: "prompt", text: "carry on" });
  await eventually(async () => (await requests(log)).some((request) => request.users.some((user) => user.text === "keep me queued")), "delivered with the next turn");
});

// The scenarios below each need a child that fails differently. One server runs them all:
// each opens a new session, and the session brings the failures and scripts it is to have.
const QUEUE_SCENARIO_PROMPTS = [
  { after: [{ type: "agent_start" }] },
  { data: { disposition: "queued" }, after: [{ type: "queue_update", steering: ["later"], followUp: [] }] },
];
const QUEUE_SCENARIOS = {
  cannotGiveBack: { failures: { clear_queue: "the queue is locked" } },
  deliveredMeanwhile: { failures: {}, commands_: { clear_queue: { data: { steering: [], followUp: [] } } } },
  willNotRequeue: { failures: { steer: "steering is closed" }, commands_: { clear_queue: { data: { steering: ["later"], followUp: [] } } } },
};
const QUEUE_SCENARIO_ORDER = ["cannotGiveBack", "deliveredMeanwhile", "willNotRequeue"];

test("rpc: the queue's refusals, one scenario per session on one server", async (t) => {
  const root = await realpath(await makeWorkspace({}));
  const fakeConfig = path.join(root, "fake-rpc.json");
  const commandLog = path.join(root, "commands.jsonl");
  const scenario = (name, n) => ({
    ...QUEUE_SCENARIOS[name],
    commands_: { prompt: QUEUE_SCENARIO_PROMPTS, ...QUEUE_SCENARIOS[name].commands_ },
    state: { sessionId: `scenario-${n}`, isStreaming: false },
    messages: [],
  });
  await writeFile(fakeConfig, JSON.stringify({
    commandLog,
    // Every scenario, the first included, starts from a new session.
    commands_: { new_session: QUEUE_SCENARIO_ORDER.map((name, n) => ({ replacement: scenario(name, n) })) },
  }));
  const { client } = await boot(t, {
    fakeConfig,
    sandbox: false,
    agentRuntime: { mode: "rpc", executable: process.execPath, args: [FAKE_RPC], startupTimeoutMs: 15_000 },
  });
  const allCommands = async () => (await readFile(commandLog, "utf8")).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));

  /** A new session with a turn running and "later" queued; the commands the child receives from here. */
  const start = async () => {
    const replaced = next(client, (message) => message.type === "session_replaced");
    client.send({ type: "new_session" });
    await replaced;
    const from = (await allCommands()).length;
    client.send({ type: "prompt", text: "start" });
    await next(client, (message) => message.type === "agent_start");
    // The queue this session announces, not the last one the client heard of.
    const queued = next(client, (message) => message.type === "queue" && message.prompts.map((prompt) => prompt.text).join("|") === "later");
    client.send({ type: "prompt", text: "later" });
    return { queued: (await queued).prompts[0], commands: async () => (await allCommands()).slice(from) };
  };
  const refusal = () => next(client, (message) => message.type === "queued_prompt_refused");

  await t.test("a queue the child cannot give back is refused by name, and Stop still stops the turn", async () => {
    const { queued, commands } = await start();
    assert.equal(queued.editable, true);

    let refused = refusal();
    client.send({ type: "edit_queued_prompt", id: queued.id, text: "sooner" });
    assert.deepEqual(await refused, { type: "queued_prompt_refused", message: "The queue could not be changed: the queue is locked", text: "sooner" });

    refused = refusal();
    client.send({ type: "remove_queued_prompt", id: queued.id });
    assert.equal((await refused).message, "The queue could not be changed: the queue is locked");

    refused = refusal();
    client.send({ type: "send_queue_now" });
    assert.equal((await refused).message, "The queue could not be sent: the queue is locked");
    assert.deepEqual(queueTexts(client), ["later"], "every failed change leaves the queue as it was");

    // Stop keeps the queue aside first, so the stopped step cannot swallow it. When that
    // fails, the turn must stop all the same — it used to keep running, the error the only sign.
    const warned = next(client, (message) => message.type === "error");
    client.send({ type: "abort" });
    assert.equal((await warned).message, "The queued messages could not be kept pending: the queue is locked");
    await eventually(async () => (await commands()).some((command) => command.type === "abort"), "the child is told to abort");
  });

  await t.test("an empty edit, and an edit of a message the agent received meanwhile, are refused", async () => {
    // The child answers the take-back with an empty queue: it delivered "later" just before.
    const { queued, commands } = await start();

    let refused = refusal();
    client.send({ type: "edit_queued_prompt", id: queued.id, text: "   " });
    assert.deepEqual(await refused, { type: "queued_prompt_refused", message: "A queued message cannot be empty — remove it instead", text: "   " });
    assert.ok(!(await commands()).some((command) => command.type === "clear_queue"), "refused before the queue is touched");

    refused = refusal();
    const delivered = next(client, (message) => message.type === "user" && message.text === "later");
    client.send({ type: "edit_queued_prompt", id: queued.id, text: "sooner" });
    assert.deepEqual(await refused, {
      type: "queued_prompt_refused",
      message: "The agent has already received that message — it can no longer be changed",
      text: "sooner",
    });
    await delivered;
    await eventually(() => latestQueue(client).length === 0, "the queue no longer lists it");
    assert.ok(!(await commands()).some((command) => command.type === "steer" && command.message === "sooner"), "the edit was not queued");
  });

  await t.test("an edited message the child will not queue is refused, with the edit offered back", async () => {
    const { queued } = await start();
    const refused = refusal();
    client.send({ type: "edit_queued_prompt", id: queued.id, text: "sooner" });
    assert.deepEqual(await refused, {
      type: "queued_prompt_refused",
      message: "The edited message could not be queued: steering is closed",
      text: "sooner",
    });
  });
});
