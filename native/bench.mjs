/**
 * The native program against the npm package on Node, doing the same work on the same machine.
 *
 *   node native/bench.mjs [--rounds 3] [--turns 40] --node cli/dist/pi-outpost.mjs --native <program>
 *
 * Each round starts one, then the other, with an empty home, a project of one document and a local
 * server standing in for the model: every turn reads the document, then streams an answer of 300
 * pieces. No key and no network are needed. Prints the median of each measure, and every round.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { rounds: { type: "string", default: "3" }, turns: { type: "string", default: "40" }, node: { type: "string" }, native: { type: "string" } } });
if (!values.node || !values.native) throw new Error("--node <pi-outpost.mjs> and --native <program> are both needed");
const turns = Number(values.turns);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const within = (promise, ms, what) => Promise.race([promise, wait(ms).then(() => Promise.reject(new Error(`${what} took more than ${ms} ms`)))]);

/** Resident memory in MB and processor time in ms of one process. */
function sample(pid) {
  if (process.platform === "win32") {
    const script = `$p = Get-Process -Id ${pid}; "$($p.WorkingSet64) $($p.TotalProcessorTime.TotalMilliseconds.ToString([cultureinfo]::InvariantCulture))"`;
    const [bytes, cpu] = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim().split(" ").map(Number);
    return { memory: bytes / 2 ** 20, cpu };
  }
  if (process.platform === "darwin") {
    const [rss, time] = execFileSync("ps", ["-o", "rss=,time=", "-p", String(pid)], { encoding: "utf8" }).trim().split(/\s+/);
    const cpu = time.split(":").reduce((total, part) => total * 60 + Number(part), 0) * 1000;
    return { memory: Number(rss) / 1024, cpu };
  }
  const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
  const rss = /^VmRSS:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1];
  return { memory: Number(rss) / 1024, cpu: (Number(fields[11]) + Number(fields[12])) * 10 };
}

/** A model that asks to read the document, then answers in 300 pieces of Markdown. */
async function standInModel() {
  const text = "Here is a paragraph with **bold**, `code` and a [link](https://example.com), long enough to matter. ";
  const seen = { reads: 0 };
  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    if (request.method !== "POST") return response.writeHead(404).end();
    const { messages } = JSON.parse(body);
    const last = messages.at(-1);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta, finish_reason = null) =>
      response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "s", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    if (last.role === "user") {
      send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${messages.length}`, type: "function", function: { name: "read", arguments: JSON.stringify({ path: "doc.md" }) } }] });
      send({}, "tool_calls");
    } else {
      if (JSON.stringify(last.content).includes("real document")) seen.reads++;
      for (let i = 0; i < 60; i++) {
        for (let j = 0; j < 5; j++) send({ content: text.slice(j * 20, (j + 1) * 20) });
        await wait(2);
      }
      send({}, "stop");
    }
    response.end("data: [DONE]\n\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}

async function freePort() {
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function measure(command, args) {
  const home = mkdtempSync(path.join(os.tmpdir(), "pi-bench-"));
  const project = path.join(home, "project");
  const agentDir = path.join(home, "agent");
  mkdirSync(project);
  mkdirSync(agentDir);
  const model = await standInModel();
  const port = await freePort();
  writeFileSync(path.join(project, "doc.md"), `# Title\n${"Some text of a real document, line by line.\n".repeat(400)}`);
  writeFileSync(path.join(agentDir, "models.json"), JSON.stringify({ providers: { s: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: [{ id: "s", contextWindow: 2_000_000, maxTokens: 4096 }] } } }));
  writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "s", defaultModel: "s" }));
  const config = path.join(home, "config.json");
  writeFileSync(config, JSON.stringify({ cwd: project, agentDir, sandbox: { root: project, allowWrite: true, allowBash: false }, terminal: { enabled: false }, server: { port, host: "127.0.0.1", token: "bench" } }));

  const started = performance.now();
  const child = spawn(command, [...args, "--config", config], { cwd: project, env: { ...process.env, HOME: home, USERPROFILE: home, PI_OFFLINE: "1" } });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (log += data));
  try {
    for (;;) {
      if (await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false)) break;
      if (child.exitCode !== null || performance.now() - started > 30_000) throw new Error("the server did not start");
      await wait(5);
    }
    const ready = performance.now() - started;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=bench`);
    let awaited;
    socket.onmessage = ({ data }) => {
      if (JSON.parse(data).type === awaited?.type) awaited.resolve();
    };
    const next = (type) => within(new Promise((resolve) => (awaited = { type, resolve })), 30_000, type);
    await next("hello");
    await wait(3000);
    const idle = sample(child.pid);
    for (let i = 0; i < turns; i++) {
      const done = next("agent_end");
      socket.send(JSON.stringify({ type: "prompt", text: `question ${i}` }));
      await done;
    }
    const end = sample(child.pid);
    if (model.seen.reads !== turns) throw new Error(`the document was read ${model.seen.reads} times, not ${turns}`);
    return { "ready (ms)": ready, "memory at rest (MB)": idle.memory, "CPU per prompt (ms)": (end.cpu - idle.cpu) / turns, [`memory after ${turns} prompts (MB)`]: end.memory };
  } catch (error) {
    throw new Error(`${error.message}\n${log}`);
  } finally {
    const gone = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await gone;
    model.server.closeAllConnections();
    model.server.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const programs = { Node: [process.execPath, [path.resolve(values.node)]], native: [path.resolve(values.native), []] };
const results = { Node: [], native: [] };
for (let round = 0; round < Number(values.rounds); round++) {
  for (const [name, [command, args]] of Object.entries(programs)) results[name].push(await measure(command, args));
}
const median = (numbers) => numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
console.log(`${os.type()} ${os.release()} ${os.arch()}, ${os.cpus()[0]?.model.trim()}, Node ${process.versions.node}, ${values.rounds} rounds of ${turns} prompts`);
for (const measureName of Object.keys(results.Node[0])) {
  const [node, native] = ["Node", "native"].map((name) => results[name].map((r) => Math.round(r[measureName])));
  const [a, b] = [median([...node]), median([...native])];
  console.log(`${measureName.padEnd(32)} Node ${String(a).padStart(5)}   native ${String(b).padStart(5)}   ${(a / b).toFixed(1)}x   [${node}] [${native}]`);
}
