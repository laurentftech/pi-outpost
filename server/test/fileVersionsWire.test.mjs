/**
 * File versions over a real server, a real agent and a real WebSocket, in both runtimes
 * (openspec: file-versions). The model is scripted; the tools, the hook and the store are not.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/scripted-tools-provider.mjs", import.meta.url));
const REAL_PI = fileURLToPath(new URL("../../node_modules/@earendil-works/pi-coding-agent/dist/cli.js", import.meta.url));
const MODEL = { provider: "scripted-tools-test", id: "scripted-tools-test" };
const RPC = {
  sandbox: false,
  agentRuntime: {
    mode: "rpc",
    executable: process.execPath,
    args: [REAL_PI, "--provider", MODEL.provider, "--model", MODEL.id, "--api-key", "test", "--extension", PROVIDER, "--no-approve"],
    startupTimeoutMs: 15_000,
  },
};
const EMBEDDED = { sandbox: false, extensionPaths: [PROVIDER], allowedModels: [MODEL] };

let count = 0;
/** A server and a client on it; the agent's directory outside the project, as in real use. */
async function open(t, files, config, agentDir) {
  const directories = [];
  const temporary = async (made) => {
    const directory = await realpath(await made);
    directories.push(directory);
    return directory;
  };
  const root = typeof files === "string" ? files : await temporary(makeWorkspace(files));
  const own = agentDir ?? (await temporary(mkdtemp(path.join(tmpdir(), "versions-agent-"))));
  // The harness erases its directory when it stops: the project and the store must outlive a restart.
  const server = await startServer(await temporary(makeWorkspace()), { cwd: root, agentDir: own, ...config });
  const client = connect(server.wsUrl());
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    client.close();
    await server.stop();
  };
  // In this order: a running server holds its directories on Windows.
  t.after(async () => {
    await stop();
    for (const directory of directories) await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {});
  });
  await client.waitFor("hello", 30_000);
  if (config.agentRuntime === undefined) {
    client.send({ type: "set_model", ...MODEL });
    await client.waitFor("model_changed");
  }
  const ask = (message) => {
    const requestId = `versions:${++count}`;
    client.send({ ...message, requestId });
    return client.waitFor((answer) => answer.requestId === requestId, 15_000);
  };
  const prompt = async (...steps) => {
    const from = client.received.length;
    client.send({ type: "prompt", text: `STEPS:${JSON.stringify(steps)}` });
    await client.waitFor((message) => message.type === "agent_end" && client.received.indexOf(message) >= from, 60_000);
  };
  const list = (file) => ask({ type: "list_file_versions", path: file });
  const download = (file, id, query = "") =>
    fetch(`${server.base}/files/version?path=${encodeURIComponent(file)}&id=${id}&token=${encodeURIComponent(server.token)}${query}`);
  const bytes = async (file, id) => Buffer.from(await (await download(file, id)).arrayBuffer());
  return { root, agentDir: own, server, client, stop, ask, prompt, list, download, bytes, store: path.join(own, "outpost-versions") };
}

/** The start of a zip, as a Word document's, and bytes no text decoding keeps. */
const BINARY = Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 255, 254, 0, 13, 10]);
const stored = async (store) => (await readdir(store, { recursive: true }).catch(() => [])).filter((name) => name.endsWith(".bin"));

for (const [runtime, config] of [["embedded", EMBEDDED], ["rpc", RPC]]) {
  test(`${runtime}: AnAgentRewriteKeepsTheEarlierContent, OneVersionPerTurn, AScriptOverwritesAnOpenedDocument, then VersionsSurviveARestart`, async (t) => {
    const before = "\uFEFFpremier état\r\nsans saut final";
    const first = await open(t, { "report.md": before, "opened.txt": "seen by the user\n", "gone.txt": "deleted later\n" }, config);
    await first.prompt(
      { tool: "write", args: { path: "report.md", content: "second" } },
      { tool: "edit", args: { path: "report.md", edits: [{ oldText: "second", newText: "third" }] } },
    );
    assert.equal(await readFile(path.join(first.root, "report.md"), "utf8"), "third");
    const { versions, writable, enabled } = await first.list("report.md");
    assert.deepEqual([versions.length, versions[0].cause, versions[0].tool, writable, enabled], [1, "agent", "write", true, true]);
    assert.deepEqual(await first.bytes("report.md", versions[0].id), Buffer.from(before));

    for (const file of ["opened.txt", "gone.txt"]) assert.equal((await first.ask({ type: "read_file", path: file })).type, "file_content");
    await first.prompt({ tool: "bash", args: { command: "printf after > opened.txt && rm gone.txt" } });
    assert.equal(await readFile(path.join(first.root, "opened.txt"), "utf8"), "after", "the command ran");
    assert.equal(existsSync(path.join(first.root, "gone.txt")), false);
    for (const [file, content] of [["opened.txt", "seen by the user\n"], ["gone.txt", "deleted later\n"]]) {
      const list = await first.list(file);
      assert.deepEqual([list.versions.length, list.versions[0].cause, list.versions[0].tool], [1, "command", "bash"], file);
      assert.equal((await first.bytes(file, list.versions[0].id)).toString(), content);
    }

    await first.stop();
    const again = await open(t, first.root, config, first.agentDir);
    const survived = await again.list("report.md");
    assert.deepEqual(survived.versions, versions);
    const restored = await again.ask({ type: "restore_file_version", path: "report.md", id: versions[0].id, expectedMtimeMs: survived.mtimeMs });
    assert.equal(restored.type, "file_versions");
    assert.deepEqual(await readFile(path.join(again.root, "report.md")), Buffer.from(before));
  });
}

