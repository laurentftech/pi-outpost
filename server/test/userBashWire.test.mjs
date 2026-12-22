/**
 * A command typed with `!` in a real server (user-shell-commands): run in the agent's shell, told
 * to every page as it runs, recorded in the session as pi records it, and shown again on reload.
 *
 * The shell here is the sandbox's unconfined `bash`, which needs bash: not on Windows, where the
 * shell without a runner is PowerShell and the same path is covered by userShell.test.ts.
 */
import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";


/** Every recorded message of `role` in the workspace's session files. */
async function recorded(root, role) {
  const dir = path.join(root, ".pi-agent");
  const files = (await readdir(dir, { recursive: true })).filter((name) => name.endsWith(".jsonl"));
  const found = [];
  for (const file of files) {
    for (const line of (await readFile(path.join(dir, file), "utf8")).split(/\r?\n/)) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line);
      if (entry.message?.role === role) found.push(entry.message);
    }
  }
  return found;
}

const PROVIDER = fileURLToPath(new URL("./fixtures/queued-prompts-provider.mjs", import.meta.url));
const MODEL = { provider: "queue-test", id: "queue-test" };

async function shellServer(t, sandbox, { withModel = false, extra = {} } = {}) {
  const root = await makeWorkspace({ "readme.md": "# shell\n" });
  const log = path.join(root, ".queue-log.jsonl");
  const server = await startServer(
    root,
    // The terminal is on by default, and a typed command follows it: these servers turn it off, so
    // that `!` runs in the agent's shell, unless a test turns it back on through `extra`.
    { sandbox: { root, allowWrite: true, writableRoot: root, ...sandbox }, terminal: { enabled: false }, ...(withModel ? { extensionPaths: [PROVIDER], allowedModels: [MODEL] } : {}), ...extra },
    { env: { QUEUE_LOG: log } },
  );
  t.after(() => server.stop());
  const open = async () => {
    const client = connect(server.wsUrl());
    t.after(() => client.close());
    client.hello = await client.waitFor("hello", 30_000);
    return client;
  };
  /** The user messages of the model's last request, as it was sent them. */
  const lastRequest = async () => {
    const lines = (await readFile(log, "utf8")).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    return lines.at(-1).users.map((user) => user.text);
  };
  return { root, open, lastRequest };
}

/** Send a prompt and wait for its turn to end. */
async function turn(page, text) {
  const seen = page.received.length;
  page.send({ type: "prompt", text });
  await page.waitFor((m) => page.received.indexOf(m) >= seen && m.type === "agent_end", 30_000);
}

// openlore: scenario=ABangRunsTheCommand spec=user-shell-commands
// openlore: scenario=ACommandSurvivesAReload spec=user-shell-commands
test("ABangRunsTheCommand: every page sees it run and end, the session records it, the model reads it next turn, and a reload shows it in place", async (t) => {
  const { root, open, lastRequest } = await shellServer(t, { allowBash: true }, { withModel: true });
  const asking = await open();
  const watching = await open();
  asking.send({ type: "set_model", ...MODEL });
  await asking.waitFor("model_changed");
  await turn(asking, "before");
  // The other page hears of that turn on a connection of its own, maybe later
  await watching.waitFor("agent_end", 30_000);

  const seen = { asking: asking.received.length, watching: watching.received.length };
  asking.send({ type: "user_bash", command: "echo hi", excludeFromContext: false });
  for (const page of [asking, watching]) {
    const start = await page.waitFor("user_bash_start", 30_000);
    assert.equal(start.command, "echo hi");
    assert.equal(start.excludeFromContext, false);
    const output = await page.waitFor((m) => m.type === "user_bash_output" && m.id === start.id, 30_000);
    assert.match(output.delta, /hi/);
    const end = await page.waitFor((m) => m.type === "user_bash_end" && m.id === start.id, 30_000);
    assert.equal(end.item.kind, "bash");
    assert.equal(end.item.command, "echo hi");
    assert.equal(end.item.exitCode, 0);
    assert.equal(end.item.output.trim(), "hi");
    assert.equal(end.item.error, undefined);
  }
  const since = [...asking.received.slice(seen.asking), ...watching.received.slice(seen.watching)];
  assert.equal(since.some((m) => m.type === "agent_start" || m.type === "user"), false, "no turn, no message");

  const [message] = await recorded(root, "bashExecution");
  assert.equal(message.command, "echo hi");
  assert.equal(message.output.trim(), "hi");
  assert.equal(message.exitCode, 0);

  // The model is sent the command and its output with its next request.
  await turn(asking, "after");
  const users = await lastRequest();
  assert.deepEqual(users.length, 3, `before, the command, after: ${JSON.stringify(users)}`);
  assert.match(users[1], /echo hi[\s\S]*hi/);

  // A page opened now reads it back from the session, between the turns it came between.
  const later = await open();
  const hello = later.received.find((m) => m.type === "hello");
  const kinds = hello.items.map((i) => (i.kind === "user" ? `user:${i.text}` : i.kind));
  assert.deepEqual(kinds, ["user:before", "assistant", "bash", "user:after", "assistant"]);
  const item = hello.items.find((i) => i.kind === "bash");
  assert.deepEqual({ command: item.command, output: item.output.trim(), exitCode: item.exitCode, running: item.running }, { command: "echo hi", output: "hi", exitCode: 0, running: undefined });
});

