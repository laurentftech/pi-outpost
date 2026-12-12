import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const FAKE = fileURLToPath(new URL("./fixtures/fake-pi-rpc.mjs", import.meta.url));
const ui = (id, fields) => ({ type: "extension_ui_request", id, ...fields });
const own = (display) => display?.statuses.filter(({ key }) => key === "run" || key === "session") ?? [];

for (const mode of ["embedded", "rpc"]) {
  test(`${mode}: a page that connects later gets what the extensions show, until their session goes`, async (t) => {
    const root = await realpath(await makeWorkspace());
    const agentDir = path.join(root, ".pi-agent");
    await mkdir(agentDir, { recursive: true });
    await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-haiku-4-5" }));
    const extension = path.join(root, "display.mjs");
    await writeFile(extension, `export default pi => {
  pi.on("session_start", (_event, ctx) => { ctx.ui.setStatus("session", "session is up"); });
  pi.registerCommand("show", { handler: async (_args, ctx) => {
    ctx.ui.setStatus("run", "working");
    ctx.ui.setWidget("jobs", ["one", "two"], { placement: "belowEditor" });
    ctx.ui.setTitle("Busy");
  }});
};`);
    const fakeConfig = path.join(root, "rpc.json");
    await writeFile(fakeConfig, JSON.stringify({
      commands_: {
        prompt: { before: [
          ui("1", { method: "setStatus", statusKey: "run", statusText: "working" }),
          ui("2", { method: "setWidget", widgetKey: "jobs", widgetLines: ["one", "two"], widgetPlacement: "belowEditor" }),
          ui("3", { method: "setTitle", title: "Busy" }),
        ] },
        // The new session's own status arrives before the command is answered, as the real child does.
        new_session: {
          before: [ui("4", { method: "setStatus", statusKey: "session", statusText: "session is up" })],
          replacement: { state: { sessionId: "new-session", isStreaming: false } },
        },
      },
    }));
    const server = await startServer(root, {
      agentDir,
      ...(mode === "rpc"
        ? { sandbox: false, agentRuntime: { mode: "rpc", executable: process.execPath, args: [FAKE], startupTimeoutMs: 20_000 } }
        : { noExtensions: false, extensionPaths: [extension] }),
    }, { env: { ANTHROPIC_API_KEY: "e2e-not-a-real-key", FAKE_PI_RPC_CONFIG: fakeConfig } });
    t.after(() => server.stop());

    const first = connect(server.wsUrl());
    await first.waitFor("hello");
    first.send({ type: "prompt", text: "/show" });
    await first.waitFor((m) => m.type === "extension_ui_request" && m.method === "setTitle");
    first.close();
    await first.waitForClose();

    const second = connect(server.wsUrl());
    t.after(() => second.close());
    const back = await second.waitFor("hello");
    assert.deepEqual(own(back.extensionDisplay).find(({ key }) => key === "run"), { key: "run", text: "working" });
    assert.deepEqual(back.extensionDisplay.widgets.filter(({ key }) => key === "jobs"), [{ key: "jobs", lines: ["one", "two"], placement: "belowEditor" }]);
    assert.equal(back.extensionDisplay.title, "Busy");

    second.send({ type: "new_session" });
    const replaced = await second.waitFor("session_replaced", 20_000);
    assert.deepEqual(own(replaced.extensionDisplay), [{ key: "session", text: "session is up" }], "only the new session's own status");
    assert.deepEqual(replaced.extensionDisplay.widgets.filter(({ key }) => key === "jobs"), []);
    assert.equal(replaced.extensionDisplay.title, undefined);
  });
}
