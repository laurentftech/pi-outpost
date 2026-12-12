/**
 * "Connect a phone" over a real server: pairing, devices, sharing on the tailnet with a stand-in
 * for the `tailscale` program, and `pi-outpost pair`.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { request } from "node:http";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { envWithoutCoverageSink } from "./childEnv.mjs";
import { connect, freePort, makeWorkspace, startServer } from "./harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, "fixtures", "tailscale", "fake-tailscale.mjs");
const READY = JSON.parse(JSON.parse(readFileSync(path.join(HERE, "fixtures", "tailscale", "status-ready.json"), "utf8")).stdout);
const HOST = "machine.example-tailnet.ts.net";
const SHARED = `https://${HOST}`;
const UNAUTHORIZED = 4401;

/** A request with headers `fetch` will not set: the Host and Origin a browser behind Tailscale sends. */
function ask(server, route, { method = "GET", token, body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port: server.port, path: route, method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers } },
      (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => {
          let json;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: response.statusCode, text, json });
        });
      },
    );
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const issue = async (server) => (await ask(server, "/devices/code", { method: "POST", token: server.token })).json.code;
const present = (server, code, headers) => ask(server, "/pair", { method: "POST", body: { code }, ...(headers ? { headers } : {}) });
const pair = async (server) => (await present(server, await issue(server))).json;

async function hello(url, options) {
  const client = connect(url, options);
  await client.open();
  await client.waitFor("hello", 15_000);
  return client;
}

async function fakeTailscale(dir, state = {}) {
  const file = path.join(dir, "fake-tailscale.json");
  await writeFile(file, JSON.stringify({ status: READY, serve: {}, calls: [], ...state }));
  return {
    env: { PI_OUTPOST_TAILSCALE: FAKE, FAKE_TAILSCALE: file },
    read: async () => JSON.parse(await readFile(file, "utf8")),
    set: async (patch) => writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), ...patch })),
  };
}

