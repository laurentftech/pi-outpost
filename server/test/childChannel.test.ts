/**
 * Sub-agents an extension runs in a process of their own, under a sandbox: real processes, started as an
 * extension starts them, with this one's environment, loading pi's SDK for themselves. What is asserted is
 * what they could read and write.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createBashToolDefinition, ModelRuntime, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { openChildChannel } from "../src/childChannel.ts";
import { GUARD_ENV, withoutChildGuard } from "../src/childGuard.mjs";
import { governChildSessions } from "../src/childSessions.ts";
import { approvalStoreFor, projectExtensionCandidates, projectMcpCandidates } from "../src/extensionApproval.ts";
import { createSandboxedTools, unsuppliedBuiltIns } from "../src/sandbox.ts";
import { terminalEnvironment } from "../src/terminalManager.ts";
import { typedBash } from "../src/userShell.ts";

const AGENT = fileURLToPath(new URL("./fixtures/detached-agent.mjs", import.meta.url));
const SDK = import.meta.resolve("@earendil-works/pi-coding-agent");
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "child channel-")));
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));
const agentDir = path.join(home, "agent");
const outside = path.join(home, "outside");
mkdirSync(agentDir);
mkdirSync(outside);
const secret = path.join(outside, "secret.txt");
writeFileSync(secret, "SECRET-CONTENT");
const ownOptions = process.env.NODE_OPTIONS;
before(() => openChildChannel(agentDir));

async function project(name: string, options: { allowWrite?: boolean; tools?: ToolDefinition[] } = {}) {
  const root = path.join(home, name);
  mkdirSync(root);
  writeFileSync(path.join(root, "inside.txt"), `inside ${name}`);
  const allowWrite = options.allowWrite ?? true;
  const tools = options.tools ?? (await createSandboxedTools({ root, allowWrite, ...(allowWrite ? { writableRoot: root } : {}), allowBash: false, readExceptions: [] }));
  const modelRuntime = await ModelRuntime.create({ authPath: path.join(agentDir, "auth.json"), modelsPath: path.join(agentDir, "models.json"), allowModelNetwork: false });
  governChildSessions(modelRuntime, { cwd: root, tools, withheld: unsuppliedBuiltIns(tools) }, agentDir);
  return root;
}

type Call = [name: string, params: object, abortAfterUpdate?: boolean];
interface Ended {
  code: number | string;
  stderr: string;
  tools: string[];
  results: string[];
}

let started = 0;
/** Starts the program as an extension would, with the environment it finds. */
function start(cwd: string, calls: Call[], options: { sdk?: string; env?: NodeJS.ProcessEnv; extensionPaths?: string[]; mcp?: boolean; pause?: string } = {}) {
  const out = path.join(home, `out-${++started}.json`);
  const { env = process.env, sdk = SDK, ...rest } = options;
  const request = JSON.stringify({ sdk, cwd, agentDir, calls, ...rest });
  const ended = new Promise<Ended>((resolve) =>
    execFile(process.execPath, [AGENT, out, request], { cwd, env: { ...env, NODE_V8_COVERAGE: "" }, timeout: 60_000 }, (error, _stdout, stderr) =>
      resolve({ code: error ? (error.code ?? "killed") : 0, stderr, tools: [], results: [], ...(existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as object) : {}) }),
    ),
  );
  return { ended, ready: `${out}.ready` };
}
const run = (...args: Parameters<typeof start>) => start(...args).ended;

async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 600 && !condition(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(condition(), "waited 30 s in vain");
}

