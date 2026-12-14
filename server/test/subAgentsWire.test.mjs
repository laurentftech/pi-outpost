/** Sub-agents over a real server: an extension's real session, followed by the clients of its own conversation and no other's. */
import assert from "node:assert/strict";
import { readFile, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const EXTENSION = fileURLToPath(new URL("./fixtures/sub-agent-extension.mjs", import.meta.url));

let root;
let server;
before(async () => {
  root = await realpath(await makeWorkspace({ "README.md": "# Short\n" }));
  server = await startServer(root, { extensionPaths: [EXTENSION], sandbox: { root, allowWrite: false, allowBash: false } });
});
after(() => server?.stop());

const lists = (client) => client.received.filter((message) => message.type === "sub_agents").map((message) => message.agents);
const textOf = (message) => message.items.flatMap((item) => (item.kind === "assistant" ? item.blocks : [])).map((block) => block.text ?? "").join("");

for (const [where, command] of [
  ["in the server", "/delegate"],
  ["in a process of its own", "/delegate-apart"],
]) {
  // openlore: scenario=ADetachedSubAgentIsFollowed spec=sub-agent-activity
  test(`SubAgentsAtWorkAreShown, ASubAgentsConversationIsReadLive: as it goes, to its end, and to a client that comes later (${where})`, async () => {
    const client = connect(server.wsUrl());
    const hello = await client.waitFor("hello");
    assert.equal(hello.subAgents, undefined, "none yet");
    client.send({ type: "prompt", text: command });
    const working = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.lastCall !== undefined);
    const [agent] = working.agents;
    assert.equal(agent.name, "Reader");
    assert.equal(agent.task, "Read the README");
    assert.deepEqual(agent.lastCall, { tool: "read", detail: "README.md" });
    assert.equal(agent.status, "running");

    client.send({ type: "watch_sub_agent", id: agent.id });
    const partial = await client.waitFor((message) => message.type === "sub_agent_conversation" && /The README/.test(textOf(message)));
    assert.notEqual(textOf(partial), "The README is short.", "read while it was being written");
    assert.equal(partial.id, agent.id);
    assert.ok(partial.items.some((item) => item.kind === "tool" && item.toolName === "read" && item.output.includes("# Short")), "its tool call, with the result");
    await client.waitFor((message) => message.type === "sub_agent_conversation" && textOf(message) === "The README is short.");
    const ended = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.status === "done");
    assert.equal(ended.agents[0].contextTokens, 321);

    // Nobody waits for it and its session is disposed of: still there to be read.
    const late = connect(server.wsUrl());
    const { subAgents } = await late.waitFor("hello");
    assert.deepEqual(subAgents.map(({ id, status }) => ({ id, status })), [{ id: agent.id, status: "done" }]);
    late.send({ type: "watch_sub_agent", id: agent.id });
    assert.equal(textOf(await late.waitFor("sub_agent_conversation")), "The README is short.");
    late.close();

    // Watching stopped: what another one does is listed, not read out.
    client.send({ type: "watch_sub_agent", id: null });
    const heard = client.received.filter((message) => message.type === "sub_agent_conversation").length;
    client.send({ type: "prompt", text: `${command} nobody` });
    await client.waitFor((message) => message.type === "sub_agents" && message.agents.length === 2 && message.agents[1].status === "done");
    assert.equal(client.received.filter((message) => message.type === "sub_agent_conversation").length, heard);

    client.send({ type: "new_session" });
    const replaced = await client.waitFor("session_replaced");
    assert.equal(replaced.subAgents, undefined, "a new conversation has none");
    client.close();
  });

  test(`ASubAgentIsListedInItsOwnConversation: not in the project's other one (${where})`, async () => {
    const main = connect(server.wsUrl());
    await main.waitFor("hello");
    const side = connect(server.wsUrl());
    await side.waitFor("hello");
    side.send({ type: "open_side_session", root });
    // The side session was built last: what it leaves behind must not take the main one's sub-agents.
    await side.waitFor((message) => message.type === "workspace_switched" && !message.agentStarting);
    main.send({ type: "prompt", text: command });
    await main.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.status === "done");
    assert.deepEqual(lists(side), []);
    side.send({ type: "prompt", text: command });
    const own = await side.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.status === "done");
    assert.equal(own.agents.length, 1);
    assert.ok(lists(main).every((agents) => agents.length === 1 && agents[0].id !== own.agents[0].id));
    for (const client of [main, side]) {
      client.send({ type: "new_session" });
      await client.waitFor("session_replaced");
      client.close();
    }
  });
}