test("from the viewer", async (t) => {
  const shared = await open(t, { "saved.txt": "one", "a.txt": "one\n", "a.docx": BINARY, "erased.txt": "one" }, EMBEDDED);
  await t.test("AViewerSaveKeepsTheEarlierContent: saved twice at once, one version, the first content", async () => {
    const { ask, list, bytes, root } = shared;
    let { mtimeMs } = await ask({ type: "read_file", path: "saved.txt" });
    for (const content of ["two", "three"]) ({ mtimeMs } = await ask({ type: "write_file", path: "saved.txt", content, expectedMtimeMs: mtimeMs }));
    const { versions } = await list("saved.txt");
    assert.deepEqual([versions.length, versions[0].cause], [1, "user"]);
    assert.equal((await bytes("saved.txt", versions[0].id)).toString(), "one");
    assert.equal(await readFile(path.join(root, "saved.txt"), "utf8"), "three");
  });

  await t.test("CompareAndRestore, ABinaryVersionIsRestored and AConcurrentChangeIsNotOverwritten", async () => {
    const { ask, prompt, list, bytes, root } = shared;
    await prompt({ tool: "write", args: { path: "a.txt", content: "two\n" } }, { tool: "write", args: { path: "a.docx", content: "not a document" } });

    const text = await list("a.txt");
    const [version] = text.versions;
    assert.deepEqual(await ask({ type: "compare_file_version", path: "a.txt", id: version.id }).then(({ version, current }) => [version, current]), ["one\n", "two\n"]);
    const restored = await ask({ type: "restore_file_version", path: "a.txt", id: version.id, expectedMtimeMs: text.mtimeMs });
    assert.equal(await readFile(path.join(root, "a.txt"), "utf8"), "one\n");
    assert.equal(restored.versions[0].cause, "restore");
    assert.equal((await bytes("a.txt", restored.versions[0].id)).toString(), "two\n");

    const document = await list("a.docx");
    const refused = await ask({ type: "compare_file_version", path: "a.docx", id: document.versions[0].id });
    assert.deepEqual([refused.type, refused.reason], ["file_browser_error", "binary"]);
    assert.match(refused.message, /download/);
    assert.deepEqual(await bytes("a.docx", document.versions[0].id), BINARY);

    await new Promise((resolve) => setTimeout(resolve, 20));
    await writeFile(path.join(root, "a.docx"), "edited meanwhile");
    const attempt = { type: "restore_file_version", path: "a.docx", id: document.versions[0].id, expectedMtimeMs: document.mtimeMs };
    const conflict = await ask(attempt);
    assert.deepEqual([conflict.type, conflict.reason], ["file_browser_error", "conflict"]);
    assert.equal(await readFile(path.join(root, "a.docx"), "utf8"), "edited meanwhile");
    const forced = await ask({ ...attempt, force: true });
    assert.deepEqual(await readFile(path.join(root, "a.docx")), BINARY);
    assert.equal((await bytes("a.docx", forced.versions[0].id)).toString(), "edited meanwhile");
    assert.deepEqual((await readdir(root)).filter((name) => name.endsWith(".tmp")), []);
  });

  await t.test("erased from the disk, the file itself kept", async () => {
    const { prompt, ask, list, root, store } = shared;
    await prompt({ tool: "write", args: { path: "erased.txt", content: "two" } });
    const before = await stored(store);
    assert.equal((await list("erased.txt")).versions.length, 1);
    assert.deepEqual((await ask({ type: "erase_file_versions", path: "erased.txt" })).versions, []);
    assert.equal((await stored(store)).length, before.length - 1);
    assert.equal(await readFile(path.join(root, "erased.txt"), "utf8"), "two");
  });
});

