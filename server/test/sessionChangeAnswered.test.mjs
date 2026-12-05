/**
 * A session change the page asked for is always answered (`SessionChangeIsAnswered`).
 *
 * The page shows a wait from the click until the answer: a snapshot when the change
 * happened, an error when it did not. An extension that vetoes the change leaves the
 * session as it was, so no snapshot comes — and the server used to send nothing either,
 * which would leave the wait on screen for good.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/scripted-tools-provider.mjs", import.meta.url));

// openlore: scenario=AVetoedChangeIsAnswered spec=session-change-feedback
test("AVetoedChangeIsAnswered: a switch or a new session an extension refuses is answered with an error, and the session stays", async (t) => {
  const root = await makeWorkspace();
  const marker = path.join(root, "veto-now");
  // Refuses every change once the marker exists, so a saved session can be made first.
  const veto = path.join(root, "veto.mjs");
  await writeFile(
    veto,
    `import { existsSync } from "node:fs";
export default function (pi) {
  pi.on("session_before_switch", async () => (existsSync(${JSON.stringify(marker)}) ? { cancel: true } : undefined));
}
`,
  );
  const server = await startServer(root, {
    noExtensions: true,
    extensionPaths: [PROVIDER],
    extensionScripts: [veto],
    allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }],
  });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const after = (seen, predicate) => client.waitFor((m) => client.received.indexOf(m) >= seen && predicate(m), 30_000);

  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
  await client.waitFor("model_changed");
  let seen = client.received.length;
  client.send({ type: "prompt", text: "first" });
  await after(seen, (m) => m.type === "agent_end");

  seen = client.received.length;
  client.send({ type: "new_session" });
  const current = await after(seen, (m) => m.type === "session_replaced");

  seen = client.received.length;
  client.send({ type: "list_sessions" });
  const listed = await after(seen, (m) => m.type === "sessions");
  const saved = listed.sessions.find((s) => s.id !== current.sessionId);
  assert.ok(saved, "the first conversation is saved");

  await writeFile(marker, "");
  assert.ok(existsSync(marker));

  seen = client.received.length;
  client.send({ type: "switch_session", path: saved.path });
  const refusedSwitch = await after(seen, (m) => m.type === "error");
  assert.equal(refusedSwitch.message, "An extension kept the current session: the switch was cancelled");

  seen = client.received.length;
  client.send({ type: "new_session" });
  const refusedNew = await after(seen, (m) => m.type === "error");
  assert.equal(refusedNew.message, "An extension kept the current session: the new session was cancelled");

  // Neither replaced anything: a page that connects now is on the same conversation.
  assert.equal(client.received.slice(seen).some((m) => m.type === "session_replaced"), false);
  const other = connect(server.wsUrl());
  t.after(() => other.close());
  assert.equal((await other.waitFor("hello", 30_000)).sessionId, current.sessionId);
});
