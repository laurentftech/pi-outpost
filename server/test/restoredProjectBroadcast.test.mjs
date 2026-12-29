/**
 * Server-wide announcements while a project restored from an earlier run has no agent yet.
 *
 * Such a project is listed from the start but builds its session on first use, and reading its
 * agent before then throws. Issue #815: the terminal runner's answer did, and took the server down.
 */
import assert from "node:assert/strict";
import { realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import { secondProject } from "./multiProjectHarness.mjs";

const GATED_RUNNER = pathToFileURL(fileURLToPath(new URL("./fixtures/gated-terminal-runner.mjs", import.meta.url))).href;

test("a terminal runner that answers after startup leaves the server up with a restored project not opened yet", { skip: process.env.PI_OUTPOST_TEST_EXE !== undefined && "the runner is gated with an option of Node's" }, async (t) => {
  const beta = await secondProject();
  const root = await realpath(await makeWorkspace());
  const runner = path.join(root, "slow-runner");
  const gate = path.join(root, "gate");
  const server = await startServer(
    root,
    { openProjects: [beta], terminal: { enabled: true, sandbox: runner } },
    { env: { NODE_OPTIONS: `--import ${GATED_RUNNER}`, GATED_RUNNER: runner, GATED_RUNNER_GATE: gate } },
  );
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const hello = await client.waitFor("hello");
  assert.ok(hello.workspaces.some((open) => open.root === beta), "the restored project is listed");

  await writeFile(gate, "");
  const told = await client.waitFor("user_shell");
  assert.equal(told.available, false, "the started project hears the answer");

  // Opening the restored project is what a dead server cannot do.
  client.send({ type: "switch_workspace", root: beta });
  const switched = await client.waitFor("workspace_switched").catch((error) => assert.fail(`${error.message}\n--- server log ---\n${server.log()}`));
  assert.equal(switched.workspace.root, beta);
  assert.match(server.log(), /\[terminal\] No terminal opens: .*slow-runner/);
  assert.doesNotMatch(server.log(), /has no runtime yet/);
});

test("a Git host credential stored while a restored project is not opened yet reaches the open project, and the restored one when it opens", async (t) => {
  const beta = await secondProject();
  const root = await realpath(await makeWorkspace());
  const server = await startServer(root, { openProjects: [beta] });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello");

  client.send({ type: "set_git_host_credential", host: "git.example.com", username: "bob", secret: "s3cret-815", requestId: "s1" });
  const stored = await client.waitFor((m) => m.type === "git_host_credential_result" && m.requestId === "s1");
  assert.equal(stored.ok, true);
  await client.waitFor((m) => m.type === "credentials_changed" && m.credentials.gitHosts?.length === 1);

  client.send({ type: "switch_workspace", root: beta });
  const switched = await client.waitFor("workspace_switched");
  assert.deepEqual(switched.credentials.gitHosts.map((entry) => entry.username), ["bob"]);
  assert.doesNotMatch(server.log(), /has no runtime yet/);
  assert.deepEqual(client.received.filter((m) => m.type === "error"), []);
});
