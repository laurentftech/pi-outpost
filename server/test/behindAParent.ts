/**
 * One confined command behind a parent proxy that asks for a password, whatever the runner: each
 * runner's real suite runs it. The parent and the names are stand-ins; the runner, the egress proxy
 * and curl are real.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import { parentProxiesFrom, startEgressProxy, type EgressProxy } from "../src/egressProxy.ts";

const PASSWORD = "s3cr3t";
const ACCOUNT = `Basic ${Buffer.from(`corp:${PASSWORD}`).toString("base64")}`;

function posixCommand(parentPort: number): string {
  return [
    "curl -sS -m 20 http://registry.example/index; echo",
    "curl -sS -m 20 -p http://registry.example/tunnelled; echo",
    "env",
    "curl -s -m 20 -o /dev/null http://trap.example/",
    "curl -s -m 20 -o /dev/null http://unlisted.example/",
    `curl -s -m 5 --noproxy '*' http://127.0.0.1:${parentPort}/around; echo "around=$?"`,
  ].join("\n");
}

function powerShellCommand(parentPort: number): string {
  return [
    "curl.exe -sS -m 20 http://registry.example/index",
    "curl.exe -sS -m 20 -p http://registry.example/tunnelled",
    "Get-ChildItem Env: | ForEach-Object { $_.Name + '=' + $_.Value }",
    "curl.exe -s -m 20 -o NUL http://trap.example/",
    "curl.exe -s -m 20 -o NUL http://unlisted.example/",
    `curl.exe -s -m 5 --noproxy '*' http://127.0.0.1:${parentPort}/around; 'around=' + $LASTEXITCODE`,
  ].join("; ");
}

/** Runs it with `run`, the suite's own way to run a confined command, and checks what each side saw. */
export async function assertConfinedBehindAParent(run: (command: string, proxy: EgressProxy) => Promise<{ output: string }>, shell: "posix" | "powershell" = "posix"): Promise<void> {
  const asked: string[] = [];
  const sockets = new Set<Socket>();
  const parent = createServer((req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers["proxy-authorization"]}`);
    res.end("via-parent");
  });
  parent.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
  });
  parent.on("connect", (req, socket) => {
    asked.push(`CONNECT ${req.url} ${req.headers["proxy-authorization"]}`);
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    socket.once("data", () => socket.end("HTTP/1.1 200 OK\r\nContent-Length: 12\r\nConnection: close\r\n\r\nvia-a-tunnel"));
  });
  await new Promise<void>((resolve) => parent.listen(0, "127.0.0.1", resolve));
  const { port } = parent.address() as { port: number };
  // In the server's own environment too, as it would be: none of it may reach the command.
  const names = ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"] as const;
  const saved = names.map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, { HTTPS_PROXY: `http://corp:${PASSWORD}@127.0.0.1:${port}`, HTTP_PROXY: `http://corp:${PASSWORD}@127.0.0.1:${port}`, NO_PROXY: "trap.example" });
  const refused: string[] = [];
  let proxy: EgressProxy | undefined;
  try {
    proxy = await startEgressProxy({
      allowedHosts: ["registry.example", "trap.example"],
      onRefused: (line) => refused.push(line),
      parent: parentProxiesFrom(process.env),
      // Dialed directly (NO_PROXY), and its DNS leads to this machine.
      lookup: async () => [{ address: "127.0.0.1" }],
    });
    const { output } = await run(shell === "powershell" ? powerShellCommand(port) : posixCommand(port), proxy);
    assert.match(output, /via-parent/, output);
    assert.match(output, /via-a-tunnel/, output);
    assert.deepEqual(asked, [`GET http://registry.example/index ${ACCOUNT}`, `CONNECT registry.example:80 ${ACCOUNT}`], "the parent was asked for the listed host alone, with its account");
    assert.match(output, /^HTTPS?_PROXY=http/im, `the command's environment was not printed: ${output}`);
    for (const text of [output, ...refused]) assert.ok(!text.includes(PASSWORD) && !text.includes(ACCOUNT.slice(6)), "the password was seen");
    assert.match(output, /around=(?!0\b)\d+/, `the parent was reached around the proxy: ${output}`);
    assert.match(output, /\[pi-outpost\] network refused: unlisted\.example — not in sandbox\.allowedHosts\./, output);
    assert.match(output, /\[pi-outpost\] network refused: trap\.example leads only to a loopback address.*list the address itself in sandbox\.allowedHosts/, output);
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await proxy?.close();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => parent.close(resolve));
  }
}
