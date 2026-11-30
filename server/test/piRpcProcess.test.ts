/**
 * The RPC child's transport, driven by small Node scripts standing in for pi: how records are
 * framed off its stdout, what fails it, how it is stopped, and how its version is read.
 */
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { PiRpcProcess, probeAgentLabel, type RpcIncoming } from "../src/piRpcProcess.ts";

let dir: string;
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "pi-rpc-process-"));
});
after(() => rm(dir, { recursive: true, force: true }));

/** A child running `body` as a Node script, with the records and the failure it reports. */
async function child(name: string, body: string, options: { commandTimeoutMs?: number; shutdownGraceMs?: number } = {}) {
  const script = path.join(dir, `${name}.mjs`);
  await writeFile(script, body);
  const records: RpcIncoming[] = [];
  let failure: { message: string; detail: string } | undefined;
  let failed!: () => void;
  const failedOnce = new Promise<void>((resolve) => (failed = resolve));
  const rpc = new PiRpcProcess({
    executable: process.execPath,
    args: [script],
    cwd: dir,
    commandTimeoutMs: options.commandTimeoutMs ?? 10_000,
    shutdownGraceMs: options.shutdownGraceMs ?? 5_000,
    onRecord: (record) => records.push(record),
    onFailure: (message, detail) => {
      failure = { message, detail };
      failed();
    },
  });
  return { rpc, records, failure: () => failure, failedOnce };
}

describe("the Pi RPC process", () => {
  test("a record split across writes, ended by CRLF, and a last one with no newline all arrive; its exit then fails the process", async () => {
    const { rpc, records, failure, failedOnce } = await child(
      "framing",
      `process.stdout.write('{"type":"a"'); setTimeout(() => { process.stdout.write('}\\r\\n\\n{"type":"b"}\\n{"type":"c"}'); process.stderr.write("a crash dump"); }, 20);`,
    );
    await failedOnce;
    assert.deepEqual(records.map((record) => record.type), ["a", "b", "c"]);
    assert.equal(failure()?.message, "the Pi RPC process ended (exit code 0)");
    assert.equal(failure()?.detail, "the Pi RPC process ended (exit code 0): a crash dump", "the child's output reaches the server log only");
    assert.equal(rpc.failure, "the Pi RPC process ended (exit code 0)");
    assert.equal(rpc.failureWithOutput, "the Pi RPC process ended (exit code 0): a crash dump");
    assert.equal(typeof rpc.pid, "number");
    // Failed closed: nothing is sent to it any more.
    await assert.rejects(rpc.command("get_state"), /the Pi RPC process ended/);
  });

  test("a record that is not JSON fails it at once, and what follows is not read as conversation", async () => {
    const { rpc, records, failure, failedOnce } = await child(
      "garbage",
      `process.stdout.write('this is a stack trace\\n{"type":"after"}\\n'); setInterval(() => {}, 1000);`,
    );
    await failedOnce;
    assert.match(failure()!.message, /^the Pi RPC process sent a record that is not JSON: /);
    assert.deepEqual(records, []);
    await rpc.stop();
  });

  test("a command answered with an error rejects with it; an unanswered one times out and fails the process", async () => {
    const { rpc, failure, failedOnce } = await child(
      "answers",
      `import { createInterface } from "node:readline";
       createInterface({ input: process.stdin }).on("line", (line) => {
         const { id, type } = JSON.parse(line);
         if (type === "refuse") process.stdout.write(JSON.stringify({ type: "response", id, command: type, success: false, error: "no such model" }) + "\\n");
         if (type === "bare") process.stdout.write(JSON.stringify({ type: "response", id, command: type, success: false }) + "\\n");
       });`,
      { commandTimeoutMs: 200 },
    );
    await assert.rejects(rpc.command("refuse"), /^Error: no such model$/);
    await assert.rejects(rpc.command("bare"), /the bare command failed/);
    await assert.rejects(rpc.command("silence"), /the silence command timed out/);
    await failedOnce;
    assert.equal(failure()?.message, "the Pi RPC process did not answer the silence command within 200 ms");
    await rpc.stop();
  });

  test("a command whose timeout is suspended waits for its answer; resumed, it times out again", async () => {
    const { rpc } = await child("suspended", `setInterval(() => {}, 1000);`, { commandTimeoutMs: 100 });
    const waiting = rpc.command("prompt");
    rpc.suspendCommandTimeout("prompt");
    rpc.suspendCommandTimeout("prompt");
    await new Promise((resolve) => setTimeout(resolve, 250));
    rpc.resumeCommandTimeout("prompt");
    await assert.rejects(waiting, /the prompt command timed out/);
    await rpc.stop();
  });

  test("a child that ignores SIGTERM is killed after the grace period; stopping twice is one stop", { skip: process.platform === "win32" }, async () => {
    const { rpc } = await child("stubborn", `process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); process.stdout.write('{"type":"ready"}\\n');`, {
      shutdownGraceMs: 100,
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const started = Date.now();
    await Promise.all([rpc.stop(), rpc.stop()]);
    assert.ok(Date.now() - started >= 90, "it was given its grace period");
    await assert.rejects(rpc.command("get_state"), /shutting down/);
    await rpc.stop();
  });
});

describe("the agent's label", () => {
  const script = async (name: string, body: string) => {
    const file = path.join(dir, name);
    await writeFile(file, `#!/bin/sh\n${body}\n`);
    await chmod(file, 0o755);
    return file;
  };
  const posix = { skip: process.platform === "win32" };

  test("the version is the last line's, startup noise before it ignored", posix, async () => {
    assert.equal(await probeAgentLabel(await script("little-coder", 'echo "loading plugins..."; echo "little-coder v0.83.0"'), dir), "little-coder 0.83.0");
  });

  test("a last line with no version is kept, shortened; a silent or missing executable is its name alone", posix, async () => {
    assert.equal(await probeAgentLabel(await script("odd", `echo "${"x".repeat(60)}"`), dir), `odd ${"x".repeat(40)}`);
    assert.equal(await probeAgentLabel(await script("silent", "exit 0"), dir), "silent");
    assert.equal(await probeAgentLabel(path.join(dir, "no-such-agent"), dir), "no-such-agent");
  });

  test("an executable that does not answer in time is its name alone", posix, async () => {
    assert.equal(await probeAgentLabel(await script("hung", "sleep 5"), dir, 100), "hung");
  });
});
