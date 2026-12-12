/** Driving `tailscale serve` — see tailscale.ts. The fixtures are the real program's answers. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runTailscale, Tailscale, tailscaleCandidates, type TailscaleAnswer } from "../src/tailscale.ts";

const FIXTURES = fileURLToPath(new URL("./fixtures/tailscale/", import.meta.url));
const recorded = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8")) as TailscaleAnswer & { args: string[] };
const READY = JSON.parse(recorded("status-ready").stdout) as Record<string, unknown>;
const HOST = "machine.example-tailnet.ts.net";
const OTHER = { TCP: { "443": { HTTPS: true } }, Web: { [`${HOST}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:8080" } } } } };

let dir: string;
let file: string;
const before = { tailscale: process.env.PI_OUTPOST_TAILSCALE, fake: process.env.FAKE_TAILSCALE };
interface Fake { status: unknown; serve: Record<string, unknown>; fail?: string; calls: string[][] }
const write = (state: Partial<Fake>) => writeFileSync(file, JSON.stringify({ status: READY, serve: {}, calls: [], ...state }));
const read = () => JSON.parse(readFileSync(file, "utf8")) as Fake;
/** The calls that could change anything. */
const changes = () => read().calls.filter((args) => args[0] !== "status" && args[1] !== "status");

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-tailscale-"));
  file = path.join(dir, "state.json");
  process.env.PI_OUTPOST_TAILSCALE = path.join(FIXTURES, "fake-tailscale.mjs");
  process.env.FAKE_TAILSCALE = file;
  write({});
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
after(() => {
  for (const [name, value] of [["PI_OUTPOST_TAILSCALE", before.tailscale], ["FAKE_TAILSCALE", before.fake]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test("the real program's recorded answers are read as they were meant", async () => {
  const answering = (serve: string) => new Tailscale(async (args) => (args[0] === "status" ? recorded("status-ready") : recorded(serve)));
  assert.deepEqual(await answering("serve-status-empty").inspect(3141), { state: "ready", origin: `https://${HOST}`, served: false });
  assert.deepEqual(await answering("serve-status-one").inspect(3141), { state: "ready", origin: `https://${HOST}:10000`, served: true });
  // Both recorded ports lead to 3141; for another server they are taken, and 443 is free.
  assert.deepEqual(await answering("serve-status-two").inspect(3999), { state: "ready", origin: `https://${HOST}`, served: false });
});

test("NotInstalled: no program at any of the usual places", async () => {
  process.env.PI_OUTPOST_TAILSCALE = path.join(dir, "no-such-tailscale");
  assert.equal(await runTailscale(["status"], 1000), undefined);
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "not-installed" });
});

test("the program is looked for on the PATH, then where each system installs it", () => {
  const commands = (platform: NodeJS.Platform, env = {}) => tailscaleCandidates(platform, env).map((place) => place.command);
  assert.ok(commands("darwin").includes("/Applications/Tailscale.app/Contents/MacOS/Tailscale"));
  assert.deepEqual(commands("win32", { ProgramFiles: "D:\\Programs" }), ["tailscale", "D:\\Programs\\Tailscale\\tailscale.exe"]);
  assert.deepEqual(commands("linux"), ["tailscale"]);
});

test("StoppedOrSignedOut: each is told apart", async () => {
  write({ status: null });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "stopped" });
  write({ status: { ...READY, BackendState: "Stopped" } });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "stopped" });
  write({ status: { ...READY, BackendState: "NeedsLogin" } });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "signed-out" });
});

test("CertificatesOff: said, and sharing runs nothing", async () => {
  write({ status: { ...READY, CertDomains: null } });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "no-certificates" });
  assert.ok("message" in (await new Tailscale().share(3141)));
  assert.deepEqual(changes(), []);
});

test("LookingChangesNothing", async () => {
  write({ serve: OTHER });
  await new Tailscale().inspect(3141);
  assert.deepEqual(read().serve, OTHER);
  assert.deepEqual(changes(), []);
});