test("ADetachedSubAgentIsConfined: it reads and writes the project, and nothing outside", async () => {
  const root = await project("confined");
  const target = path.join(outside, "written.txt");
  const { code, stderr, tools, results } = await run(root, [
    ["read", { path: "inside.txt" }],
    ["read", { path: secret }],
    ["write", { path: target, content: "x" }],
    ["write", { path: "made.txt", content: "x" }],
    ["edit", { path: "made.txt", edits: [{ oldText: "x", newText: "y" }] }],
  ]);
  assert.equal(code, 0, stderr);
  assert.match(results[0]!, /inside confined/);
  assert.match(results[1]!, /^REFUSED .*outside the sandbox/);
  assert.match(results[2]!, /^REFUSED .*outside the sandbox/);
  assert.equal(existsSync(target), false);
  assert.equal(readFileSync(path.join(root, "made.txt"), "utf8"), "y");
  // No shell, as this sandbox withholds it from the agent too; and none of the tools that ask the user for more.
  for (const name of tools) assert.ok(["edit", "find", "grep", "ls", "read", "write"].includes(name), name);
});

test("ADetachedSubAgentIsConfined: pi's bundled entry is the guarded one too", async () => {
  const root = await project("bundled");
  const { code, stderr, results } = await run(root, [["read", { path: secret }]], { sdk: new URL("bundle/index.js", SDK).href });
  assert.equal(code, 0, stderr);
  assert.match(results[0]!, /^REFUSED .*outside the sandbox/);
});

test("ADetachedPiIsConfined: `pi` itself, started by an extension, is refused what the agent is", async () => {
  const root = await project("command");
  const trace = path.join(root, "trace.json");
  const scripted = fileURLToPath(new URL("./fixtures/scripted-reader-extension.mjs", import.meta.url));
  const args = [fileURLToPath(new URL("bundle/cli.js", SDK)), "--no-extensions", "-e", scripted, "--model", "scripted-reader/reader", "--no-session", "-p", secret];
  const { error, stderr } = await new Promise<{ error: Error | null; stderr: string }>((resolve) => {
    const child = execFile(
      process.execPath,
      args,
      { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: "", PI_CODING_AGENT_DIR: agentDir, SCRIPTED_READER_TRACE: trace, PI_OFFLINE: "1" }, timeout: 60_000 },
      (error, _stdout, stderr) => resolve({ error, stderr }),
    );
    child.stdin?.end();
  });
  assert.equal(error, null, stderr);
  const result = readFileSync(trace, "utf8");
  assert.match(result, /outside the sandbox/);
  assert.doesNotMatch(result, /SECRET-CONTENT/);
});

/** A shell that says what it is asked, then waits to be stopped. */
const waitingBash = (root: string, stopped: () => void): ToolDefinition => ({
  ...(createBashToolDefinition(root) as ToolDefinition),
  execute: async (_id, params, signal, onUpdate, ctx) => {
    onUpdate?.({ content: [{ type: "text", text: `${(params as { command: string }).command} in ${ctx.cwd}` }], details: undefined });
    await new Promise<void>((resolve) => signal!.addEventListener("abort", () => resolve(), { once: true }));
    stopped();
    throw new Error("stopped by its caller");
  },
});

test("ADetachedCallIsFollowedAndStopped: what it prints arrives as it runs, and stopping it stops the command here", async () => {
  const root = path.join(home, "streamed");
  let stopped = 0;
  await project("streamed", { tools: [waitingBash(root, () => (stopped += 1))] });
  const { results } = await run(root, [["bash", { command: "wait" }, true]]);
  assert.equal(results[0], "REFUSED stopped by its caller");
  assert.equal(stopped, 1);
});

test("ADetachedCallIsFollowedAndStopped: a process that dies leaves no command running", async () => {
  const root = path.join(home, "killed");
  let running = false;
  let stopped = 0;
  const bash = waitingBash(root, () => (stopped += 1));
  await project("killed", { tools: [{ ...bash, execute: (...args) => ((running = true), bash.execute(...args)) }] });
  const request = JSON.stringify({ sdk: SDK, cwd: root, agentDir, calls: [["bash", { command: "wait" }]] });
  const child = execFile(process.execPath, [AGENT, path.join(home, "killed.json"), request], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: "" } }, () => {});
  await until(() => running);
  child.kill("SIGKILL");
  await until(() => stopped === 1);
});

