/** Several sandboxed commands at once under the real MXC on Windows (`MXC_EXEC`), in a real server, which goes on serving files. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const real = process.platform === "win32" && process.env.MXC_EXEC;
const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const COMMANDS = 5;

// openlore: scenario=FilesAreReadWhateverTheCommandsRunning spec=sandbox-runner-bash
test("FilesAreReadWhateverTheCommandsRunning: five commands run together under MXC, and the server serves a file meanwhile", { skip: real ? false : "needs MXC_EXEC on Windows", timeout: 300_000 }, async () => {
  const root = await realpath(await makeWorkspace({ "README.md": "# Served\n" }));
  const server = await startServer(
    root,
    {
      extensionPaths: [fileURLToPath(new URL("./fixtures/parallel-commands-extension.mjs", import.meta.url))],
      noExtensions: false,
      sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "mxc", bashShell: POWERSHELL },
    },
    // As a first run from source finds it: with everything still to compile.
    { env: { UV_THREADPOOL_SIZE: undefined, TSX_DISABLE_CACHE: "1" } },
  );
  const started = () => Array.from({ length: COMMANDS }, (_, index) => existsSync(path.join(root, `started-${index}`))).filter(Boolean).length;
  try {
    const client = connect(server.wsUrl());
    await client.waitFor("hello");
    // Each says it runs, then waits, silent, for `go`.
    const commands = Array.from({ length: COMMANDS }, (_, index) => `Set-Content started-${index} x; while (-not (Test-Path go)) { Start-Sleep -Milliseconds 200 }`);
    client.send({ type: "prompt", text: `/together ${JSON.stringify(commands)}` });
    // Long: a PowerShell that starts in half a second takes ten on a machine whose processors are all busy.
    // Without room in the pool, the last ones never start, however long the wait.
    const deadline = Date.now() + 150_000;
    while (started() < COMMANDS && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(started(), COMMANDS, `all of them run together\n${server.log()}`);
    const served = await fetch(`${server.base}/files/download?path=README.md`, { headers: server.authHeaders, signal: AbortSignal.timeout(10_000) });
    assert.equal(served.status, 200);
    assert.match(await served.text(), /# Served/);
    await writeFile(path.join(root, "go"), "");
    client.close();
  } finally {
    await server.stop();
  }
});
