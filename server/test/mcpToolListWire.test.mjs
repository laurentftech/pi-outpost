/**
 * A global MCP server, through the real server: it connects in the background, after the snapshot
 * that lists the tools, and its tools are told when they exist. And a search for one already
 * loaded says so, instead of "No matching tools found."
 *
 * `gated-mcp-server.cjs` connects when its gate file exists, so nothing here guesses at timing.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const PROVIDER = fixture("scripted-tools-provider.mjs");
const REAL_PI = fileURLToPath(new URL("../../node_modules/@earendil-works/pi-coding-agent/dist/cli.js", import.meta.url));
const MODEL = { provider: "scripted-tools-test", id: "scripted-tools-test" };
const ZEBRA = "mcp__probe__zebra_lookup";
const HERON = "mcp__probe__heron_count";
const remove = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
const listed = (message) => (message.tools ?? []).map((tool) => tool.name).filter((name) => name.startsWith("mcp__")).sort();
const tells = (message) => message.type === "tools_changed" && listed(message).length === 2;

async function until(condition, what, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** A project whose agent directory configures the gated server for every project. */
async function project(exposure = "deferred") {
  const root = await realpath(await makeWorkspace());
  const outside = await mkdtemp(path.join(tmpdir(), "mcp-tool-list-"));
  const gate = path.join(outside, "gate");
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  const probe = { command: process.execPath, args: [fixture("gated-mcp-server.cjs"), gate], exposure };
  await writeFile(path.join(root, ".pi-agent", "mcp.json"), JSON.stringify({ mcpServers: { probe } }));
  return { root, outside, open: () => writeFile(gate, ""), shut: () => remove(gate) };
}

// openlore: scenario=ToolsThatArriveLateAreListed spec=agent
// openlore: scenario=AResumedProjectListsItsTools spec=agent
// openlore: scenario=AnotherProjectIsNotTold spec=agent
test("tools of an MCP server that connects late reach the clients of that project: opened, new session, and back from retirement", { timeout: 180_000 }, async (t) => {
  const { root, outside, open, shut } = await project();
  const beta = await realpath(await makeWorkspace());
  const server = await startServer(root, { openProjects: [beta], workspaceIdleTimeoutMs: 1_500 });
  const client = connect(server.wsUrl());
  const watcher = connect(server.wsUrl());
  t.after(async () => {
    client.close();
    watcher.close();
    await server.stop();
    await remove(beta);
    await remove(outside);
  });
  assert.deepEqual(listed(await client.waitFor("hello")), [], "not connected: not listed");
  await watcher.waitFor("hello");
  await open();
  assert.deepEqual(listed(await client.waitFor(tells)), [HERON, ZEBRA]);
  await watcher.waitFor(tells);

  // Opened: the snapshot is sent first, the tools follow.
  await shut();
  client.received.length = 0;
  watcher.received.length = 0;
  client.send({ type: "switch_workspace", root: beta });
  const opened = await client.waitFor("workspace_switched");
  assert.deepEqual(listed(opened), []);
  await open();
  await client.waitFor(tells);

  // A new session in it.
  await shut();
  client.received.length = 0;
  client.send({ type: "new_session" });
  assert.deepEqual(listed(await client.waitFor("session_replaced")), []);
  await open();
  await client.waitFor(tells);
  assert.ok(!watcher.received.some((message) => message.type === "tools_changed"), "the other project's client hears of none of it");

  // Left until it is retired, then shown again: its session is built anew.
  client.received.length = 0;
  client.send({ type: "switch_workspace", root });
  const back = await client.waitFor("workspace_switched");
  assert.deepEqual(listed(back), [HERON, ZEBRA], "the default project kept its own");
  await until(() => server.log().includes(`retiring ${path.basename(beta)}`), "beta to be retired");
  await shut();
  client.received.length = 0;
  client.send({ type: "switch_workspace", root: beta });
  const resumed = await client.waitFor("workspace_switched");
  assert.notEqual(resumed.sessionId, opened.sessionId, "a session built anew");
  assert.deepEqual(listed(resumed), []);
  await open();
  assert.deepEqual(listed(await client.waitFor(tells)), [HERON, ZEBRA]);
});

const search = { tool: "tool_search", args: { query: "zebra lookup" } };

/** Plays search, search again, call; returns the three results the model was handed. */
async function searchTwiceThenCall(client, log) {
  client.send({ type: "prompt", text: `STEPS:${JSON.stringify([search, search, { tool: ZEBRA }])}` });
  let results = [];
  await until(async () => {
    const lines = (await readFile(log, "utf8").catch(() => "")).split(/\r?\n/).slice(0, -1).filter(Boolean);
    results = lines.map((line) => JSON.parse(line).results).find((each) => each.length === 3) ?? [];
    return results.length === 3;
  }, "the three results");
  return results;
}

function assertFoundAgain([first, second, called]) {
  assert.match(first, /^Loaded \d+ tools?\./);
  assert.ok(first.includes(ZEBRA));
  assert.ok(!first.includes("Already loaded"), "what this search loaded is not called already loaded");
  assert.ok(second.includes(`Already loaded, call them directly without searching again:\n- ${ZEBRA}: Look up a zebra`), second);
  assert.ok(!second.includes("No matching tools found"), second);
  assert.equal(called, "zebra_lookup answered");
}

// openlore: scenario=ALoadedToolIsFoundAgain spec=agent
// openlore: scenario=AToolLoadedIsListedActive spec=agent
for (const exposure of ["deferred", "codemode"]) {
  test(`searched again, a loaded ${exposure} MCP tool is named as loaded, and listed active`, { timeout: 120_000 }, async (t) => {
    const { root, outside, open } = await project(exposure);
    await open();
    const log = path.join(outside, "requests.jsonl");
    const server = await startServer(root, { extensionPaths: [PROVIDER], allowedModels: [MODEL] }, { env: { SCRIPTED_TOOLS_LOG: log } });
    const client = connect(server.wsUrl());
    t.after(async () => {
      client.close();
      await server.stop();
      await remove(outside);
    });
    await client.waitFor("hello");
    assertFoundAgain(await searchTwiceThenCall(client, log));
    await client.waitFor((message) => message.type === "tools_changed" && message.tools.some((tool) => tool.name === ZEBRA && tool.active));
  });
}

// openlore: scenario=ALoadedToolIsFoundAgainInAChild spec=agent
test("a supervised child names a loaded MCP tool too", { timeout: 120_000 }, async (t) => {
  const { root, outside, open } = await project();
  await open();
  const log = path.join(outside, "requests.jsonl");
  const server = await startServer(
    root,
    {
      sandbox: false,
      agentRuntime: {
        mode: "rpc",
        executable: process.execPath,
        args: [REAL_PI, "--provider", MODEL.provider, "--model", MODEL.id, "--api-key", "test", "--extension", PROVIDER, "--no-approve"],
        startupTimeoutMs: 15_000,
      },
    },
    { env: { SCRIPTED_TOOLS_LOG: log } },
  );
  const client = connect(server.wsUrl());
  t.after(async () => {
    client.close();
    await server.stop();
    await remove(outside);
  });
  await client.waitFor("hello");
  assertFoundAgain(await searchTwiceThenCall(client, log));
});