for (const [where, command] of [
  ["in the server", "/delegate"],
  ["in a process of its own", "/delegate-apart"],
]) {
  // openlore: scenario=AStoppedSubAgentIsNotTakenForAFinishedOne spec=sub-agent-activity
  test(`ASubAgentIsStopped, AStoppedSubAgentIsNotTakenForAFinishedOne: cut short, and its extension told why (${where})`, async () => {
    await rm(path.join(root, "delegate.outcome"), { force: true });
    const client = connect(server.wsUrl());
    await client.waitFor("hello");
    client.send({ type: "stop_sub_agent", id: "none by this id" });
    client.send({ type: "prompt", text: command });
    const { agents } = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.lastCall !== undefined);
    const { id } = agents[0];
    client.send({ type: "watch_sub_agent", id });
    await client.waitFor((message) => message.type === "sub_agent_conversation" && /The/.test(textOf(message)));
    // Twice, as an impatient user clicks.
    client.send({ type: "stop_sub_agent", id });
    client.send({ type: "stop_sub_agent", id });
    const ended = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.status !== "running");
    assert.equal(ended.agents[0].status, "stopped");
    const outcome = async () => readFile(path.join(root, "delegate.outcome"), "utf8").catch(() => "");
    for (let attempt = 0; attempt < 100 && !(await outcome()); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(await outcome(), "Stopped by the user before it had finished. | Stopped by the user before it had finished.");
    const read = client.received.filter((message) => message.type === "sub_agent_conversation").at(-1);
    assert.doesNotMatch(textOf(read), /short/);
    // One that has ended is no error, and stays as it ended.
    client.send({ type: "stop_sub_agent", id });
    client.send({ type: "new_session" });
    await client.waitFor("session_replaced");
    assert.deepEqual(client.received.filter((message) => message.type === "error"), []);
    client.close();
  });
}

// openlore: scenario=ADetachedSubAgentsLastWordIsKept spec=sub-agent-activity
test("ADetachedSubAgentsLastWordIsKept: done, with its whole reply, for one whose process ends with its work", async () => {
  const client = connect(server.wsUrl());
  await client.waitFor("hello");
  client.send({ type: "prompt", text: "/delegate-apart leaving" });
  const { agents } = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.endedAt !== undefined);
  assert.equal(agents[0].status, "done");
  client.send({ type: "watch_sub_agent", id: agents[0].id });
  assert.equal(textOf(await client.waitFor("sub_agent_conversation")), "The README is short.");
  client.send({ type: "new_session" });
  await client.waitFor("session_replaced");
  client.close();
});

// openlore: scenario=ADetachedSubAgentsDeathIsTold spec=sub-agent-activity
test("ASubAgentsEndIsTold: stopped, for one whose process died while it wrote", async () => {
  const client = connect(server.wsUrl());
  await client.waitFor("hello");
  client.send({ type: "prompt", text: "/delegate-apart" });
  await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.lastCall !== undefined);
  process.kill(Number(await readFile(path.join(root, "delegate.pid"), "utf8")), "SIGKILL");
  const ended = await client.waitFor((message) => message.type === "sub_agents" && message.agents[0]?.endedAt !== undefined);
  assert.equal(ended.agents[0].status, "stopped");
  client.close();
});
