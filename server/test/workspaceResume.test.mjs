/**
 * A client whose connection dropped, through the real server (#628): it goes back to the workspace
 * it was shown, and the sandbox questions asked while it was away wait for it, or are told.
 *
 * Node plays the sandbox runner, as in `sandboxGrantsServer.test.mjs`.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const MODEL = { provider: "bash-call-test", id: "bash-call-test" };
const FAKE_RUN = `
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const [shell, script] = args.slice(args.indexOf("--") + 1);
spawn(shell, [script], { stdio: "inherit", env: process.env }).on("exit", (code) => process.exit(code ?? 1));
`;
const remove = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

/** As the interface does: the same address, naming the workspace it was shown. */
const resume = (server, id) => connect(`${server.wsUrl()}&resume=${encodeURIComponent(id)}`);

async function drop(client) {
  client.ws.terminate();
  await client.waitForClose();
}

// openlore: scenario=AReconnectingClientKeepsItsWorkspace spec=multi-project-workspaces
// openlore: scenario=AClosedWorkspaceIsNotResumed spec=multi-project-workspaces
test("a dropped client is bound again to its project, or its side session; one closed meanwhile, to the default", async (t) => {
  const root = await realpath(await makeWorkspace());
  const beta = await realpath(await makeWorkspace());
  const server = await startServer(root, { openProjects: [beta] });
  t.after(async () => {
    await server.stop();
    await remove(beta);
  });
  let client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello");
  client.send({ type: "switch_workspace", root: beta });
  const shown = await client.waitFor("workspace_switched");
  assert.equal(shown.workspace.id, beta);
  await drop(client);

  client = resume(server, beta);
  const hello = await client.waitFor("hello");
  assert.equal(hello.workspace.id, beta, "bound to the project from its first message");
  assert.equal(hello.sessionId, shown.sessionId, "in the same conversation");
  assert.ok(!client.received.some((message) => message.workspace?.id === root), "never through the default project");

  client.send({ type: "open_side_session", root: beta });
  const side = await client.waitFor((message) => message.type === "workspace_switched" && message.workspace.id !== beta);
  await drop(client);
  client = resume(server, side.workspace.id);
  assert.equal((await client.waitFor("hello")).workspace.id, side.workspace.id, "a side session, which no path names");

  client.send({ type: "close_project", root: beta, id: side.workspace.id });
  await client.waitFor("workspace_switched");
  await drop(client);
  client = resume(server, side.workspace.id);
  assert.equal((await client.waitFor("hello")).workspace.id, root, "closed: the default project");
  // Never opens one: that is open_project's, which persists it.
  const elsewhere = resume(server, path.dirname(root));
  t.after(() => elsewhere.close());
  assert.equal((await elsewhere.waitFor("hello")).workspace.id, root);
});

// openlore: scenario=AClientBackInTimeIsAsked spec=sandbox-approved-grants
// openlore: scenario=AQuestionNobodySawIsTold spec=sandbox-approved-grants
test("asked while its project's client is away: it finds the question on its way back, and word of the one it missed", { timeout: 120_000 }, async (t) => {
  const root = await realpath(await makeWorkspace());
  const beta = await realpath(await makeWorkspace({ run: FAKE_RUN }));
  const beside = `${beta}-beside`;
  const log = `${beta}-steps.json`;
  const gate = (name) => path.join(beta, name);
  await mkdir(beside);
  // Each step waits for its file, so that its question is asked while nobody is connected.
  const held = (name) => ({ tool: "bash", args: { command: `const fs = require("node:fs"); const wait = () => fs.existsSync(${JSON.stringify(gate(name))}) ? console.log("go") : setTimeout(wait, 50); wait();` } });
  const ask = (command) => ({ tool: "run_with_grant", args: { command, reason: "test", directories: [{ path: beside, access: "read" }] } });
  const server = await startServer(
    root,
    {
      openProjects: [beta],
      sandbox: { root, allowWrite: true, allowBash: true, bashRunner: process.execPath, bashShell: process.execPath },
      extensionPaths: [fixture("bash-call-provider.mjs")],
      allowedModels: [MODEL],
    },
    {
      env: {
        BASH_CALL_LOG: log,
        BASH_CALL_STEPS: JSON.stringify([held("first"), ask(`console.log("ran-first")`), held("second"), ask(`console.log("ran-second")`)]),
        NODE_OPTIONS: `--require "${fixture("fake-runner-doctor.cjs").replaceAll("\\", "/")}"`,
      },
    },
  );
  // On another project throughout: told that beta waits, and never asked its question.
  const watcher = connect(server.wsUrl());
  let client = connect(server.wsUrl());
  t.after(async () => {
    client.close();
    watcher.close();
    await server.stop();
    for (const dir of [beta, beside, log]) await remove(dir);
  });
  await watcher.waitFor("hello");
  await client.waitFor("hello");
  client.send({ type: "switch_workspace", root: beta });
  await client.waitFor("workspace_switched");
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed");
  client.send({ type: "prompt", text: "Go." });
  await client.waitFor((message) => message.type === "tool_start" || message.type === "tool_execution_start" || message.type === "agent_start", 30_000);

  const activity = (from, wanted) =>
    watcher.waitFor((message) => watcher.received.indexOf(message) >= from && message.type === "workspace_activity" && message.workspaces.some((w) => w.id === beta && w.activity === wanted), 40_000);

  await drop(client);
  let from = watcher.received.length;
  await writeFile(gate("first"), "");
  await activity(from, "waiting");
  client = resume(server, beta);
  const back = await client.waitFor("hello");
  const [question] = back.sandboxGrants.pending;
  assert.match(question.command, /ran-first/);
  assert.ok(question.expiresAt - Date.now() > 4 * 60_000, "the usual time to answer");
  client.send({ type: "sandbox_grant_response", id: question.id, decision: "once" });
  await client.waitFor("sandbox_grant_resolved");

  await drop(client);
  from = watcher.received.length;
  await writeFile(gate("second"), "");
  await activity(from, "waiting");
  // Nobody comes back within the grace: refused, the turn ends, and the project still says so.
  let results;
  for (const deadline = Date.now() + 40_000; results === undefined; ) {
    results = await readFile(log, "utf8").then(JSON.parse).catch(() => undefined);
    assert.ok(Date.now() < deadline, "the turn never ended");
    if (results === undefined) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const text = (result) => result.content.map((part) => part.text ?? "").join("");
  assert.match(text(results[1]), /ran-first/);
  assert.match(text(results[3]), /No one was connected to approve the grant/);
  assert.ok(!watcher.received.some((message) => message.type.startsWith("sandbox_grant")), "another project's client gets none of it");

  client = resume(server, beta);
  const told = await client.waitFor("hello");
  assert.deepEqual(told.sandboxGrants.pending, []);
  assert.deepEqual(told.sandboxGrants.notices.map(({ cause, kind }) => ({ cause, kind })), [{ cause: "unattended", kind: "command" }]);
  await watcher.waitFor((message) => message === watcher.received.findLast((m) => m.type === "workspace_activity") && message.workspaces.some((w) => w.id === beta && w.activity === "waiting"));
  from = watcher.received.length;
  client.send({ type: "sandbox_grant_notice_dismiss", id: told.sandboxGrants.notices[0].id });
  assert.deepEqual((await client.waitFor("sandbox_grant_notices")).notices, []);
  await activity(from, "idle");
});
