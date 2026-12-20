import assert from "node:assert/strict";
import { connect } from "node:net";
import { after, describe, test } from "node:test";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import { ExtensionAppRelay } from "../src/extensionAppRelay.ts";
import extensionAppRelayChild from "../src/extensionAppRelayChild.ts";
import { APP_RELAY_ENV } from "../src/extensionAppRelayLine.ts";
import { EXTENSION_APP_REGISTER_EVENT, type ExtensionAppPush, type ExtensionAppRegistration } from "../src/extensionApps.ts";

const relays: ExtensionAppRelay[] = [];
after(() => relays.forEach((relay) => relay.close()));
async function relay(connectTimeoutMs?: number) {
  const opened = await ExtensionAppRelay.open(connectTimeoutMs);
  relays.push(opened);
  return opened;
}

/** A child's session loading its extensions: ours first, then one that registers `registration`. */
function load(registration: ExtensionAppRegistration) {
  const events = createEventBus();
  extensionAppRelayChild({ events } as never);
  events.emit(EXTENSION_APP_REGISTER_EVENT, registration);
  return registration;
}

describe("extension app relay", () => {
  // openlore: scenario=AnRpcExtensionAnswersUnchanged spec=extension-apps
  // openlore: scenario=TheRelayTokenLeavesTheEnvironment spec=extension-apps
  test("pages, calls, failures and pushes cross, and the token leaves the environment", async () => {
    const server = await relay();
    Object.assign(process.env, server.env);
    const pushes: ExtensionAppPush[] = [];
    const pushed = new Promise<void>((resolve) => { server.onPush = (push) => { pushes.push(push); resolve(); }; });
    const long = "é\n".repeat(400_000);
    const app = load({ id: "a", html: long, onCall: ({ name, args }) => { if (name === "fail") throw new Error("boom"); return { name, args }; } });
    assert.equal(process.env[APP_RELAY_ENV], undefined);
    assert.equal(await server.page("a"), long);
    assert.deepEqual(await server.call("a", { name: "n", args: { x: [1] }, toolCallId: "t" }), { name: "n", args: { x: [1] } });
    await assert.rejects(server.call("a", { name: "fail", args: {}, toolCallId: "t" }), /boom/);
    await assert.rejects(server.page("b"), /No loaded extension provides the app "b"/);
    assert.ok(app.result?.ok);
    app.result.app.push({ n: 1 }, "t");
    await pushed;
    assert.deepEqual(pushes, [{ id: "a", data: { n: 1 }, toolCallId: "t" }]);
  });

  // openlore: scenario=ASessionReplacedInTheChildConnectsAgain spec=extension-apps
  test("extensions loaded again take over, and a call the old ones held is refused", async () => {
    const server = await relay();
    Object.assign(process.env, server.env);
    let asked!: () => void;
    const held = new Promise<void>((resolve) => { asked = resolve; });
    load({ id: "a", html: "old", onCall: () => { asked(); return new Promise(() => {}); } });
    assert.equal(await server.page("a"), "old");
    const call = server.call("a", { name: "n", args: {}, toolCallId: "t" });
    const refused = assert.rejects(call, /reloaded or stopped/);
    await held;
    load({ id: "a", html: "new" });
    await refused;
    assert.equal(await server.page("a"), "new");
  });

  // openlore: scenario=OnlyTheChildMayConnect spec=extension-apps
  test("a connection without the token is closed, and answers for nobody", async () => {
    const server = await relay(300);
    const { address } = JSON.parse(server.env[APP_RELAY_ENV]) as { address: string };
    for (const greeting of ['{"token":"wrong"}\n', "x".repeat(5000), "not json\n"]) {
      const intruder = connect(address);
      intruder.on("error", () => {});
      intruder.write(greeting);
      await new Promise((resolve) => intruder.once("close", resolve));
    }
    await assert.rejects(server.page("a"), /does not run extension apps/);
  });
});
