/**
 * The terminal kill switch, as a client meets it.
 *
 * `TerminalManager` is unit-tested next door, and the panel is tested in the UI.
 * Neither answers the question the opt-in exists for: handed a `terminal_open`
 * by a client that was never offered the button, does a real server refuse — or
 * does it open an unconfined host shell because nothing on the wire says no?
 *
 * Both refusals matter and they are separate branches: the feature switch
 * (`terminal.enabled`, off unless a deployment asks for it) and the sandbox one
 * (`sandbox.allowBash`, which the terminal shares with the agent's bash tool).
 * Hiding the button is not a gate; this is.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import fs from "node:fs/promises";
import path from "node:path";

const openTerminal = async (client, terminalId) => {
  client.send({ type: "terminal_open", terminalId, cols: 80, rows: 24 });
  return client.waitFor(
    (m) => (m.type === "terminal_error" || m.type === "terminal_data" || m.type === "terminal_exit") && m.terminalId === terminalId,
  );
};

test("UnknownShellIsRefused: only advertised shell identifiers may be opened", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, { sandbox: false, terminal: { enabled: true } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const hello = await client.waitFor(m => m.type === "hello");
  const shells = (hello.state ?? hello).terminal.shells;
  assert.ok(shells.length > 0);
  assert.ok(shells.every(shell => typeof shell.id === "string" && typeof shell.label === "string" && !("shell" in shell)));
  client.send({ type: "terminal_open", terminalId: "unknown-shell", shellId: "../../arbitrary-command" });
  const answer = await client.waitFor(m => m.type === "terminal_error" && m.terminalId === "unknown-shell");
  assert.match(answer.message, /no longer available/);
  client.send({ type: "terminal_input", terminalId: "unknown-shell", data: "echo should-not-run\r" });
  await assert.rejects(client.waitFor(m => m.type === "terminal_data" && m.terminalId === "unknown-shell", 500));
});

test("InstalledShellsOnly: removing an advertised executable refuses a stale choice", async (t) => {
  const root = await makeWorkspace();
  const executable = path.join(root, process.platform === "win32" ? "removed-shell.exe" : "removed-shell");
  await fs.writeFile(executable, "#!/bin/sh\n", { mode: 0o755 });
  const server = await startServer(root, { sandbox: false, terminal: { enabled: true, shell: executable } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  const hello = await client.waitFor(m => m.type === "hello");
  assert.ok((hello.state ?? hello).terminal.shells.some(shell => shell.id === "configured"));
  await fs.unlink(executable);
  client.send({ type: "terminal_open", terminalId: "removed", shellId: "configured" });
  const answer = await client.waitFor(m => m.type === "terminal_error" && m.terminalId === "removed");
  assert.match(answer.message, /no longer available/);
});

// openlore: scenario=DefaultConfigurationEnablesTerminal spec=config
test("a server that says nothing of the terminal advertises one and opens it", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, { sandbox: false });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  assert.equal(state.terminal.enabled, true, "the default snapshot must advertise the terminal");
  assert.equal(state.terminal.confined, undefined, "the default terminal is the user's own shell, unconfined");

  // A host without a usable `node-pty` still fails here — the optional dependency, not the
  // switch — so what this asserts is that no configuration refusal comes back.
  const answer = await openTerminal(client, "probe-0");
  if (answer.type === "terminal_error") {
    assert.doesNotMatch(answer.message, /disabled by server configuration|disabled in the current sandbox/);
  }
  client.send({ type: "terminal_close", terminalId: "probe-0" });
});

// openlore: scenario=TheTerminalOpensInTheNativePackage spec=native-package
test("TheTerminalOpensInTheNativePackage: a command typed in the terminal answers", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, { sandbox: false });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello");
  const opened = await openTerminal(client, "typed");
  // From the sources, node-pty is an optional dependency. An executable is given one: there it must open.
  if (opened.type === "terminal_error" && !process.env.PI_OUTPOST_TEST_EXE) return t.skip(opened.message);
  assert.equal(opened.type, "terminal_data", opened.message);
  // The same line in every shell; its answer is not in it, so the echo of the typing is not taken for it.
  client.send({ type: "terminal_input", terminalId: "typed", data: `node -p "'typed-'+(40+2)"\r` });
  let screen = "";
  await client.waitFor((m) => {
    if (m.type === "terminal_data" && m.terminalId === "typed") screen += m.data;
    return screen.includes("typed-42");
  }, 30_000);
  client.send({ type: "terminal_close", terminalId: "typed" });
});

test("a server with the terminal turned off advertises none and refuses to open one", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, { sandbox: false, terminal: { enabled: false } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  assert.deepEqual(state.terminal, { enabled: false }, "a terminal turned off must not be advertised");

  // The client asks anyway — a browser console, a stale page, anything holding
  // an authenticated socket. Nothing but the server stands between that and a shell.
  const answer = await openTerminal(client, "probe-1");
  assert.equal(answer.type, "terminal_error");
  assert.equal(answer.message, "Terminal access is disabled by server configuration.");

  // A refusal is not a shell: no output and no exit may follow it.
  client.send({ type: "terminal_input", terminalId: "probe-1", data: "echo reached-a-shell\r" });
  await assert.rejects(
    client.waitFor((m) => m.type === "terminal_data" && m.terminalId === "probe-1", 2_000),
    "input after a refusal reached something that answered",
  );
});

test("a locked terminal says so in the snapshot, so Settings cannot offer to switch it on", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, {
    sandbox: false,
    terminal: { enabled: true },
    sandboxLocks: { terminal: true },
  });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  assert.equal(state.terminal.enabled, true);
  assert.equal(state.terminal.locked, true, "a locked terminal must be marked locked on the wire");
});

test("the sandbox refuses the terminal on its own, even when the feature is enabled", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, {
    terminal: { enabled: true },
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: false },
  });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  // The feature is on, so the button is offered — and the shell is still refused,
  // because `allowBash: false` is the deployment saying no shells at all.
  assert.equal(state.terminal.enabled, true);

  const answer = await openTerminal(client, "probe-2");
  assert.equal(answer.type, "terminal_error");
  assert.match(answer.message, /sandbox/i);
  assert.match(answer.message, /allowBash/);
});

test("the environment variable turns the terminal on where no config file asked for it", async (t) => {
  const root = await makeWorkspace();
  // No `terminal` key in the config at all: the deployment switch is the environment,
  // which is how a container turns this on without rewriting the file it was given.
  const server = await startServer(root, { sandbox: false }, { env: { PI_OUTPOST_TERMINAL: "1" } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  assert.equal(state.terminal.enabled, true, "PI_OUTPOST_TERMINAL=1 must reach the snapshot");

  // And the gate is open with it. A host without a usable `node-pty` still fails here
  // — that is the optional dependency, not the switch — so what this asserts is that
  // neither refusal the switch produces is what comes back.
  const answer = await openTerminal(client, "probe-3");
  if (answer.type === "terminal_error") {
    assert.doesNotMatch(
      answer.message,
      /disabled by server configuration|disabled in the current sandbox/,
      "the switch was on and the server still refused for a configuration reason",
    );
  }
  client.send({ type: "terminal_close", terminalId: "probe-3" });
});

test("PI_OUTPOST_TERMINAL=0 leaves it off, so the variable is a switch and not a mere presence", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, { sandbox: false }, { env: { PI_OUTPOST_TERMINAL: "0" } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  const hello = await client.waitFor((m) => m.type === "hello");
  const state = hello.state ?? hello;
  assert.equal(state.terminal.enabled, false);
  const answer = await openTerminal(client, "probe-4");
  assert.equal(answer.type, "terminal_error");
});

test("a locked terminal cannot be switched on from the client, because no wire path exists", async (t) => {
  const root = await makeWorkspace();
  const server = await startServer(root, {
    terminal: { enabled: false },
    sandboxLocks: { terminal: true },
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true },
  });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());

  await client.waitFor((m) => m.type === "hello");

  // Settings is the only surface that edits configuration at runtime. The lock has to
  // hold on the wire, not merely grey the control out: a client that sends the update
  // anyway must not come back with a terminal.
  client.send({ type: "update_config", terminal: { enabled: true } });
  const ack = await client.waitFor((m) => m.type === "update_config_ack" || m.type === "error");
  if (ack.type === "update_config_ack") {
    assert.equal(ack.terminal.enabled, false, "the client's update switched the terminal on");
    assert.equal(ack.terminal.locked, true);
  }

  const answer = await openTerminal(client, "probe-5");
  assert.equal(answer.type, "terminal_error");
  assert.equal(answer.message, "Terminal access is disabled by server configuration.");
});