describe("other configurations", () => {
  test("TheOldestIsStillRestored at the limit of versions, and back again", async (t) => {
    const { ask, prompt, list, root } = await open(t, { "a.txt": "one" }, { ...EMBEDDED, versions: { maxPerFile: 1 } });
    await prompt({ tool: "write", args: { path: "a.txt", content: "two" } });
    for (const expected of ["one", "two", "one"]) {
      const { versions, mtimeMs } = await list("a.txt");
      assert.equal(versions.length, 1);
      const answer = await ask({ type: "restore_file_version", path: "a.txt", id: versions[0].id, expectedMtimeMs: mtimeMs });
      assert.equal(answer.type, "file_versions", answer.message);
      assert.equal(await readFile(path.join(root, "a.txt"), "utf8"), expected);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  });

  test("EraseAndTurnOff: turned off, none is stored and the list says so", async (t) => {
    const off = await open(t, { "a.txt": "one" }, { ...EMBEDDED, versions: { enabled: false } });
    await off.prompt({ tool: "write", args: { path: "a.txt", content: "two" } });
    const answer = await off.list("a.txt");
    assert.deepEqual([answer.versions, answer.enabled], [[], false]);
    assert.deepEqual(await stored(off.store), []);
  });
});

describe("access", () => {
  test("RestoringNeedsWriteAccess: refused outside the writable zone, and the list says it is", async (t) => {
    const free = await open(t, { "a.txt": "one", "open/b.txt": "b" }, EMBEDDED);
    const { root, agentDir } = free;
    await free.prompt({ tool: "write", args: { path: "a.txt", content: "two" } });
    await free.stop();
    const sandbox = { root, allowWrite: true, writableRoot: path.join(root, "open"), allowBash: false };
    const confined = await open(t, root, { ...EMBEDDED, sandbox }, agentDir);
    const { versions, writable, mtimeMs } = await confined.list("a.txt");
    assert.deepEqual([versions.length, writable, (await confined.list("open/b.txt")).writable], [1, false, true]);
    const answer = await confined.ask({ type: "restore_file_version", path: "a.txt", id: versions[0].id, expectedMtimeMs: mtimeMs, force: true });
    assert.deepEqual([answer.type, answer.reason], ["file_browser_error", "denied"]);
    assert.equal(await readFile(path.join(root, "a.txt"), "utf8"), "two");
  });

  test("TheAgentCannotReadVersions: its tools refuse the store, and no other project's path reaches it", async (t) => {
    const { prompt, list, ask, store, download, server, client } = await open(t, { "a.txt": "hidden marker", "b.txt": "b" }, { ...EMBEDDED, sandbox: { allowWrite: true, allowBash: false } });
    await prompt({ tool: "write", args: { path: "a.txt", content: "two" } });
    const [bin] = await stored(store);
    assert.equal(await readFile(path.join(store, bin), "utf8"), "hidden marker");
    await prompt({ tool: "read", args: { path: path.join(store, bin) } }, { tool: "ls", args: { path: store } }, { tool: "grep", args: { pattern: "hidden", path: store } });
    const results = client.received.filter((message) => message.type === "tool_end").slice(-3).map((message) => message.text);
    assert.equal(results.length, 3);
    for (const result of results) assert.doesNotMatch(result, /hidden marker/);
    for (const result of results) assert.match(result, /outside|denied|not allowed/i);

    const { versions } = await list("a.txt");
    assert.equal((await ask({ type: "list_file_versions", path: "../a.txt" })).reason, "outside-root");
    assert.equal((await download("../a.txt", versions[0].id)).status, 403);
    assert.equal((await download("b.txt", versions[0].id)).status, 404, "an id is only good for its own file");
    assert.equal((await fetch(`${server.base}/files/version?path=a.txt&id=${versions[0].id}&token=wrong`)).status, 401);
    const good = await download("a.txt", versions[0].id);
    assert.match(good.headers.get("content-disposition"), /attachment.*a \(/);
  });

  test("a sandbox root that is not the project: opened there, kept before the command's own writes", async (t) => {
    const root = await realpath(await makeWorkspace({ "sub/a.txt": "one" }));
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));
    const zone = path.join(root, "sub");
    const { prompt, list } = await open(t, root, { ...EMBEDDED, sandbox: { root: zone, allowWrite: true, writableRoot: zone, allowBash: false } });
    await prompt({ tool: "write", args: { path: path.join(zone, "a.txt"), content: "two" } });
    assert.equal(await readFile(path.join(zone, "a.txt"), "utf8"), "two");
    assert.equal((await list("a.txt")).versions.length, 1);
  });
});

test("AFailedCopyDoesNotStopTheAgent: the store cannot be written, the edits are made and the log says why", async (t) => {
  const agentDir = await realpath(await mkdtemp(path.join(tmpdir(), "versions-agent-")));
  await writeFile(path.join(agentDir, "outpost-versions"), "a file where the folder should be");
  const { prompt, ask, list, server, root } = await open(t, { "a.txt": "one" }, EMBEDDED, agentDir);
  await prompt({ tool: "write", args: { path: "a.txt", content: "two" } });
  assert.equal(await readFile(path.join(root, "a.txt"), "utf8"), "two");
  const { mtimeMs } = await ask({ type: "read_file", path: "a.txt" });
  assert.equal((await ask({ type: "write_file", path: "a.txt", content: "three", expectedMtimeMs: mtimeMs })).type, "file_written");
  assert.deepEqual((await list("a.txt")).versions, []);
  assert.match(server.log(), /\[versions\] an earlier content could not be kept/);
});
