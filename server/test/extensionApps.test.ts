import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import ragScopeApp from "../../examples/rag-scope-app/index.ts";
import { EXTENSION_APP_REGISTER_EVENT, ExtensionApps, extensionAppField, type ExtensionAppPush, type ExtensionAppRegistration } from "../src/extensionApps.ts";

function registered(registration: ExtensionAppRegistration, timeoutMs?: number) {
  const bus = createEventBus();
  const apps = new ExtensionApps(bus, timeoutMs);
  bus.emit(EXTENSION_APP_REGISTER_EVENT, registration);
  return { apps, result: registration.result };
}

describe("extension apps", () => {
  // openlore: scenario=APageCallsItsExtension spec=extension-apps
  test("a registered app gives its page and answers its page's calls", async () => {
    const { apps, result } = registered({ id: "a", html: async () => "<p>hi</p>", onCall: ({ name, args, toolCallId }) => ({ name, args, toolCallId }) });
    assert.equal(result?.ok, true);
    assert.equal(await apps.page("a"), "<p>hi</p>");
    assert.deepEqual(await apps.call("a", { name: "n", args: { x: 1 }, toolCallId: "t" }), { name: "n", args: { x: 1 }, toolCallId: "t" });
  });

  // openlore: scenario=AnAppNobodyProvidesSaysSo spec=extension-apps
  // openlore: scenario=AFailingCallSaysWhy spec=extension-apps
  test("an app nobody registered, and an extension that throws, are refusals that say why", async () => {
    const { apps } = registered({ id: "a", html: "x", onCall: () => { throw new Error("boom"); } });
    await assert.rejects(apps.page("other"), /No loaded extension provides the app "other"/);
    await assert.rejects(apps.call("a", { name: "n", args: {}, toolCallId: "t" }), /boom/);
  });

  // openlore: scenario=ACallThatNeverEndsIsGivenUp spec=extension-apps
  test("a call that never ends is given up, and the extension is told", async () => {
    let signal: AbortSignal | undefined;
    const { apps } = registered({ id: "a", html: "x", onCall: (call) => { signal = call.signal; return new Promise(() => {}); } }, 30);
    await assert.rejects(apps.call("a", { name: "n", args: {}, toolCallId: "t" }), /did not answer/);
    assert.equal(signal?.aborted, true);
  });

  // openlore: scenario=TheExtensionPushesData spec=extension-apps
  test("a push names the app and, when given, the one page it is for", () => {
    const { apps, result } = registered({ id: "a", html: "x" });
    const pushed: ExtensionAppPush[] = [];
    apps.onPush = (push) => pushed.push(push);
    assert.ok(result?.ok);
    result.app.push({ n: 1 });
    result.app.push({ n: 2 }, "t");
    assert.deepEqual(pushed, [{ id: "a", data: { n: 1 } }, { id: "a", data: { n: 2 }, toolCallId: "t" }]);
  });

  // openlore: scenario=AMalformedRegistrationIsRefused spec=extension-apps
  test("a malformed registration is refused", () => {
    assert.equal(registered({ id: "../a", html: "x" }).result?.ok, false);
    assert.equal(registered({ id: "a", html: 3 as never }).result?.ok, false);
  });

  // openlore: scenario=AResultOnlyNamesAnApp spec=extension-apps
  test("a result only names an app: any page it carries is left out", () => {
    assert.deepEqual(extensionAppField({ outpostApp: { id: "a", data: { n: 1 }, html: "<script>" } }), { app: { id: "a", data: { n: 1 } } });
    assert.deepEqual(extensionAppField({ outpostApp: { id: "a", data: [1] } }), {});
    assert.deepEqual(extensionAppField({ outpostApp: { id: "<a>" } }), {});
    assert.deepEqual(extensionAppField(undefined), {});
  });
});

describe("the rag-scope example", () => {
  // openlore: scenario=AnAppMayKeepItsStateInTheSession spec=extension-apps
  test("a scope applied from the page is the one its session reopens with", async () => {
    const entries: { type: string; customType: string; data: unknown }[] = [];
    const start = async () => {
      const bus = createEventBus();
      const apps = new ExtensionApps(bus);
      const handlers: ((event: unknown, ctx: unknown) => void)[] = [];
      ragScopeApp({
        events: bus,
        on: (_name: string, handler: never) => void handlers.push(handler),
        registerTool: () => {},
        appendEntry: (customType: string, data: unknown) => void entries.push({ type: "custom", customType, data: structuredClone(data) }),
      } as never);
      for (const handler of handlers) handler({}, { sessionManager: { getBranch: () => entries } });
      const call = (name: string, args = {}) => apps.call("rag-scope", { name, args, toolCallId: "t" }) as Promise<{ applied: unknown }>;
      return call;
    };
    await (await start())("apply", { seeds: ["REQ-1", "unknown"], depth: 99 });
    assert.deepEqual((await (await start())("state")).applied, { seeds: ["REQ-1"], depth: 4 });
  });
});