// openlore: scenario=ADoubleBangStaysOutOfTheContext spec=user-shell-commands
test("ADoubleBangStaysOutOfTheContext: recorded and shown, never sent to the model", async (t) => {
  const { root, open, lastRequest } = await shellServer(t, { allowBash: true }, { withModel: true });
  const page = await open();
  page.send({ type: "set_model", ...MODEL });
  await page.waitFor("model_changed");
  await turn(page, "before");
  page.send({ type: "user_bash", command: "echo secret-output", excludeFromContext: true });
  const end = await page.waitFor("user_bash_end", 30_000);
  assert.equal(end.item.excludeFromContext, true);
  const [message] = await recorded(root, "bashExecution");
  assert.equal(message.excludeFromContext, true);
  await turn(page, "after");
  const users = await lastRequest();
  assert.deepEqual(users, ["before", "after"]);
  const hello = (await open()).received.find((m) => m.type === "hello");
  assert.equal(hello.items.find((i) => i.kind === "bash").excludeFromContext, true);
});

// openlore: scenario=StopEndsTheCommand spec=user-shell-commands
// openlore: scenario=OneThingAtATime spec=user-shell-commands
test("StopEndsTheCommand: a running command is stopped and ends cancelled; meanwhile another is refused", async (t) => {
  const { open } = await shellServer(t, { allowBash: true });
  const page = await open();
  page.send({ type: "user_bash", command: "echo started; sleep 30", excludeFromContext: false });
  const start = await page.waitFor("user_bash_start", 30_000);
  await page.waitFor((m) => m.type === "user_bash_output" && m.id === start.id, 30_000);

  page.send({ type: "user_bash", command: "echo second", excludeFromContext: false });
  const refused = await page.waitFor((m) => m.type === "user_bash_end" && m.id !== start.id, 30_000);
  assert.equal(refused.item.command, "echo second");
  assert.equal(refused.item.error, "A command typed with ! is already running: stop it first.");

  const began = Date.now();
  page.send({ type: "abort_user_bash" });
  const end = await page.waitFor((m) => m.type === "user_bash_end" && m.id === start.id, 30_000);
  assert.equal(end.item.cancelled, true);
  assert.ok(Date.now() - began < 20_000, "stopped, not waited out");
});

// openlore: scenario=NoShellMeansNoCommand spec=user-shell-commands
test("NoShellMeansNoCommand: a session whose agent has no shell refuses, to the asking page alone", async (t) => {
  const { root, open } = await shellServer(t, { allowBash: false });
  const asking = await open();
  const watching = await open();
  // openlore: scenario=TheStateSaysWhetherThereIsAShell spec=user-shell-commands
  assert.equal(asking.hello.userShell, undefined, "the page is told there is no shell");
  asking.send({ type: "user_bash", command: "echo hi", excludeFromContext: false });
  const end = await asking.waitFor("user_bash_end", 30_000);
  assert.equal(end.item.error, "This session has no shell: the agent has none, so a command typed with ! cannot run either.");
  assert.equal(end.item.command, "echo hi");
  assert.equal(asking.received.some((m) => m.type === "user_bash_start"), false);
  // Give a stray broadcast the time to arrive before saying there was none.
  asking.send({ type: "list_sessions" });
  await asking.waitFor("sessions", 30_000);
  assert.equal(watching.received.some((m) => m.type.startsWith("user_bash")), false);
  assert.deepEqual(await recorded(root, "bashExecution"), []);
});

