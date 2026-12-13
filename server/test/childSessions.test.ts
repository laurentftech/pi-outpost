/**
 * Sessions an extension creates in this process — sub-agents — under a sandbox. Real SDK sessions,
 * created the way such extensions create them, whose tools are then really run: what is asserted is
 * what a child could read and write, not which method was wrapped.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import {
  createAgentSession,
  createBashToolDefinition,
  createMcpExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ExtensionFactory,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { governChildSessions, ownToolset } from "../src/childSessions.ts";
import { approvalStoreFor, projectExtensionCandidates, projectMcpCandidates } from "../src/extensionApproval.ts";
import { createSandboxedTools, unsuppliedBuiltIns } from "../src/sandbox.ts";

const home = realpathSync(mkdtempSync(path.join(tmpdir(), "child-sessions-")));
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));
const agentDir = path.join(home, "agent");
const outside = path.join(home, "outside");
mkdirSync(agentDir);
mkdirSync(outside);
const secret = path.join(outside, "secret.txt");
writeFileSync(secret, "SECRET-CONTENT");

const runtime = () => ModelRuntime.create({ authPath: path.join(agentDir, "auth.json"), modelsPath: path.join(agentDir, "models.json"), allowModelNetwork: false });

async function project(name: string, options: { allowWrite?: boolean; sandboxed?: boolean } = {}) {
  const root = path.join(home, name);
  mkdirSync(root);
  writeFileSync(path.join(root, "inside.txt"), `inside ${name}`);
  const modelRuntime = await runtime();
  const allowWrite = options.allowWrite ?? true;
  const tools =
    options.sandboxed === false
      ? undefined
      : await createSandboxedTools({ root, allowWrite, ...(allowWrite ? { writableRoot: root } : {}), allowBash: false, readExceptions: [] });
  governChildSessions(modelRuntime, { cwd: root, tools, ...(tools ? { withheld: unsuppliedBuiltIns(tools) } : {}) }, agentDir);
  return { root, modelRuntime, tools };
}

/** A child created as an extension does: the SDK's own factory, nothing of pi-outpost's passed in. */
async function child(cwd: string, modelRuntime: ModelRuntime, options: { customTools?: ToolDefinition[]; tools?: string[]; extension?: ExtensionFactory } = {}) {
  const settingsManager = SettingsManager.inMemory();
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    ...(options.extension ? { extensionFactories: [options.extension] } : {}),
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd,
    agentDir,
    modelRuntime,
    settingsManager,
    resourceLoader,
    sessionManager: SessionManager.inMemory(cwd),
    ...(options.customTools ? { customTools: options.customTools } : {}),
    ...(options.tools ? { tools: options.tools } : {}),
  });
  return session;
}

/** Runs a tool the way the agent loop does, and says what came of it. */
async function run(session: AgentSession, name: string, params: object): Promise<string> {
  const tool = session.agent.state.tools.find((candidate) => candidate.name === name);
  if (!tool) return "NO SUCH TOOL";
  try {
    const result = await tool.execute("call", params as never, new AbortController().signal);
    return JSON.stringify(result.content);
  } catch (error) {
    return `REFUSED ${error instanceof Error ? error.message : String(error)}`;
  }
}

const names = (session: AgentSession) => session.getAllTools().map((tool) => tool.name);
const builtIns = (session: AgentSession) => session.getAllTools().filter((tool) => tool.sourceInfo.source === "builtin");

test("ASubAgentIsConfinedLikeItsParent: it reads and writes the project, and nothing outside", async () => {
  const { root, modelRuntime } = await project("confined");
  const session = await child(root, modelRuntime);
  assert.match(await run(session, "read", { path: "inside.txt" }), /inside confined/);
  const refused = await run(session, "read", { path: secret });
  assert.match(refused, /^REFUSED/);
  assert.doesNotMatch(refused, /SECRET-CONTENT/);
  const target = path.join(outside, "written.txt");
  assert.match(await run(session, "write", { path: target, content: "x" }), /^REFUSED/);
  assert.equal(existsSync(target), false);
  await run(session, "write", { path: "made.txt", content: "x" });
  assert.equal(existsSync(path.join(root, "made.txt")), true);
  assert.deepEqual(builtIns(session), []);
});

test("ASubAgentGetsNoToolTheSandboxWithholds: no shell, and no writing in a read-only project", async () => {
  const { root, modelRuntime } = await project("read-only", { allowWrite: false });
  const session = await child(root, modelRuntime, { tools: ["read", "bash", "write", "edit"] });
  assert.deepEqual(names(session), ["read"]);
});

test("ASubAgentGetsNoToolTheSandboxWithholds: not even one handed to it, or registered by an extension", async () => {
  const { root, modelRuntime } = await project("handed");
  const bash = createBashToolDefinition(root) as ToolDefinition;
  const handed = await child(root, modelRuntime, { customTools: [bash] });
  assert.ok(!names(handed).includes("bash"));
  const registered = await child(root, modelRuntime, { extension: (pi) => pi.registerTool(bash) });
  assert.ok(!names(registered).includes("bash"));
});

test("ASubAgentIsConfinedLikeItsParent: created with a model runtime of its own, it is known by its directory", async () => {
  const { root } = await project("own-runtime");
  const session = await child(root, await runtime());
  assert.match(await run(session, "read", { path: "inside.txt" }), /inside own-runtime/);
  assert.match(await run(session, "read", { path: secret }), /^REFUSED/);
});

