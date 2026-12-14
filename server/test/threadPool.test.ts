/** The thread pool's size, observed: whether a file is read while more long jobs run than the default pool has threads. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { sizeThreadPool } from "../src/threadPool.mjs";
import { envWithoutCoverageSink } from "./childEnv.mjs";

const module = new URL("../src/threadPool.mjs", import.meta.url).href;

/**
 * In a process of its own, as the size is set once: six jobs of about a second, then one file read.
 * The order they end in, and what a child would inherit.
 */
async function orderOn(platform: NodeJS.Platform, env: Record<string, string> = {}): Promise<{ order: string[]; inherited: string | undefined }> {
  const directory = await mkdtemp(path.join(tmpdir(), "thread-pool-"));
  try {
    await writeFile(path.join(directory, "platform.mjs"), `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });`);
    // Imported as index.ts does, statically: an `import()` uses the pool itself.
    await writeFile(
      path.join(directory, "main.mjs"),
      `import "./platform.mjs";
      import ${JSON.stringify(module)};
      import { pbkdf2 } from "node:crypto";
      import { stat } from "node:fs";
      const order = [];
      const job = (name, start) => new Promise((resolve) => start(() => { order.push(name); resolve(); }));
      const jobs = Array.from({ length: 6 }, () => job("job", (done) => pbkdf2("a", "b", 1_500_000, 64, "sha512", done)));
      await Promise.all([...jobs, job("file", (done) => stat(".", done))]);
      console.log(JSON.stringify({ order, inherited: process.env.UV_THREADPOOL_SIZE }));`,
    );
    const own = envWithoutCoverageSink();
    delete own.UV_THREADPOOL_SIZE;
    const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx/esm", path.join(directory, "main.mjs")], { env: { ...own, ...env, NODE_V8_COVERAGE: "" }, windowsHide: true });
    return JSON.parse(stdout);
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

// openlore: scenario=FilesAreReadWhateverTheCommandsRunning spec=sandbox-runner-bash
test("FilesAreReadWhateverTheCommandsRunning: on Windows a file is read before six jobs holding a thread each are done, and no child inherits the size", async () => {
  const { order, inherited } = await orderOn("win32");
  assert.equal(order[0], "file", order.join(" "));
  assert.equal(inherited, undefined);
});

test("elsewhere the pool is left as it is: the file waits for a thread", async () => {
  const { order } = await orderOn("linux");
  assert.notEqual(order[0], "file", order.join(" "));
});

// openlore: scenario=AThreadPoolSizeOfTheUsersIsKept spec=sandbox-runner-bash
test("AThreadPoolSizeOfTheUsersIsKept: named in the environment, it is the one in force, and is handed on", async () => {
  const { order, inherited } = await orderOn("win32", { UV_THREADPOOL_SIZE: "2" });
  assert.notEqual(order[0], "file", order.join(" "));
  assert.equal(inherited, "2");
});

test("the size is named only for as long as it takes to create the pool", () => {
  const own = process.env.UV_THREADPOOL_SIZE;
  try {
    delete process.env.UV_THREADPOOL_SIZE;
    sizeThreadPool("win32");
    assert.equal(process.env.UV_THREADPOOL_SIZE, undefined);
    process.env.UV_THREADPOOL_SIZE = "7";
    sizeThreadPool("win32");
    assert.equal(process.env.UV_THREADPOOL_SIZE, "7");
  } finally {
    if (own === undefined) delete process.env.UV_THREADPOOL_SIZE;
    else process.env.UV_THREADPOOL_SIZE = own;
  }
});
