/**
 * A prompt that arrives while a session change is in flight waits for it, then runs in the session
 * the change landed on (`SessionChangeSerialization`). The runtime says `session_replaced` before
 * the switch has finished (the server still syncs the work plan), so a client that sends a prompt
 * as soon as it reads that event — the interface does — lands it inside the switch. Refused, it was
 * lost: the client had cleared its composer (the intermittent `document-tool-resume` e2e).
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/scripted-tools-provider.mjs", import.meta.url));
const SWITCHES = 8;

// openlore: scenario=PromptDuringNavigation spec=api
test("PromptDuringNavigation: a prompt sent the moment session_replaced arrives runs once the switch has finished, and is never refused", async () => {
  const root = await makeWorkspace();
  // The switch held open a moment after session_replaced, so the prompt lands inside it every time.
  const server = await startServer(root, { extensionPaths: [PROVIDER], allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }] }, { env: { PI_OUTPOST_TEST_SESSION_SETTLE_MS: "300" } });
  const client = connect(server.wsUrl());
  const after = (seen, predicate) => client.waitFor((m) => client.received.indexOf(m) >= seen && predicate(m), 30_000);
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
    let seen = client.received.length;
    client.send({ type: "prompt", text: "first" });
    await after(seen, (m) => m.type === "agent_end");
    seen = client.received.length;
    client.send({ type: "list_sessions" });
    const saved = (await after(seen, (m) => m.type === "sessions")).sessions[0];
    assert.ok(saved?.path, "a saved session to switch to");

    // On the event itself, before anything else runs: what a client acting on it does.
    let armed;
    client.ws.on("message", (data) => {
      if (armed === undefined) return;
      if (JSON.parse(String(data)).type !== "session_replaced") return;
      client.send({ type: "prompt", text: armed });
      armed = undefined;
    });
    for (let i = 0; i < SWITCHES; i++) {
      seen = client.received.length;
      armed = `sent on session_replaced ${i}`;
      client.send({ type: "switch_session", path: saved.path });
      await after(seen, (m) => m.type === "session_replaced");
      const end = await after(seen, (m) => m.type === "agent_end" || (m.type === "error" && /Session change already in progress/.test(m.message)));
      assert.equal(end.type, "agent_end", `switch ${i}: the prompt sent on session_replaced was refused (${end.message ?? ""})`);
      const since = client.received.slice(seen);
      assert.match(JSON.stringify(since), new RegExp(`sent on session_replaced ${i}`), `switch ${i}: the turn ran the prompt sent during the switch`);
    }
  } finally {
    client.close();
    await server.stop();
  }
});

// openlore: scenario=ConcurrentEdits spec=api
test("ConcurrentEdits: a second edit of a past prompt, sent while the first rewinds, is refused; the first goes through", async () => {
  const root = await makeWorkspace();
  // The first rewind held open a moment, so the second edit arrives while it is in flight.
  const server = await startServer(root, { extensionPaths: [PROVIDER], allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }] }, { env: { PI_OUTPOST_TEST_SESSION_SETTLE_MS: "300" } });
  const first = connect(server.wsUrl());
  const second = connect(server.wsUrl());
  try {
    await first.waitFor("hello", 30_000);
    await second.waitFor("hello", 30_000);
    first.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await first.waitFor("model_changed");
    let seen = first.received.length;
    first.send({ type: "prompt", text: "to be edited" });
    await first.waitFor((m) => first.received.indexOf(m) >= seen && m.type === "agent_end", 30_000);
    const entries = await first.waitFor((m) => m.type === "user_entries" && m.entries.at(-1)?.text === "to be edited", 30_000);
    const entryId = entries.entries.at(-1).entryId;

    // Back to back, from two clients: the first sets the change in flight before the second is read.
    seen = first.received.length;
    const seenSecond = second.received.length;
    first.send({ type: "edit_prompt", entryId, text: "edited by the first" });
    second.send({ type: "edit_prompt", entryId, text: "edited by the second" });
    const refused = await second.waitFor((m) => second.received.indexOf(m) >= seenSecond && m.type === "error", 30_000);
    assert.equal(refused.message, "Session change already in progress");
    await first.waitFor((m) => first.received.indexOf(m) >= seen && m.type === "agent_end", 30_000);
    const after = await first.waitFor((m) => m.type === "user_entries" && m.entries.at(-1)?.text === "edited by the first", 30_000);
    assert.ok(!after.entries.some((entry) => entry.text === "edited by the second"), "the second edit changed nothing");
  } finally {
    first.close();
    second.close();
    await server.stop();
  }
});
