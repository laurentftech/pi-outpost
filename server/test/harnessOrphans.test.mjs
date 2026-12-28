/** No server outlives the test process that started it, however that process ends. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { envWithoutCoverageSink } from "./childEnv.mjs";
import { makeWorkspace } from "./harness.mjs";

const HARNESS = new URL("./harness.mjs", import.meta.url).href;

const alive = (base) => fetch(`${base}/health`).then((response) => response.ok, () => false);

async function gone(base) {
  for (const deadline = Date.now() + 15_000; Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 100))) {
    if (!(await alive(base))) return true;
  }
  return false;
}

/** A process that starts a server through the harness, says where it is, then runs `ending`. */
function starts(root, ending) {
  const script = `const { startServer } = await import(${JSON.stringify(HARNESS)});
    const server = await startServer(${JSON.stringify(root)});
    process.stdout.write("at " + server.base + " ");
    ${ending}`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: path.dirname(import.meta.dirname), env: envWithoutCoverageSink(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let said = "";
  child.stderr.on("data", (chunk) => (said += chunk));
  const base = new Promise((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      said += chunk;
      const at = /at (http\S+) /.exec(said);
      if (at) resolve(at[1]);
    });
    child.once("close", () => reject(new Error(`no server: ${said}`)));
  });
  return { child, base, ended: new Promise((resolve) => child.once("close", resolve)) };
}

for (const [how, ending] of [
  ["is killed", "setInterval(() => {}, 1000);"],
  ["fails halfway through its setup", "setTimeout(() => process.exit(1), 1000);"],
]) {
  // The harness ties a server to its test process with an option of Node's.
  test(`a server is gone once its test process ${how}`, { skip: process.env.PI_OUTPOST_TEST_EXE !== undefined && "needs Node" }, async () => {
    const root = await makeWorkspace();
    const { child, base, ended } = starts(root, ending);
    try {
      const address = await base;
      assert.equal(await alive(address), true);
      if (how === "is killed") child.kill("SIGKILL");
      await ended;
      assert.equal(await gone(address), true, `${address} still answers`);
    } finally {
      child.kill("SIGKILL");
      await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  });
}