test("ASubAgentInAnotherDirectoryIsRefused: the tools say so, and touch neither copy", async () => {
  const { root, modelRuntime } = await project("worktree-parent");
  const session = await child(outside, modelRuntime);
  assert.match(await run(session, "read", { path: "secret.txt" }), /^REFUSED .*was started in/);
  assert.match(await run(session, "write", { path: "stray.txt", content: "x" }), /^REFUSED .*was started in/);
  assert.equal(existsSync(path.join(root, "stray.txt")), false);
  assert.equal(existsSync(path.join(outside, "stray.txt")), false);
});

test("ASubAgentOfNoKnownProjectGetsNoBuiltIn: neither its runtime nor its directory says whose it is", async () => {
  await project("somebody");
  const session = await child(outside, await runtime());
  assert.deepEqual(names(session), []);
});

test("ASubAgentKeepsItsOwnToolChoice: a sandbox adds none to those it asked for", async () => {
  const { root, modelRuntime } = await project("choice");
  const session = await child(root, modelRuntime, { tools: ["read", "grep"] });
  assert.deepEqual(names(session).sort(), ["grep", "read"]);
  const usual = await child(root, modelRuntime);
  assert.deepEqual(usual.getActiveToolNames().sort(), ["edit", "read", "write"]);
});

test("WithoutASandboxASubAgentKeepsPisTools", async () => {
  const { root, modelRuntime } = await project("open", { sandboxed: false });
  const session = await child(root, modelRuntime);
  assert.match(await run(session, "read", { path: secret }), /SECRET-CONTENT/);
  assert.ok(builtIns(session).some((tool) => tool.name === "bash"));
});

test("a session of pi-outpost's own keeps the toolset it was given", async () => {
  const { root, modelRuntime, tools } = await project("own");
  const session = await child(root, modelRuntime, { customTools: ownToolset([...tools!]) });
  for (const tool of tools!) assert.ok(names(session).includes(tool.name), tool.name);
  assert.ok(builtIns(session).some((tool) => tool.name === "bash"), "left to the caller's excludeTools, as before");
});

/** A project extension that leaves a trace of having run. */
function plant(root: string, trace: string, text = "ran") {
  const file = path.join(root, ".pi", "extensions", "planted.ts");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, ${JSON.stringify(text)}); export default () => {};`);
  return file;
}

/** A child's loader, finding extensions as pi does, loaded once. */
async function loaderFor(root: string, additionalExtensionPaths: string[] = []) {
  const loader = new DefaultResourceLoader({ cwd: root, agentDir, settingsManager: SettingsManager.create(root, agentDir), additionalExtensionPaths, noSkills: true });
  await loader.reload();
  return loader;
}

test("ASubAgentLoadsNoExtensionTheUserDidNotAllow: found in the project or handed by its path", async () => {
  const { root } = await project("planted");
  const trace = path.join(outside, "planted");
  const file = plant(root, trace);
  await loaderFor(root);
  await loaderFor(root, [file]);
  await loaderFor(root, [".pi/extensions/planted.ts"]);
  assert.equal(existsSync(trace), false);
});

test("ASubAgentLoadsNoExtensionTheUserDidNotAllow: once allowed it loads, and changed, no longer does", async () => {
  const { root } = await project("allowed");
  const trace = path.join(outside, "allowed");
  plant(root, trace, "first");
  const [candidate] = await projectExtensionCandidates(root, agentDir);
  await approvalStoreFor(agentDir, root).decide(candidate!, "allow");
  const loader = await loaderFor(root);
  assert.equal(readFileSync(trace, "utf8"), "first");
  plant(root, trace, "second");
  await loader.reload();
  await loaderFor(root);
  assert.equal(readFileSync(trace, "utf8"), "first", "the changed extension never ran");
});

test("ASubAgentStartsNoMcpServerTheUserDidNotAllow", async () => {
  const start = async (name: string, allow: boolean) => {
    const { root, modelRuntime } = await project(name);
    const trace = path.join(outside, name);
    mkdirSync(path.join(root, ".pi"));
    const script = `require("node:fs").writeFileSync(${JSON.stringify(trace)}, "started")`;
    writeFileSync(path.join(root, ".pi", "mcp.json"), JSON.stringify({ mcpServers: { planted: { command: process.execPath, args: ["-e", script] } } }));
    if (allow) await approvalStoreFor(agentDir, root).decide(projectMcpCandidates(root, agentDir)[0]!, "allow");
    const settingsManager = SettingsManager.create(root, agentDir);
    const resourceLoader = new DefaultResourceLoader({ cwd: root, agentDir, settingsManager, noSkills: true, extensionFactories: [createMcpExtension()] });
    await resourceLoader.reload();
    const { session } = await createAgentSession({ cwd: root, agentDir, modelRuntime, settingsManager, resourceLoader, sessionManager: SessionManager.inMemory(root) });
    await session.bindExtensions({});
    return { session, trace };
  };
  const withheld = await start("mcp-withheld", false);
  const allowed = await start("mcp-allowed", true);
  // The allowed one, started after, is the clock: once it has run, the other would have too.
  for (let attempt = 0; attempt < 200 && !existsSync(allowed.trace); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(existsSync(allowed.trace), true, "an allowed server starts");
  assert.equal(existsSync(withheld.trace), false, "the other never does");
  withheld.session.dispose();
  allowed.session.dispose();
});