describe("pairing a device", () => {
  let server;
  let agentDir;
  before(async () => {
    agentDir = await makeWorkspace();
    server = await startServer(await makeWorkspace({ "README.md": "# x\n" }), { agentDir });
  });
  after(async () => {
    await server?.stop();
    await rm(agentDir, { recursive: true, force: true });
  });

  test("CodePairsADevice, DeviceTokenAccepted: its own token opens the interface and its files", async () => {
    const { token, device } = await pair(server);
    assert.notEqual(token, server.token);
    const client = await hello(server.wsUrl(token));
    client.close();
    const file = await ask(server, `/files/raw?path=README.md&token=${encodeURIComponent(token)}`);
    assert.equal(file.status, 200);
    assert.equal(file.text, "# x\n");
    const { json } = await ask(server, "/devices", { token: server.token });
    assert.ok(json.devices.some((listed) => listed.id === device.id));
  });

  test("CodeWorksOnce, RefusalsAreAlike: unknown and used codes get one and the same answer", async () => {
    const code = await issue(server);
    assert.equal((await present(server, code)).status, 200);
    const used = await present(server, code);
    const unknown = await present(server, "AAAAA-AAAAA");
    const shapeless = await ask(server, "/pair", { method: "POST", body: { code: 12 } });
    assert.equal(used.status, 401);
    assert.deepEqual([unknown.status, unknown.text], [used.status, used.text]);
    assert.deepEqual([shapeless.status, shapeless.text], [used.status, used.text]);
  });

  test("ForeignPageCannotPair: refused, and the code is still good", async () => {
    const code = await issue(server);
    assert.equal((await present(server, code, { origin: "https://evil.example" })).status, 403);
    assert.equal((await present(server, code, { host: "evil.example" })).status, 403);
    assert.equal((await present(server, code)).status, 200);
  });

  test("DevicesCannotEnrolDevices, PhoneCannotAddAnother: a device's token manages nothing but itself", async () => {
    const phone = await pair(server);
    const other = await pair(server);
    const asPhone = (route, body) => ask(server, route, { method: "POST", token: phone.token, body });
    assert.equal((await asPhone("/devices/code")).status, 403);
    assert.equal((await asPhone("/devices/sharing", { on: true })).status, 403);
    assert.equal((await ask(server, "/devices/sharing", { token: phone.token })).status, 403);
    assert.equal((await asPhone("/devices/remove", { id: other.device.id })).status, 403);
    const seen = (await ask(server, "/devices", { token: phone.token })).json;
    assert.deepEqual(seen, { access: "device", device: phone.device }, "it is told of itself alone");
    const still = await hello(server.wsUrl(other.token));
    still.close();
    // PhoneDisconnectsItself
    const client = await hello(server.wsUrl(phone.token));
    assert.equal((await asPhone("/devices/remove", { id: phone.device.id })).status, 200);
    assert.equal(await client.waitForClose(), UNAUTHORIZED);
  });

  test("RemovalIsImmediate, OthersStayConnected, RemovedDeviceRefused", async () => {
    const phone = await pair(server);
    const other = await pair(server);
    const phoneClient = await hello(server.wsUrl(phone.token));
    const otherClient = await hello(server.wsUrl(other.token));
    const ownerClient = await hello(server.wsUrl());
    assert.equal((await ask(server, "/devices/remove", { method: "POST", token: server.token, body: { id: phone.device.id } })).status, 200);
    assert.equal(await phoneClient.waitForClose(3_000), UNAUTHORIZED);
    const again = connect(server.wsUrl(phone.token));
    assert.equal(await again.waitForClose(), UNAUTHORIZED);
    assert.deepEqual(again.received, []);
    for (const route of ["/branding", "/devices", "/files/raw?path=README.md"]) {
      assert.equal((await ask(server, route, { token: phone.token })).status, 401, route);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(otherClient.closed(), null);
    assert.equal(ownerClient.closed(), null);
    otherClient.close();
    ownerClient.close();
  });

  test("a removed device that ignores the close is cut off, and what it sends is not obeyed", async () => {
    const phone = await pair(server);
    const observer = await hello(server.wsUrl());
    const client = await hello(server.wsUrl(phone.token));
    // Stop reading: the close frame is never answered.
    client.ws._socket.pause();
    const gone = new Promise((resolve) => client.ws.once("close", resolve));
    await ask(server, "/devices/remove", { method: "POST", token: server.token, body: { id: phone.device.id } });
    client.send({ type: "create_file", path: "after-removal.txt", requestId: "late" });
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    client.ws._socket?.resume();
    await gone;
    await assert.rejects(stat(path.join(server.root, "after-removal.txt")));
    observer.close();
  });

  test("every route but the public ones wants a token, and takes a device's only while it is paired", async () => {
    // The production inventory, not a list kept here: a route added without a check fails this.
    const source = ["index.ts", "phoneAccess.ts"].map((name) => readFileSync(path.join(HERE, "..", "src", name), "utf8")).join("\n");
    const routes = [...source.matchAll(/\bapp\.(get|post|put|patch|delete|all|route)\(\s*["'`]?([^"'`,\s]+)/g)].map(([, method, route]) => ({ method: method.toUpperCase(), route }));
    assert.ok(routes.length >= 12, JSON.stringify(routes));
    const PUBLIC = ["/health", "/pair", "/*", "/ws"]; // /ws answers on the socket: covered above.
    const phone = await pair(server);
    const removed = await pair(server);
    await ask(server, "/devices/remove", { method: "POST", token: server.token, body: { id: removed.device.id } });
    for (const { method, route } of routes) {
      if (PUBLIC.includes(route)) continue;
      for (const token of [undefined, "wrong", removed.token]) {
        assert.equal((await ask(server, route, { method, token })).status, 401, `${method} ${route} with ${token === removed.token ? "a removed device's" : String(token)} token`);
      }
      for (const token of [server.token, phone.token]) {
        assert.notEqual((await ask(server, route, { method, token })).status, 401, `${method} ${route}`);
      }
    }
  });

  test("DeviceSurvivesARestart, and a removed one stays refused", async () => {
    const kept = await pair(server);
    const removed = await pair(server);
    await ask(server, "/devices/remove", { method: "POST", token: server.token, body: { id: removed.device.id } });
    const unused = await issue(server);
    await server.stop();
    server = await startServer(await makeWorkspace({ "README.md": "# x\n" }), { agentDir });
    const client = await hello(server.wsUrl(kept.token));
    client.close();
    assert.equal(await connect(server.wsUrl(removed.token)).waitForClose(), UNAUTHORIZED);
    assert.equal((await present(server, unused)).status, 401, "a restart cancels every code");
  });

  test("LogsHoldNoSecret: pairing, refusal and connection print neither code nor token", async () => {
    const code = await issue(server);
    const { token } = (await present(server, code)).json;
    await present(server, "BBBBB-BBBBB");
    (await hello(server.wsUrl(token))).close();
    const log = server.log();
    assert.match(log, /paired a device/);
    for (const secret of [code, code.replace("-", ""), token, "BBBBB"]) assert.ok(!log.includes(secret));
  });

  test("GuessingIsStopped: beyond 20 in a minute, whatever address is claimed, and the paired go on", async () => {
    const phone = await hello(server.wsUrl((await pair(server)).token));
    const answers = [];
    for (let i = 0; i < 25; i++) answers.push((await present(server, "CCCCC-CCCCC", { "x-forwarded-for": `100.64.0.${i}` })).status);
    assert.equal(answers.at(-1), 429);
    assert.equal((await present(server, await issue(server))).status, 429, "a good code waits as well");
    assert.equal(phone.closed(), null);
    assert.equal((await ask(server, "/devices", { token: server.token })).status, 200);
    phone.close();
  });
});

test("UnreadableListIsSaid: the server starts, names the file, and keeps the shared token working", async () => {
  const agentDir = await makeWorkspace({ "outpost-devices.json": "{ broken" });
  const server = await startServer(await makeWorkspace({ "README.md": "# x\n" }), { agentDir });
  try {
    const file = path.join(agentDir, "outpost-devices.json");
    assert.ok(server.log().includes("outpost-devices.json"), server.log());
    (await hello(server.wsUrl())).close();
    assert.equal((await ask(server, "/devices/code", { method: "POST", token: server.token })).status, 503);
    assert.ok((await ask(server, "/devices", { token: server.token })).json.error);
    assert.equal(await readFile(file, "utf8"), "{ broken");
  } finally {
    await server.stop();
    await rm(agentDir, { recursive: true, force: true });
  }
});

test("EmbeddedWidgetDoesNotOfferIt: a page embedding the widget manages nothing, even with the shared token", async () => {
  const origin = "https://app.example.com";
  const server = await startServer(await makeWorkspace({ "README.md": "# x\n" }), { server: { token: "configured", allowedOrigins: [origin] } });
  try {
    const fromPage = { token: server.token, headers: { origin } };
    assert.equal((await ask(server, "/branding", fromPage)).status, 200);
    assert.equal((await ask(server, "/devices/code", { method: "POST", ...fromPage })).status, 403);
    assert.equal((await ask(server, "/devices/sharing", fromPage)).status, 403);
    assert.equal((await ask(server, "/devices/code", { method: "POST", token: server.token, headers: { origin: server.base } })).status, 200);
  } finally {
    await server.stop();
  }
});

describe("sharing on the tailnet", () => {
  let server;
  let agentDir;
  let tailscale;
  let port;
  const start = async (onPort) =>
    startServer(await makeWorkspace({ "README.md": "# x\n" }), { agentDir, ...(onPort ? { server: { port: onPort, host: "127.0.0.1" } } : {}) }, { env: tailscale.env });
  const sharing = (on) => ask(server, "/devices/sharing", on === undefined ? { token: server.token } : { method: "POST", token: server.token, body: { on } });
  /** As a browser on the phone does, through Tailscale. */
  const fromPhone = (token = server.token) => connect(server.wsUrl(token), { headers: { host: HOST }, origin: SHARED });
  const branding = async () => ask(server, "/devices", { token: server.token, headers: { host: HOST, origin: SHARED } });

  before(async () => {
    agentDir = await makeWorkspace();
    tailscale = await fakeTailscale(agentDir);
    server = await start();
    port = server.port;
  });
  after(async () => {
    await server?.stop();
    await rm(agentDir, { recursive: true, force: true });
  });

  test("DeclinedLeavesNothing: until it is asked for, nothing is served and the origin is refused", async () => {
    const state = (await sharing()).json;
    assert.deepEqual(state, { state: "ready", origin: SHARED, served: false });
    assert.deepEqual((await tailscale.read()).serve, {});
    assert.equal(await fromPhone().waitForClose(), 1008);
    assert.equal((await branding()).status, 403);
  });

  test("CommandFails: Tailscale's message is passed on and sharing stays off", async () => {
    await tailscale.set({ fail: "Access denied: serve config denied" });
    const answer = await sharing(true);
    assert.equal(answer.status, 502);
    assert.match(answer.json.message, /Access denied: serve config denied/);
    assert.equal((await sharing()).json.sharedAt, undefined);
    assert.equal(await fromPhone().waitForClose(), 1008);
    await tailscale.set({ fail: undefined });
  });

  test("SharingWorksAtOnce, SharedTailnetOriginAccepted, SharedTailnetOriginReadsTheResponse", async () => {
    const configured = await readFile(server.configFile, "utf8");
    const answer = await sharing(true);
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.sharedAt, SHARED);
    const client = fromPhone();
    await client.open();
    await client.waitFor("hello", 15_000);
    client.close();
    assert.equal((await branding()).status, 200);
    const cors = await fetch(`${server.base}/branding`, { headers: { ...server.authHeaders, origin: SHARED } });
    assert.equal(cors.headers.get("access-control-allow-origin"), SHARED);
    const other = connect(server.wsUrl(), { headers: { host: "other.example-tailnet.ts.net" }, origin: "https://other.example-tailnet.ts.net" });
    assert.equal(await other.waitForClose(), 1008);
    const code = (await ask(server, "/devices/code", { method: "POST", token: server.token })).json;
    assert.equal(code.address, SHARED);
    assert.equal((await present(server, code.code, { host: HOST, origin: SHARED })).status, 200, "a phone pairs through it");
    assert.equal(await readFile(server.configFile, "utf8"), configured, "the configuration file is not edited");
  });

  test("PairFromATerminal: pi-outpost pair prints a code a device can use, and never the token", async () => {
    const { code, out, err } = await runPairCommand(server, tailscale.env);
    assert.equal(code, 0, err);
    assert.ok(out.includes(SHARED));
    assert.match(out, /[█▀▄]{4}/);
    const typed = out.match(/type ([0-9A-Z]{5}-[0-9A-Z]{5})/)?.[1];
    assert.ok(typed, out);
    assert.ok(!out.includes(server.token) && !err.includes(server.token));
    assert.equal((await present(server, typed)).status, 200);
    assert.deepEqual((await sharing()).json.sharedAt, SHARED, "Tailscale's configuration is as it was");
  });

  test("SharingSurvivesARestart on the same port", async () => {
    await server.stop();
    server = await start(port);
    assert.equal(server.port, port);
    const client = fromPhone();
    await client.open();
    await client.waitFor("hello", 15_000);
    client.close();
    assert.equal((await sharing()).json.sharedAt, SHARED);
  });

  test("PortChangedSince: said, and repaired at the same address", async () => {
    await server.stop();
    server = await start(await freePort());
    const state = (await sharing()).json;
    assert.equal(state.sharedAt, undefined);
    assert.equal(state.stale, SHARED);
    const repaired = (await sharing(true)).json;
    assert.equal(repaired.sharedAt, SHARED);
    const { serve } = await tailscale.read();
    assert.deepEqual(serve.Web, { [`${HOST}:443`]: { Handlers: { "/": { Proxy: `http://127.0.0.1:${server.port}` } } } });
  });

  test("SharingTurnedOff: the address goes, its connections close, the rest stays", async () => {
    const other = { Handlers: { "/": { Proxy: "http://127.0.0.1:8080" } } };
    const state = await tailscale.read();
    await tailscale.set({ serve: { TCP: { ...state.serve.TCP, 8443: { HTTPS: true } }, Web: { ...state.serve.Web, [`${HOST}:8443`]: other } } });
    const phone = fromPhone();
    await phone.open();
    await phone.waitFor("hello", 15_000);
    const local = await hello(server.wsUrl());
    assert.equal((await sharing(false)).status, 200);
    await phone.waitForClose(3_000);
    assert.equal(local.closed(), null);
    local.close();
    assert.deepEqual((await tailscale.read()).serve.Web, { [`${HOST}:8443`]: other });
    assert.equal(await fromPhone().waitForClose(), 1008);
    const cors = await fetch(`${server.base}/branding`, { headers: { ...server.authHeaders, origin: SHARED } });
    assert.equal(cors.headers.get("access-control-allow-origin"), null);
  });

  test("an address the user served by hand is used, and is not turned off with ours", async () => {
    const serve = { TCP: { 443: { HTTPS: true } }, Web: { [`${HOST}:443`]: { Handlers: { "/": { Proxy: `http://127.0.0.1:${server.port}` } } } } };
    await tailscale.set({ serve });
    assert.equal((await sharing()).json.sharedAt, undefined, "served, but not yet agreed to here");
    assert.equal((await sharing(true)).json.sharedAt, SHARED);
    assert.equal((await sharing(false)).status, 200);
    assert.deepEqual((await tailscale.read()).serve, serve);
    assert.equal(await fromPhone().waitForClose(), 1008);
  });

  test("NothingSharedYet: pair says how to share, and exits non-zero", async () => {
    const { code, out, err } = await runPairCommand(server, tailscale.env);
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /Connect a phone/);
  });

  test("ServerNotRunning: pair says where it looked, and exits non-zero", async () => {
    const nobody = await freePort();
    const { code, err } = await runPairCommand(server, tailscale.env, ["--port", String(nobody)]);
    assert.equal(code, 1);
    assert.ok(err.includes(`127.0.0.1:${nobody}`), err);
  });
});

describe("turned off by the operator (server.connectPhone: false)", () => {
  let server;
  let agentDir;
  let tailscale;
  let phoneToken;
  before(async () => {
    // Paired and shared while it was on: both are what turning it off has to undo.
    agentDir = await makeWorkspace();
    tailscale = await fakeTailscale(agentDir);
    const port = await freePort();
    const on = await startServer(await makeWorkspace(), { agentDir, server: { port } }, { env: tailscale.env });
    try {
      phoneToken = (await pair(on)).token;
      const shared = await ask(on, "/devices/sharing", { method: "POST", token: on.token, body: { on: true } });
      assert.equal(shared.json.sharedAt, SHARED);
      (await hello(on.wsUrl(phoneToken), { headers: { host: HOST }, origin: SHARED })).close();
    } finally {
      await on.stop();
    }
    server = await startServer(await makeWorkspace(), { agentDir, server: { port, connectPhone: false } }, { env: tailscale.env });
  });
  after(async () => {
    await server?.stop();
    await rm(agentDir, { recursive: true, force: true });
  });

  test("TurnedOffByTheOperator: every route refuses, the shared token included, and says why", async () => {
    const routes = [
      ["POST", "/pair", { code: "AAAAA-AAAAA" }],
      ["GET", "/devices"],
      ["POST", "/devices/code", {}],
      ["POST", "/devices/remove", { id: "x" }],
      ["GET", "/devices/sharing"],
      ["POST", "/devices/sharing", { on: true }],
    ];
    // The routes as the source declares them: one added later is held to the same refusal.
    const source = await readFile(path.join(HERE, "..", "src", "phoneAccess.ts"), "utf8");
    const declared = [...source.matchAll(/app\.(get|post)\("([^"]+)"/g)].map(([, method, route]) => `${method.toUpperCase()} ${route}`);
    assert.deepEqual(routes.map(([method, route]) => `${method} ${route}`).sort(), declared.sort());
    for (const [method, route, body] of routes) {
      const answer = await ask(server, route, { method, token: server.token, ...(body ? { body } : {}) });
      assert.equal(answer.status, 403, `${method} ${route}`);
      assert.match(answer.json.message, /turned off/, `${method} ${route}`);
    }
  });

  test("TurnedOffByTheOperator: a device paired before is refused, the owner is not", async () => {
    assert.equal(await connect(server.wsUrl(phoneToken)).waitForClose(), UNAUTHORIZED);
    assert.equal((await ask(server, "/branding", { token: phoneToken })).status, 401);
    const owner = connect(server.wsUrl());
    await owner.open();
    const greeting = await owner.waitFor("hello", 15_000);
    assert.equal(greeting.connectPhone, false);
    owner.close();
  });

  test("TurnedOffByTheOperator: the address shared before is refused, even with the shared token", async () => {
    assert.equal(await connect(server.wsUrl(), { headers: { host: HOST }, origin: SHARED }).waitForClose(), 1008);
    assert.match(server.log(), /turned off, but Tailscale may still forward .*tailscale serve --https=443 off/);
  });

  test("TurnedOffByTheOperator: pi-outpost pair gives no code and says why", async () => {
    const { code, out, err } = await runPairCommand(server, tailscale.env);
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /turned off/);
  });
});

/** The command as a user runs it: its own process, the running server's configuration. */
function runPairCommand(server, env, extra = []) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--import", "./src/providerStackHook.mjs", "src/index.ts", "pair", "--config", server.configFile, "--port", String(server.port), ...extra],
      { cwd: path.join(HERE, ".."), env: envWithoutCoverageSink({ ...env, PI_OUTPOST_TOKEN: undefined }) },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}