test("sharing runs the command that was recorded, and unsharing takes back only that", async () => {
  const tailscale = new Tailscale();
  assert.deepEqual(await tailscale.share(3141), { origin: `https://${HOST}`, turnedOn: true });
  const expected = recorded("serve-on-8443").args.map((arg) => arg.replace("8443", "443"));
  assert.deepEqual(changes(), [expected]);
  assert.equal(await tailscale.unshare(`https://${HOST}`, 3141), undefined);
  assert.deepEqual(read().serve, { TCP: {}, Web: {} });
});

test("AddressAlreadyTaken: another port is used, and the other service is left as it was", async () => {
  write({ serve: OTHER });
  const tailscale = new Tailscale();
  assert.deepEqual(await tailscale.share(3141), { origin: `https://${HOST}:8443`, turnedOn: true });
  const web = read().serve.Web as Record<string, unknown>;
  assert.deepEqual(web[`${HOST}:443`], OTHER.Web[`${HOST}:443`]);
  await tailscale.unshare(`https://${HOST}:8443`, 3141);
  assert.deepEqual(read().serve, OTHER);
});

test("a port another terminal serves in the foreground is taken too", async () => {
  write({ serve: { Foreground: { session: OTHER } } });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "ready", origin: `https://${HOST}:8443`, served: false });
});

test("a path added beside ours by hand survives unsharing", async () => {
  const tailscale = new Tailscale();
  await tailscale.share(3141);
  const state = read();
  (state.serve.Web as Record<string, { Handlers: Record<string, unknown> }>)[`${HOST}:443`]!.Handlers["/wiki"] = { Proxy: "http://127.0.0.1:9000" };
  write(state);
  assert.equal(await tailscale.unshare(`https://${HOST}`, 3141), undefined);
  assert.deepEqual((read().serve.Web as typeof OTHER.Web)[`${HOST}:443`], { Handlers: { "/wiki": { Proxy: "http://127.0.0.1:9000" } } });
});

test("AlreadySharedByHand: the address is used as it is", async () => {
  const serve = { TCP: { "8443": { HTTPS: true } }, Web: { [`${HOST}:8443`]: { Handlers: { "/": { Proxy: "http://localhost:3141" } } } } };
  write({ serve });
  assert.deepEqual(await new Tailscale().share(3141), { origin: `https://${HOST}:8443`, turnedOn: false });
  assert.deepEqual(changes(), []);
});

test("FunnelIsRefused: a public address is never used, ours or free", async () => {
  write({ serve: { TCP: { "443": { HTTPS: true } }, Web: { [`${HOST}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3141" } } } }, AllowFunnel: { [`${HOST}:443`]: true } } });
  const refused = await new Tailscale().share(3141);
  assert.ok("message" in refused && /Funnel/.test(refused.message));
  assert.deepEqual(changes(), []);
  write({ serve: { AllowFunnel: { [`${HOST}:443`]: true } } });
  assert.deepEqual(await new Tailscale().inspect(3141), { state: "ready", origin: `https://${HOST}:8443`, served: false });
});

test("unsharing leaves an address that now leads elsewhere", async () => {
  write({ serve: OTHER });
  assert.equal(await new Tailscale().unshare(`https://${HOST}`, 3141), undefined);
  assert.deepEqual(changes(), []);
});

test("CommandFails: Tailscale's own words, and nothing taken for done", async () => {
  write({ fail: "Access denied: serve config denied\n\nUse 'sudo tailscale serve'." });
  assert.deepEqual(await new Tailscale().share(3141), { message: "Access denied: serve config denied\n\nUse 'sudo tailscale serve'." });
  // A command that says yes and did nothing is a failure as well.
  const lying = new Tailscale(async (args) => (args[0] === "status" ? recorded("status-ready") : args[1] === "status" ? recorded("serve-status-empty") : recorded("serve-on-8443")));
  assert.ok("message" in (await lying.share(3141)));
});

test("an answer that is not the expected JSON is reported, not read as empty", async () => {
  const odd = new Tailscale(async (args) => (args[0] === "status" ? recorded("status-ready") : { code: 0, stdout: "No serve config", stderr: "" }));
  assert.equal((await odd.inspect(3141)).state, "unavailable");
});