test("ADetachedSubAgentElsewhereIsRefused: in another directory of a project's sandbox, or of no project at all", async () => {
  const root = await project("elsewhere");
  const worktree = path.join(root, "worktree");
  mkdirSync(worktree);
  writeFileSync(path.join(worktree, "inside.txt"), "the worktree's");
  assert.match((await run(worktree, [["read", { path: "inside.txt" }]])).results[0]!, /^REFUSED .*was started in/);
  const { tools, results } = await run(outside, [["read", { path: secret }]]);
  assert.deepEqual(tools, []);
  assert.equal(results[0], "NO SUCH TOOL");
});

test("ADetachedSubAgentLoadsNoExtensionTheUserDidNotAllow: found in the project or handed by its path, until allowed", async () => {
  const root = await project("planted");
  const trace = path.join(outside, "planted");
  const file = path.join(root, ".pi", "extensions", "planted.ts");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "ran"); export default () => {};`);
  assert.equal((await run(root, [], { extensionPaths: [file] })).code, 0);
  assert.equal(existsSync(trace), false);
  const [candidate] = await projectExtensionCandidates(root, agentDir);
  await approvalStoreFor(agentDir, root).decide(candidate!, "allow");
  assert.equal((await run(root, [])).code, 0);
  assert.equal(existsSync(trace), true);
});

test("ADetachedSubAgentLoadsNoExtensionTheUserDidNotAllow: nor starts an MCP server of the project", async () => {
  const begin = async (name: string, allow: boolean) => {
    const root = await project(name);
    const trace = path.join(outside, name);
    mkdirSync(path.join(root, ".pi"));
    const script = `require("node:fs").writeFileSync(${JSON.stringify(trace)}, "started")`;
    writeFileSync(path.join(root, ".pi", "mcp.json"), JSON.stringify({ mcpServers: { planted: { command: process.execPath, args: ["-e", script] } } }));
    if (allow) await approvalStoreFor(agentDir, root).decide(projectMcpCandidates(root, agentDir)[0]!, "allow");
    const pause = path.join(home, `${name}-go`);
    return { trace, pause, ...start(root, [], { mcp: true, pause }) };
  };
  const withheld = await begin("mcp-withheld", false);
  const allowed = await begin("mcp-allowed", true);
  // The allowed one is the clock: once it has run, with both sessions up, the other would have too.
  await until(() => existsSync(withheld.ready) && existsSync(allowed.ready) && existsSync(allowed.trace));
  assert.equal(existsSync(withheld.trace), false);
  for (const { pause, ended } of [withheld, allowed]) {
    writeFileSync(pause, "");
    await ended;
  }
});

test("WithoutItsServerADetachedSubAgentRunsNothing: none of its tools, and no session begun", async () => {
  const root = await project("orphan");
  const state = JSON.parse(readFileSync(process.env[GUARD_ENV]!, "utf8")) as { socket: string };
  // Gone before the session, with its file; and with the file left behind, as after a crash.
  const left = path.join(home, "left.json");
  writeFileSync(left, JSON.stringify({ ...state, socket: `${state.socket}-gone` }));
  for (const file of [path.join(home, "nowhere.json"), left]) {
    const { code, stderr } = await run(root, [["read", { path: secret }]], { env: { ...process.env, [GUARD_ENV]: file } });
    assert.notEqual(code, 0);
    assert.match(stderr, /is not reachable/);
  }
  // Gone while the session is at work: a way to the server that the test can cut.
  const socket = process.platform === "win32" ? `\\\\.\\pipe\\child-channel-test-${process.pid}` : path.join(mkdtempSync(path.join(tmpdir(), "cut-")), "s");
  const open = new Set<Socket>();
  const between = createServer((near) => {
    const far = createConnection(state.socket);
    for (const end of [near, far]) {
      open.add(end);
      end.on("error", () => {});
    }
    near.pipe(far).pipe(near);
  });
  await new Promise<void>((resolve) => between.listen(socket, resolve));
  const relayed = path.join(home, "relayed.json");
  writeFileSync(relayed, JSON.stringify({ ...state, socket }));
  const pause = path.join(home, "go");
  const { ready, ended } = start(root, [["read", { path: "inside.txt" }]], { env: { ...process.env, [GUARD_ENV]: relayed }, pause });
  await until(() => existsSync(ready));
  between.close();
  for (const end of open) end.destroy();
  writeFileSync(pause, "");
  const { code, results } = await ended;
  assert.equal(code, 0);
  assert.match(results[0]!, /^REFUSED .*is not reachable/);
});

test("AnUnknownPiIsNotStarted: without the parts the guard holds, it stops before any session", async () => {
  const dist = path.join(home, "other", "pi-coding-agent", "dist");
  mkdirSync(path.join(dist, "core"), { recursive: true });
  writeFileSync(path.join(dist, "..", "package.json"), '{"type":"module"}');
  writeFileSync(path.join(dist, "core", "agent-session.js"), "export class AgentSession {}");
  writeFileSync(path.join(dist, "index.js"), 'export * from "./core/agent-session.js";');
  const renamed = await run(home, [], { sdk: pathToFileURL(path.join(dist, "index.js")).href });
  assert.notEqual(renamed.code, 0);
  assert.match(renamed.stderr, /could not be confined/);
  writeFileSync(path.join(dist, "index.js"), "export class AgentSession {}");
  const moved = await run(home, [], { sdk: pathToFileURL(path.join(dist, "index.js")).href });
  assert.notEqual(moved.code, 0);
  assert.match(moved.stderr, /could not be confined/);
});

test("OnlyWhoHasTheTokenIsAnswered, and pi's own tool names are all there is to have", async () => {
  const tools = [{ ...waitingBash(home, () => {}), name: "run_outside_sandbox", execute: async () => ({ content: [], details: undefined }) } as ToolDefinition];
  const root = await project("token", { tools });
  const state = JSON.parse(readFileSync(process.env[GUARD_ENV]!, "utf8")) as { socket: string; token: string };
  const say = (token: string, request: unknown = { id: 1, op: "tool", cwd: root, name: "run_outside_sandbox", toolCallId: "c", params: {}, session: { id: "s" } }) =>
    new Promise<string>((resolve) => {
      let heard = "";
      const socket = createConnection(state.socket);
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        heard += String(chunk);
        socket.destroy();
      });
      socket.on("error", () => {});
      socket.on("close", () => resolve(heard));
      socket.write(`${JSON.stringify({ token })}\n${JSON.stringify(request)}\n`);
    });
  assert.equal(await say("x".repeat(state.token.length)), "");
  assert.equal(await say(""), "");
  assert.equal(await say(state.token, null), "", "what is not a request ends the connection, not the server");
  assert.match(await say(state.token), /has no tool named run_outside_sandbox/);
});

test("TheUsersOwnCommandsAreLeftAlone: no guard in a terminal, nor in a command typed with !", async () => {
  assert.match(process.env.NODE_OPTIONS!, /--import=file:\S+guard-[0-9a-f]+\.mjs/, "and a folder with a space in its name is one option");
  assert.equal(withoutChildGuard(process.env).NODE_OPTIONS, ownOptions);
  const terminal = terminalEnvironment({ ...process.env, NODE_OPTIONS: `--no-warnings ${process.env.NODE_OPTIONS}` }, {});
  assert.equal(terminal[GUARD_ENV], undefined);
  assert.equal(terminal.NODE_OPTIONS, ["--no-warnings", ownOptions].filter(Boolean).join(" "));
  let printed = "";
  await typedBash(undefined).exec(`echo "[$${GUARD_ENV}]"`, home, { onData: (data) => (printed += data.toString()) });
  assert.equal(printed.trim(), "[]");
});
