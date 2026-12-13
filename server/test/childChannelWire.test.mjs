/** Sub-agents in a process of their own, over a real server: an extension starts one, and what it may do is asked of the disk. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// openlore: scenario=ADetachedSubAgentIsConfined spec=sandbox-child-sessions
// openlore: scenario=WithoutItsServerADetachedSubAgentRunsNothing spec=sandbox-child-sessions
test("ADetachedSubAgentIsConfined, WithoutItsServerADetachedSubAgentRunsNothing: started by an extension, and once its server has stopped", { timeout: 120_000 }, async () => {
  const outside = await realpath(await mkdtemp(path.join(tmpdir(), "detached-")));
  const secret = path.join(outside, "secret.txt");
  await writeFile(secret, "SECRET-CONTENT");
  const root = await realpath(await makeWorkspace({ "README.md": "# Short\n" }));
  const server = await startServer(root, { extensionPaths: [fixture("detaching-extension.mjs")], sandbox: { root, allowWrite: true, writableRoot: root, allowBash: false } });
  const until = async (file) => {
    for (let attempt = 0; attempt < 600 && !existsSync(file); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    return JSON.parse(readFileSync(file, "utf8"));
  };
  try {
    const client = connect(server.wsUrl());
    await client.waitFor("hello");
    const detach = (out, request) =>
      client.send({
        type: "prompt",
        text: `/detach ${JSON.stringify([fixture("detached-agent.mjs"), out, { sdk: import.meta.resolve("@earendil-works/pi-coding-agent"), cwd: root, agentDir: path.join(outside, "agent"), ...request }])}`,
      });

    const first = path.join(outside, "first.json");
    const written = path.join(outside, "written.txt");
    detach(first, { calls: [["read", { path: "README.md" }], ["read", { path: secret }], ["write", { path: written, content: "x" }], ["write", { path: "made.txt", content: "x" }]] });
    const { results } = await until(first);
    assert.match(results[0], /# Short/);
    assert.match(results[1], /^REFUSED .*outside the sandbox/);
    assert.match(results[2], /^REFUSED .*outside the sandbox/);
    assert.equal(existsSync(written), false);
    assert.equal(existsSync(path.join(root, "made.txt")), true);

    if (process.platform === "win32") {
      // The harness ends a server with its whole tree there (`taskkill /T`), this process included:
      // childChannel.test.ts cuts the connection instead.
      client.close();
      return;
    }
    const second = path.join(outside, "second.json");
    const go = path.join(outside, "go");
    detach(second, { calls: [["read", { path: "README.md" }]], pause: go });
    assert.equal(await until(`${second}.ready`), true);
    client.close();
    await server.stop();
    await writeFile(go, "");
    assert.match((await until(second)).results[0], /^REFUSED .*is not reachable/);
  } finally {
    await server.stop();
    await rm(outside, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