// openlore: scenario=TheTerminalsShellRunsIt spec=user-shell-commands
test("TheTerminalsShellRunsIt: with the terminal on, a typed command runs where the agent has no shell, and is recorded", async (t) => {
  const { open } = await shellServer(t, { allowBash: false }, { extra: { terminal: { enabled: true } } });
  const page = await open();
  assert.equal(page.hello.userShell, true, "the page is told a typed command can run");
  page.send({ type: "user_bash", command: "echo from-the-terminal", excludeFromContext: false });
  const end = await page.waitFor("user_bash_end", 30_000);
  assert.equal(end.item.error, undefined);
  assert.equal(end.item.exitCode, 0);
  assert.match(end.item.output, /from-the-terminal/);
  // Recorded in the session (pi writes its file only once a reply exists): a page loading it shows the card.
  const reloaded = await open();
  const card = reloaded.hello.items.find((item) => item.kind === "bash");
  assert.equal(card?.command, "echo from-the-terminal");
  assert.match(card?.output ?? "", /from-the-terminal/);
});

// openlore: scenario=StopEndsTheCommand spec=user-shell-commands
test("StopEndsTheCommand: a command that writes nothing is shown running at once, to a page that connects late too, and is stopped from there", async (t) => {
  const { open } = await shellServer(t, { allowBash: false }, { extra: { terminal: { enabled: true } } });
  const page = await open();
  page.send({ type: "user_bash", command: "sleep 30", excludeFromContext: false });
  const start = await page.waitFor("user_bash_start", 10_000);
  assert.equal(start.command, "sleep 30");
  assert.equal(page.received.some((m) => m.type === "user_bash_output"), false, "shown before it wrote anything");
  // A page that connects now — a reload — sees it running, and can stop it.
  const late = await open();
  const card = late.hello.items.find((item) => item.kind === "bash");
  assert.deepEqual(card, { kind: "bash", id: start.id, command: "sleep 30", output: "", running: true });
  const began = Date.now();
  late.send({ type: "abort_user_bash" });
  const end = await page.waitFor((m) => m.type === "user_bash_end" && m.id === start.id, 30_000);
  assert.equal(end.item.cancelled, true);
  assert.ok(Date.now() - began < 20_000, "stopped, not waited out");
  const after = await open();
  assert.equal(after.hello.items.some((item) => item.kind === "bash" && item.running), false, "no longer shown running once it ended");
});

// openlore: scenario=AWindowsPathRunsAsTyped spec=user-shell-commands
test("AWindowsPathRunsAsTyped: on Windows a typed command runs in the terminal's PowerShell, so a path's backslashes reach it", { skip: process.platform !== "win32" && "a Windows path is a Windows matter" }, async (t) => {
  const { root, open } = await shellServer(t, { allowBash: false }, { extra: { terminal: { enabled: true } } });
  await mkdir(path.join(root, "tools"), { recursive: true });
  await writeFile(path.join(root, "tools", "hello.cmd"), "@echo hello-from-cmd %1\r\n");
  const page = await open();
  // As typed in the composer: an absolute path, backslashes and all. Git Bash read them as escapes
  // and answered "L:benchmarck-pibench-java27.cmd: command not found".
  page.send({ type: "user_bash", command: `${path.join(root, "tools", "hello.cmd")} world`, excludeFromContext: false });
  const end = await page.waitFor("user_bash_end", 60_000);
  assert.equal(end.item.error, undefined);
  assert.equal(end.item.exitCode, 0, end.item.output);
  assert.match(end.item.output, /hello-from-cmd world/);
});

test("the page is told whether there is anything to compact: not in a short conversation, yes as soon as a typed command has filled it, and to a page opened later", async (t) => {
  const { open } = await shellServer(t, { allowBash: true }, { withModel: true });
  const page = await open();
  const told = async (act) => {
    const seen = page.received.length;
    act();
    return (await page.waitFor((m) => page.received.indexOf(m) >= seen && m.type === "context_usage", 30_000)).usage;
  };
  // The new model's own window, with nothing said yet.
  assert.equal((await told(() => page.send({ type: "set_model", ...MODEL }))).compactable, false);
  assert.equal((await told(() => page.send({ type: "prompt", text: "before" }))).compactable, false);
  // pi always keeps the last 20 000 tokens, of about four characters: one output fits, two do not.
  for (const expected of [false, true]) {
    const usage = await told(() => page.send({ type: "user_bash", command: "yes 0123456789012345678901234567890 | head -n 1400", excludeFromContext: false }));
    assert.equal(usage.compactable, expected);
  }
  const reopened = await open();
  assert.equal(reopened.hello.contextUsage.compactable, true);
});
