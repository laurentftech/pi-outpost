/**
 * childGuard.mjs from the inside: this test process is the one an extension started. It loads the guard
 * first, as `NODE_OPTIONS` has such a process do, then pi's SDK; the server's side runs in another process.
 * What real programs get, whole, is in childChannel.test.ts; here each part is asked directly.
 *
 * Nothing that loads pi or the guard may be imported statically: the guard must come first, and it reads its
 * environment as it loads.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const home = realpathSync(mkdtempSync(path.join(tmpdir(), "child-guard-")));
const agentDir = path.join(home, "agent");
const root = path.join(home, "project");
const secret = path.join(home, "secret.txt");
const planted = path.join(root, ".pi", "extensions", "planted.ts");
const trace = path.join(home, "planted-ran");
mkdirSync(agentDir);
mkdirSync(path.dirname(planted), { recursive: true });
writeFileSync(path.join(root, "inside.txt"), "inside the project");
writeFileSync(secret, "SECRET-CONTENT");
writeFileSync(planted, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "ran"); export default () => {};`);

const host = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./fixtures/child-channel-host.mjs", import.meta.url)), home], {
  env: { ...process.env, NODE_V8_COVERAGE: "" },
  stdio: ["pipe", "pipe", "inherit"],
});
const ended = new Promise((resolve) => host.on("exit", resolve));
const stopHost = () => (host.stdin.end(), ended);
after(async () => {
  await stopHost();
  rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
});
const [line] = (await Promise.race([new Promise<string[]>((resolve) => createInterface(host.stdout).once("line", (text) => resolve([text]))), ended.then(() => [])])) as string[];
assert.ok(line, "the server's side did not start");
process.env.PI_OUTPOST_CHILD_GUARD = JSON.parse(line) as string;
await import("../src/childGuard.mjs");
const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } = await import("@earendil-works/pi-coding-agent");

async function session(cwd: string, additionalExtensionPaths: string[] = []) {
  const settingsManager = SettingsManager.create(cwd, agentDir);
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noSkills: true, additionalExtensionPaths });
  await resourceLoader.reload();
  return (await createAgentSession({ cwd, agentDir, settingsManager, resourceLoader, sessionManager: SessionManager.inMemory(cwd) })).session;
}

type Session = Awaited<ReturnType<typeof session>>;
async function call(of: Session, name: string, params: object, signal?: AbortSignal, onUpdate?: () => void): Promise<string> {
  const tool = of.agent.state.tools.find((candidate) => candidate.name === name);
  assert.ok(tool, `no tool named ${name}`);
  const { content } = await tool.execute("call", params as never, signal, onUpdate);
  return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

test("ADetachedSubAgentIsConfined: its tools are the project's, and run by the server", async () => {
  const child = await session(root);
  assert.match(await call(child, "read", { path: "inside.txt" }), /inside the project/);
  await assert.rejects(call(child, "read", { path: secret }), /outside the sandbox/);
  const outside = path.join(home, "written.txt");
  await assert.rejects(call(child, "write", { path: outside, content: "x" }), /outside the sandbox/);
  assert.equal(existsSync(outside), false);
  await call(child, "write", { path: "made.txt", content: "x" });
  assert.equal(readFileSync(path.join(root, "made.txt"), "utf8"), "x");
});

test("ADetachedCallIsFollowedAndStopped: it is told what the command prints, and stops it", async () => {
  const child = await session(root);
  const abort = new AbortController();
  let updates = 0;
  await assert.rejects(call(child, "bash", { command: "wait" }, abort.signal, () => ((updates += 1), abort.abort())), /stopped by its caller/);
  assert.equal(updates, 1);
  await assert.rejects(call(child, "bash", { command: "wait" }, AbortSignal.abort()), { name: "AbortError" });
});

test("ADetachedSubAgentElsewhereIsRefused: in a directory inside the project, and in none", async () => {
  const worktree = path.join(root, "worktree");
  mkdirSync(worktree);
  await assert.rejects(call(await session(worktree), "read", { path: "inside.txt" }), /was started in/);
  const stranger = path.join(home, "stranger");
  mkdirSync(stranger);
  assert.deepEqual((await session(stranger)).getAllTools(), []);
});

test("ADetachedSubAgentLoadsNoExtensionTheUserDidNotAllow: in the project, or handed by its path", async () => {
  await session(root);
  await session(root, [planted]);
  assert.equal(existsSync(trace), false);
});

test("AnUnknownPiIsNotStarted: a pi without the classes it holds", async () => {
  const dist = path.join(home, "other", "pi-coding-agent", "dist");
  mkdirSync(path.join(dist, "core"), { recursive: true });
  mkdirSync(path.join(dist, "bundle"));
  writeFileSync(path.join(dist, "..", "package.json"), '{"type":"module"}');
  writeFileSync(path.join(dist, "core", "agent-session.js"), "export class AgentSession {}");
  writeFileSync(path.join(dist, "core", "resource-loader.js"), "export class DefaultResourceLoader {}");
  writeFileSync(path.join(dist, "bundle", "other.js"), "export {};");
  for (const file of ["core/agent-session.js", "core/resource-loader.js", "bundle/other.js"]) {
    await assert.rejects(import(pathToFileURL(path.join(dist, file)).href), /could not be confined/, file);
  }
});

// Last: it ends the server's side.
test("WithoutItsServerADetachedSubAgentRunsNothing: neither a session at work, nor a new one", async () => {
  const child = await session(root);
  const running = assert.rejects(call(child, "bash", { command: "wait" }, undefined, () => void stopHost()), /is not reachable/);
  await running;
  await ended;
  await assert.rejects(call(child, "read", { path: "inside.txt" }), /is not reachable/);
  await assert.rejects(session(root), /is not reachable/);
});
