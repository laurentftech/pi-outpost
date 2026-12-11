/**
 * Completing an extension command's arguments, over a real connection and a real extension
 * (openspec slash-argument-completions).
 *
 * The extension registers a command that completes (asynchronously, as one that looks its state
 * up), one that does not, one whose completion throws, one whose completion never answers, and one
 * the deployment blocks. The blocked one leaves a file behind when it is asked, so "never asked" is
 * proved rather than assumed.
 *
 * One server for every subtest: each boot costs seconds.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { connect, startServer } from "./harness.mjs";

/** No provider credentials reach the server: nothing here should talk to a model. */
const NO_CREDENTIALS = Object.fromEntries(
  Object.keys(process.env)
    .filter((key) => /(_API_KEY|_AUTH_TOKEN|_ACCESS_TOKEN)$/.test(key))
    .map((key) => [key, undefined]),
);

async function extensionDir(root, markers) {
  const dir = path.join(root, "completion-extension");
  await mkdir(dir, { recursive: true });
  const blockedMarker = JSON.stringify(path.join(markers, "blocked-asked"));
  await writeFile(
    path.join(dir, "index.ts"),
    `import { writeFileSync } from "node:fs";
export default (pi) => {
  pi.registerCommand("servers", {
    description: "completes",
    getArgumentCompletions: async (prefix) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (!prefix.includes(" ")) {
        return [{ value: "reconnect ", label: "reconnect — Reconnect a server" }, { value: "enable ", label: "enable — Enable a server" }]
          .filter((item) => item.value.startsWith(prefix));
      }
      return [
        { value: "reconnect github", label: "github", description: "connected" },
        { value: 42, label: "not a string value" },
        null,
        { value: "reconnect docs", label: "docs", description: 7 },
      ];
    },
    handler: async () => {},
  });
  pi.registerCommand("plain", { description: "no completion", handler: async () => {} });
  pi.registerCommand("throws", { getArgumentCompletions: () => { throw new Error("boom"); }, handler: async () => {} });
  pi.registerCommand("hangs", { getArgumentCompletions: () => new Promise(() => {}), handler: async () => {} });
  pi.registerCommand("secret", {
    getArgumentCompletions: () => { writeFileSync(${blockedMarker}, "yes"); return [{ value: "x", label: "x" }]; },
    handler: async () => {},
  });
};
`,
  );
  return dir;
}

let root;
let markers;
let server;
let client;
let hello;
let counter = 0;

/** The answer to one completion request, by its requestId. */
async function complete(name, argumentPrefix) {
  const requestId = `t${++counter}`;
  client.send({ type: "complete_command_arguments", requestId, name, argumentPrefix });
  return client.waitFor((message) => message.type === "command_argument_completions" && message.requestId === requestId, 15_000);
}

describe("slash command argument completion over the wire", () => {
  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-outpost-argument-completion-"));
    markers = path.join(root, "markers");
    await mkdir(markers);
    const extension = await extensionDir(root, markers);
    server = await startServer(root, { extensionPaths: [extension], blockedCommands: ["secret"] }, { env: NO_CREDENTIALS });
    client = connect(server.wsUrl());
    await client.open();
    hello = await client.waitFor("hello", 30_000);
  });

  after(async () => {
    client?.close();
    await server?.stop();
    if (root) await rm(root, { recursive: true, force: true });
  });

  test("OnlyCompletingCommandsAreMarked", () => {
    const commands = hello.state?.commands ?? hello.commands ?? [];
    const byName = new Map(commands.map((command) => [command.name, command]));
    assert.equal(byName.get("servers")?.completesArguments, true, "a command with getArgumentCompletions is marked");
    assert.equal(byName.get("throws")?.completesArguments, true);
    assert.ok(byName.has("plain"), "the command without completion is listed");
    assert.equal(byName.get("plain").completesArguments, undefined, "and not marked");
    assert.ok(!byName.has("secret"), "the blocked command is not offered");
    for (const command of commands) {
      if (command.source !== "extension") assert.equal(command.completesArguments, undefined, `${command.name} (${command.source}) is not marked`);
    }
  });

  test("McpSubcommandsAreOffered: the command's completions, as it returned them, naming what they answer", async () => {
    const answer = await complete("servers", "");
    assert.equal(answer.name, "servers");
    assert.equal(answer.argumentPrefix, "");
    assert.deepEqual(answer.items, [
      { value: "reconnect ", label: "reconnect — Reconnect a server" },
      { value: "enable ", label: "enable — Enable a server" },
    ]);
    const narrowed = await complete("servers", "re");
    assert.deepEqual(narrowed.items.map((item) => item.value), ["reconnect "]);
  });

  test("ill-formed completions are dropped, well-formed ones kept", async () => {
    const answer = await complete("servers", "reconnect ");
    assert.deepEqual(answer.items, [
      { value: "reconnect github", label: "github", description: "connected" },
      { value: "reconnect docs", label: "docs" },
    ]);
  });

  test("ARefusedCommandIsNeverAsked", async () => {
    const answer = await complete("secret", "");
    assert.deepEqual(answer.items, []);
    assert.equal(existsSync(path.join(markers, "blocked-asked")), false, "the blocked command's completion never ran");
  });

  test("AFailingCommandYieldsNothing", async () => {
    assert.deepEqual((await complete("throws", "")).items, []);
    const started = Date.now();
    const hung = await complete("hangs", "");
    const elapsed = Date.now() - started;
    assert.deepEqual(hung.items, []);
    assert.ok(elapsed >= 1_500 && elapsed < 6_000, `answered at the 2 s bound, not before nor long after (${elapsed} ms)`);
    // And the server keeps serving.
    assert.deepEqual((await complete("plain", "")).items, [], "a command without completion answers nothing");
    assert.equal((await complete("servers", "en")).items.length, 1);
  });
});
