import assert from "node:assert/strict";
import { test } from "node:test";
import { bunPtySpawn, bunTerminal, type BunSpawner } from "../src/bunPty.ts";

type Options = Parameters<BunSpawner["spawn"]>[1];

/** A Bun whose terminal says what the test makes it say. The real one: terminalWire.test.mjs, on the native program. */
function fakeBun() {
  const calls: string[] = [];
  let options!: Options;
  const terminal = {
    write: (data: string) => calls.push(`write ${data}`),
    resize: (cols: number, rows: number) => void calls.push(`resize ${cols}x${rows}`),
    close: () => void calls.push("close"),
  };
  const child = { pid: 42, terminal, kill: (signal?: string) => void calls.push(`kill ${signal}`) };
  const bun: BunSpawner = { spawn: (_command, given) => ((options = given), child) };
  const pty = bunPtySpawn(bun, "/bin/bash", ["-l"], { name: "xterm-256color", cols: 80, rows: 24, cwd: "/work", env: { KEPT: "1", REMOVED: undefined } });
  const heard: string[] = [];
  pty.onData((data) => heard.push(data));
  pty.onExit(({ exitCode }) => heard.push(`exit ${exitCode}`));
  return { pty, calls, heard, options, say: (bytes: Uint8Array) => options.terminal.data(terminal, bytes), exits: (code: number | null) => options.onExit(child, code, null) };
}

test("Bun's terminal is used on Linux and macOS, never on Windows nor under Node", () => {
  const Bun = { Terminal: class {}, spawn: () => {} };
  assert.equal(bunTerminal({ Bun }, "linux"), Bun);
  assert.equal(bunTerminal({ Bun }, "darwin"), Bun);
  assert.equal(bunTerminal({ Bun }, "win32"), undefined);
  assert.equal(bunTerminal({}, "linux"), undefined);
});

test("a character cut between two reads arrives whole, and a removed variable is not passed on", () => {
  const { say, heard, options } = fakeBun();
  const bytes = new TextEncoder().encode("é");
  say(bytes.slice(0, 1));
  say(bytes.slice(1));
  assert.deepEqual(heard, ["é"]);
  assert.deepEqual(options.env, { KEPT: "1", PWD: "/work", TERM: "xterm-256color" });
});

test("the exit is told once, after the last output, even when the process ends first", async () => {
  const { say, heard, exits, options, calls } = fakeBun();
  exits(7);
  say(new TextEncoder().encode("last"));
  options.terminal.exit();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(heard, ["last", "exit 7"]);
  assert.deepEqual(calls, ["close"]);
});

test("a job that keeps the terminal open does not hold the exit back; a signal is told as 0", async () => {
  const { heard, exits, pty, calls } = fakeBun();
  pty.kill();
  exits(null);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(heard, ["exit 0"]);
  pty.write("late");
  pty.kill();
  assert.deepEqual(calls, ["kill SIGHUP", "close"]);
});
