/**
 * A session replacement does not wait for a slow resource inventory
 * (`ASlowInventoryDoesNotHoldTheSession`).
 *
 * The inventory asks git about every repository a skill or extension comes from. On a
 * machine where each git start is slow it took minutes, and "+ new" and every switch
 * waited for it on a blank page: the snapshot was sent only once it had landed. A start
 * already waited one second at most; a replacement now does the same, and the inventory
 * follows on its own.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const INVENTORY_DELAY_MS = 8_000;

// openlore: scenario=ASlowInventoryDoesNotHoldTheSession spec=agent-resource-management
test("ASlowInventoryDoesNotHoldTheSession: a new session is shown before a slow inventory lands, and the inventory follows", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, {}, { env: { PI_OUTPOST_TEST_INVENTORY_DELAY_MS: String(INVENTORY_DELAY_MS) } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const after = (seen, predicate, timeout = 60_000) => client.waitFor((m) => client.received.indexOf(m) >= seen && predicate(m), timeout);

  const hello = await client.waitFor("hello", 60_000);
  // The start's own inventory, past its one-second grace, arrives on its own first.
  await client.waitFor("agent_resource_inventory", 60_000);

  const seen = client.received.length;
  const askedAt = Date.now();
  client.send({ type: "new_session" });
  const replaced = await after(seen, (m) => m.type === "session_replaced");
  const shownAfter = Date.now() - askedAt;
  assert.notEqual(replaced.sessionId, hello.sessionId);
  assert.ok(shownAfter < INVENTORY_DELAY_MS / 2, `the new session was shown ${shownAfter} ms after the ask; the inventory takes ${INVENTORY_DELAY_MS} ms`);

  // The inventory the replacement started is not dropped: it lands later, as its own message.
  const inventory = await after(client.received.indexOf(replaced), (m) => m.type === "agent_resource_inventory");
  assert.ok(Array.isArray(inventory.inventory.repositories));
  assert.ok(Date.now() - askedAt >= INVENTORY_DELAY_MS, "the inventory message is the replacement's, not an earlier one");
  // And the log says how long it took, which is how a slow machine finds where its time goes.
  assert.match(String(server.log()), /\[pi\] resource inventory took \d+\.\ds for \d+ repositories/);
});
