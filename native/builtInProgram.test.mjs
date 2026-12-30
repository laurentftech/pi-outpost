/**
 * A real program with an extension compiled in, run after the extension's folder is deleted.
 *
 *   BUN=<Bun 1.5.0> node --import tsx/esm --test native/builtInProgram.test.mjs     after `npm run build --workspace cli`
 *
 * Minutes and 2 GB of memory: the release's `native` job runs it on each system, not every push.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { GREETING, writeExtensionPackage } from "../server/test/extensionPackageFixture.ts";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const REPO = path.resolve(import.meta.dirname, "..");

// openlore: scenario=AnExtensionRunsWhereItWasNeverInstalled spec=built-in-extensions
test("AnExtensionRunsWhereItWasNeverInstalled: the program starts, offers the command and the skill, and answers with what the dependency and the file hold", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "built-in-program-"));
  const running = [];
  // In this order: a system may not delete a program that runs.
  t.after(async () => {
    for (const stop of running.reverse()) await stop();
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const extension = writeExtensionPackage(path.join(folder, "greeter"));
  const program = path.join(folder, "out", process.platform === "win32" ? "program.exe" : "program");
  await mkdir(path.dirname(program));
  assert.ok(process.env.BUN, "BUN must name a Bun");
  execFileSync(process.execPath, ["--import", "tsx/esm", "server/src/index.ts", "build-exe", "--native", "--bun", process.env.BUN, "--out", program, "--with-extension", extension], { cwd: REPO, stdio: "inherit" });
  await rm(extension, { recursive: true });
  const modules = await readdir(path.join(folder, "out", "pi-outpost-files", "extensions", "program", "greeter", "node_modules"));
  assert.deepEqual(modules.sort(), ["@acme", "greeter-deep", "greeter-words"]);

  const off = await realpath(await makeWorkspace({ ".pi/settings.json": JSON.stringify({ extensions: ["-builtin:greeter"] }) }));
  const root = await realpath(await makeWorkspace());
  const server = await startServer(root, { sandbox: false, noSkills: false, noPromptTemplates: false }, { executable: program });
  running.push(() => server.stop());
  const client = connect(server.wsUrl());
  running.push(() => client.close());
  const hello = await client.waitFor("hello");
  assert.deepEqual(hello.builtInExtensions, [{ name: "greeter", version: "1.2.3", state: "loaded" }]);
  const names = (snapshot) => snapshot.commands.map(({ name }) => name).filter((name) => /greet/.test(name)).sort();
  assert.deepEqual(names(hello), ["greet", "greet-all", "skill:greeting"]);
  client.send({ type: "prompt", text: "/greet" });
  const said = await client.waitFor((message) => message.type === "extension_ui_request" && message.method === "notify" && /^hello/.test(message.message));
  assert.equal(said.message, GREETING);

  client.send({ type: "open_project", root: off });
  const switched = await client.waitFor((message) => message.type === "workspace_switched" && message.workspace?.root === off);
  assert.deepEqual(switched.builtInExtensions, [{ name: "greeter", version: "1.2.3", state: "off" }]);
  assert.deepEqual(names(switched), []);
});
