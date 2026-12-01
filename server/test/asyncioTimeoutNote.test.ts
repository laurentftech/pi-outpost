/**
 * A command that may run Python and reaches its limit, under MXC on Windows where asyncio cannot
 * start (#630): its output says asyncio may be why. The SDK is faked, so that this runs on every
 * platform; the hang itself, and the check the note gives, are `confinedLoopbackMxc.test.ts`'s.
 */
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { ASYNCIO_CHECK, confinedBashOperations, mayRunPython, type ConfinedBashOptions } from "../src/confinedBash.ts";
import type { MxcSdk } from "../src/mxcSdk.ts";

const ROOT = "C:\\work\\app";
const NOTE = /\[pi-outpost\] If this command uses Python's asyncio/;
const proxy = { url: "http://127.0.0.1:3999", watchRefusals: () => () => {}, close: async () => {} };

/** Starts a process that says nothing until it is killed — or that ends by itself, or never starts. */
function fakeSdk(behaviour: "hangs" | "ends" | "never starts"): MxcSdk {
  return {
    async spawn() {
      if (behaviour === "never starts") return new Promise(() => {});
      const standardOutput = new PassThrough();
      const standardError = new PassThrough();
      let exit!: () => void;
      const exited = new Promise<void>((resolve) => (exit = resolve));
      const end = () => {
        standardOutput.end();
        standardError.end();
        exit();
      };
      if (behaviour === "ends") setImmediate(end);
      return { id: 1, standardOutput, standardError, outputMetadata: undefined, wait: () => exited.then(() => ({ exitCode: 1, timedOut: false })), kill: end };
    },
    spawnWithPty: async () => assert.fail("no pty here"),
    probe: () => ({}),
    spawnJson: async () => assert.fail("no document here"),
  };
}

async function run(command: string, overrides: Partial<ConfinedBashOptions> = {}, { behaviour = "hangs" as Parameters<typeof fakeSdk>[0], timeout = 0.3 as number | "none given", signal = undefined as AbortSignal | undefined } = {}) {
  const ops = confinedBashOperations({
    runner: "C:\\mxc\\wxc-exec.exe",
    platform: "win32",
    shell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    root: ROOT,
    allowWrite: true,
    agentDir: "C:\\Users\\me\\.pi\\agent",
    check: async () => ({ ok: true as const }),
    mxcSdk: async () => ({ sdk: fakeSdk(behaviour) }),
    ...overrides,
  });
  let output = "";
  const error = await ops.exec(command, ROOT, { onData: (data) => void (output += data.toString()), timeout: timeout === "none given" ? undefined : timeout, signal }).then(
    () => undefined,
    (thrown: Error) => thrown.message,
  );
  return { output, error };
}

describe("a command that may run Python reaches its limit under MXC on Windows", () => {
  // openlore: scenario=ATimedOutPythonCommandNamesAsyncio spec=sandbox-runner-bash
  test("ATimedOutPythonCommandNamesAsyncio: the note says asyncio may be why, what closes the loopback, and how to check", async () => {
    const listed = await run("uv run pytest -q", { networkProxy: proxy, allowedHosts: [] });
    assert.equal(listed.error, "timeout:0.3");
    assert.match(listed.output, NOTE);
    assert.match(listed.output, /that may be why it did not end: in this sandbox sandbox\.allowedHosts is set/);
    assert.ok(listed.output.includes(`To check, run: ${ASYNCIO_CHECK} — if it prints ok, the cause is elsewhere.`), listed.output);
    assert.equal(listed.output.match(new RegExp(NOTE, "g"))?.length, 1, "said once");

    const closed = await run("python app.py", { hostLoopback: false });
    assert.match(closed.output, /in this sandbox sandbox\.hostLoopback is false/);
  });

  test("under the default limit it comes first, and the limit's own note still ends the output", async () => {
    const { output, error } = await run("python server.py", { networkProxy: proxy, allowedHosts: [], defaultTimeout: 0.3 }, { timeout: "none given" });
    assert.equal(error, "timeout:0.3");
    assert.match(output, /If this command uses Python's asyncio[\s\S]*It was stopped after 0\.3 seconds[^\n]*\n$/);
  });

  // openlore: scenario=OtherTimeoutsDoNotNameAsyncio spec=sandbox-runner-bash
  test("OtherTimeoutsDoNotNameAsyncio: an open loopback, another runner, no Python, a command that ended, was stopped or never started", async () => {
    const listed = { networkProxy: proxy, allowedHosts: [] };
    const open = await run("python app.py");
    assert.equal(open.error, "timeout:0.3");
    assert.doesNotMatch(open.output, NOTE, "the loopback is open");
    assert.doesNotMatch((await run("npm test", listed)).output, NOTE, "no Python");
    const ended = await run("python app.py", listed, { behaviour: "ends" });
    assert.equal(ended.error, undefined);
    assert.doesNotMatch(ended.output, NOTE, "it ended by itself, whatever its status");
    const late = await run("python app.py", listed, { behaviour: "never starts" });
    assert.match(late.error ?? "", /^timeout:0\.3: MXC did not start the process/);
    assert.doesNotMatch(late.output, NOTE, "Windows never started it: no Python ran");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const stopped = await run("python app.py", listed, { timeout: 30, signal: controller.signal });
    assert.equal(stopped.error, "aborted");
    assert.doesNotMatch(stopped.output, NOTE, "the user stopped it");
  });

  test("a command looks like Python by its interpreter, a tool that starts one, or a script", () => {
    for (const command of [
      "python -m app", "python3.13 -c 1", "PYTHON.EXE x", ".venv\\Scripts\\python.exe -m pytest", ".\\.venv\\Scripts\\pytest.exe", "& 'C:\\Program Files\\Python\\python.exe' x", "py -3 x",
      "cd api; pytest -q", "uv run pytest", "uv --directory api run app", "uvx ruff check", "poetry run serve", "uvicorn app:main", ".\\serve.py", "cd a && tox",
    ]) assert.equal(mayRunPython(command), true, command);
    for (const command of [
      "npm test", "git status", "uv sync", "uv pip install x", "uv sync; npm run build", "cargo run", "Copy-Item a b", "Get-Content python-notes.md", "node happy.js", "Get-ChildItem *.pyc", "my-pytest-report",
    ]) assert.equal(mayRunPython(command), false, command);
  });

  test("a long command is judged at once", () => {
    const started = Date.now();
    mayRunPython(`${"uv ".repeat(5_000)}x`);
    assert.ok(Date.now() - started < 1_000, `${Date.now() - started} ms`);
  });
});
