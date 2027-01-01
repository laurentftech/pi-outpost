/**
 * The agent's browser on the wire (openspec agent-browser): who has the tools, what a client may send,
 * and what the server's own address answers. The model is scripted, the browser real.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import { installedBrowsers } from "../src/agentBrowserProcess.ts";

const provider = fileURLToPath(new URL("./fixtures/browser-agent-provider.mjs", import.meta.url));
const installed = installedBrowsers().length > 0;
const TOOLS = ["browser_open", "browser_act", "browser_look"];

async function start(browser) {
  const root = await makeWorkspace({ "game.html": "<title>Game</title><button>Play</button>" });
  const log = path.join(root, "model.json");
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: false }, extensionPaths: [provider], allowedModels: [{ provider: "browser-agent", id: "sees" }], ...(browser ? { browser } : {}) },
    { env: { BROWSER_AGENT_LOG: log } },
  );
  const client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", provider: "browser-agent", id: "sees" });
  await client.waitFor("model_changed");
  const ended = () => client.received.filter((message) => message.type === "agent_end").length;
  return {
    server,
    client,
    /** Sends a prompt, and gives what the model was sent by the end of its turn. */
    async ask(text) {
      const before = ended();
      client.send({ type: "prompt", text });
      for (let i = 0; i < 300 && ended() === before; i++) await new Promise((resolve) => setTimeout(resolve, 100));
      assert.ok(ended() > before, `the turn never ended: ${server.log().slice(-600)}`);
      return JSON.parse(await readFile(log, "utf8"));
    },
    async stop() {
      client.close();
      await server.stop();
    },
  };
}

describe("the agent's browser, on the wire", { skip: !installed && !process.env.CI ? "no browser is installed" : false }, () => {
  let app;
  before(async () => (app = await start()));
  after(() => app?.stop());

  it("offers the tools in full when the message names a page, and by name before", async () => {
    const first = await app.ask("Hello");
    assert.deepEqual(TOOLS.filter((name) => first.tools.includes(name)), []);
    assert.match(first.prompt, /browser_open/, "known by name");
    const second = await app.ask("Is game.html right?");
    assert.deepEqual(TOOLS.filter((name) => second.tools.includes(name)), TOOLS);
  });

  it("PiOutpostItselfIsNeverOpened, on the port this server listens on", async () => {
    const { texts } = await app.ask(`DO ${JSON.stringify([["browser_open", { target: `${app.server.base}/`, reason: "x" }]])}`);
    assert.match(texts.at(-1).text, /own address/);
    assert.equal(app.client.received.some((message) => message.type === "sandbox_grant_request"), false);
  });

  it("survives what no panel sends", async () => {
    for (const event of [undefined, null, "x", {}, { kind: "mouse" }, { kind: "mouse", type: "mousePressed", x: "1", y: 1, button: "left" }, { kind: "wheel", x: 1, y: 1, dx: null, dy: 1e99 }, { kind: "key", key: 4 }, { kind: "text", text: {} }]) app.client.send({ type: "browser_input", event });
    app.client.send({ type: "browser_give_back" });
    app.client.send({ type: "browser_stop" });
    const { texts } = await app.ask("Still there?");
    assert.equal(texts.findLast((item) => item.role === "user").text.includes("Still there?"), true);
  });
});

// openlore: scenario=NoBrowserNoTools spec=agent-browser
it("NoBrowserNoTools: turned off, the agent has none of the tools, not even by name", async () => {
  const app = await start({ enabled: false });
  try {
    const { tools, prompt } = await app.ask("Is game.html right?");
    assert.deepEqual(TOOLS.filter((name) => tools.includes(name)), []);
    const { texts: after } = await app.ask(`DO ${JSON.stringify([["browser_open", { target: "game.html", reason: "x" }]])}`);
    assert.match(after.at(-1).text, /not found/i);
    assert.doesNotMatch(prompt, /browser_open/);
  } finally {
    await app.stop();
  }
});
