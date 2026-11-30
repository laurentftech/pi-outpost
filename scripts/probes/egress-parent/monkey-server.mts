/**
 * The real server and a real runner, behind a parent proxy that misbehaves while commands, questions
 * and settings are in flight. No model: a test provider runs the workspace's ./next.sh.
 *   SEATBELT_EXEC=/usr/bin/sandbox-exec npx tsx scripts/probes/egress-parent/monkey-server.mts
 */
import { writeFile, realpath } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "../../../server/test/harness.mjs";

const RUNNER = process.env.SEATBELT_EXEC ?? process.env.LANDSTRIP_BIN;
if (!RUNNER) throw new Error("SEATBELT_EXEC or LANDSTRIP_BIN names the runner");
const PROVIDER = fileURLToPath(new URL("../../../server/test/fixtures/bash-call-provider.mjs", import.meta.url));
const MODEL = { provider: "bash-call-test", id: "bash-call-test" };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const results: Array<[string, boolean, string]> = [];
const check = (name: string, ok: boolean, detail = "") => {
  results.push([name, ok, detail]);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     ${detail}`}`);
};

const open = new Set<Socket>();
let asked: string[] = [];
let behave: (socket: Socket, request: string) => void = () => {};
let parent: Server;
let port = 0;
const startParent = async () => {
  parent = createServer((socket) => {
    open.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => open.delete(socket));
    socket.once("data", (data) => {
      const line = data.toString("latin1").split("\r\n")[0];
      asked.push(line);
      behave(socket, line);
    });
  });
  await new Promise<void>((resolve, reject) => parent.once("error", reject).listen(port, "127.0.0.1", resolve));
  port = (parent.address() as { port: number }).port;
};
const killParent = async () => {
  const closed = new Promise((resolve) => parent.close(resolve));
  for (const socket of open) socket.destroy();
  await closed;
};
const serve = (socket: Socket) => socket.end("HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nserved");
await startParent();

const root = await realpath(await makeWorkspace());
const proxyUrl = `http://corp:s3cr3t@127.0.0.1:${port}`;
const server = await startServer(
  root,
  { sandbox: { root, allowWrite: true, allowBash: true, bashRunner: RUNNER, allowedHosts: ["listed.example"] }, extensionPaths: [PROVIDER], allowedModels: [MODEL] },
  { env: { BASH_CALL_COMMANDS: JSON.stringify(["sh ./next.sh"]), HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: "localhost,127.0.0.1" } },
);
let client = connect(server.wsUrl());
const ready = async () => {
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed", 10_000);
};
/** What the client receives from now on: waitFor alone also finds older messages. */
const since = () => {
  const from = client.received.length;
  return async (wanted: (message: any) => boolean, ms = 45_000): Promise<any> => {
    const deadline = Date.now() + ms;
    for (;;) {
      const found = client.received.slice(from).find(wanted);
      if (found) return found;
      if (Date.now() > deadline) return undefined;
      await sleep(50);
    }
  };
};
const prompt = async (script: string) => {
  await writeFile(path.join(root, "next.sh"), script);
  asked = [];
  const next = since();
  client.send({ type: "prompt", text: "Go." });
  return next;
};
const until = async (condition: () => boolean, ms = 15_000) => {
  const deadline = Date.now() + ms;
  while (!condition() && Date.now() < deadline) await sleep(50);
  return condition();
};
const health = async () => (await fetch(`${new URL(server.wsUrl().replace(/^ws/, "http")).origin}/health`).then((r) => r.ok, () => false)) as boolean;
const curl = (url: string, more = "") => `curl -sS -m 25 ${more} ${url}; echo "exit=$?"`;
const FETCH = curl("http://listed.example/x");
const answerOf = (end: any) => String(end?.text ?? "(no tool_end)");

/** After each scenario: alive, and an ordinary command works. */
async function recovers(after: string) {
  behave = serve;
  const next = await prompt(FETCH);
  const text = answerOf(await next((m) => m.type === "tool_end"));
  await next((m) => m.type === "agent_end");
  check(`${after}: the server is healthy and the next command works`, (await health()) && /served/.test(text) && /exit=0/.test(text), text);
}

try {
  await ready();
  await recovers("to begin with");

  // 1. The parent dies in the middle of an answer.
  behave = (socket) => socket.write("HTTP/1.1 200 OK\r\nContent-Length: 100000\r\n\r\npart");
  let next = await prompt(FETCH);
  await until(() => asked.length > 0);
  await sleep(300);
  await killParent();
  let end = await next((m) => m.type === "tool_end", 10_000);
  check("parent killed mid-answer: the command ends at once, with curl's own error", /exit=(?!0\b)\d+/.test(answerOf(end)), answerOf(end));
  await next((m) => m.type === "agent_end");
  // 2. Still gone: said as the parent's, not as a missing entry.
  next = await prompt(`${FETCH}; ${curl("http://listed.example/", "-p")}`);
  end = await next((m) => m.type === "tool_end");
  await next((m) => m.type === "agent_end");
  const gone = answerOf(end);
  check("parent gone: the note names it, without its account", /parent proxy 127\.0\.0\.1:\d+ could not be reached/.test(gone) && !/s3cr3t|not in sandbox/.test(gone), gone);
  await startParent();
  await recovers("parent back");

  // 3. The turn is stopped, twice, while the parent says nothing: plain and tunnel.
  for (const [kind, more] of [["a plain request", ""], ["a tunnel", "-p"]] as const) {
    behave = () => {};
    next = await prompt(curl("http://listed.example/", more));
    await until(() => asked.length > 0);
    client.send({ type: "abort" });
    client.send({ type: "abort" });
    const ended = await next((m) => m.type === "agent_end", 10_000);
    check(`stopped during ${kind} the parent never answers: the turn ends`, ended !== undefined);
    check(`stopped during ${kind}: its connection to the parent is closed`, await until(() => open.size === 0, 5000), `${open.size} still open after 5 s`);
    await recovers(`stopped during ${kind}`);
  }

  // 4. A question is left open, the parent goes, and the user says yes — twice.
  behave = serve;
  next = await prompt(curl("http://unlisted.example/"));
  let question = await next((m) => m.type === "sandbox_grant_request");
  check("an unlisted host is asked about, and the parent not told", question !== undefined && asked.length === 0, JSON.stringify(asked));
  await killParent();
  if (question) for (const decision of ["once", "refuse"]) client.send({ type: "sandbox_grant_response", id: question.request.id, decision });
  end = await next((m) => m.type === "tool_end");
  await next((m) => m.type === "agent_end");
  const answered = answerOf(end);
  check("allowed once the parent was gone: both are said", /the user allowed unlisted\.example/.test(answered) && /parent proxy .* could not be reached for unlisted\.example/.test(answered), answered);
  await startParent();
  await recovers("question answered late");

  // 5. Allowed by name, and it is this machine: the answer does not open it.
  next = await prompt(curl(`http://localhost:${port}/`));
  question = await next((m) => m.type === "sandbox_grant_request" || m.type === "tool_end");
  if (question?.type === "sandbox_grant_request") {
    client.send({ type: "sandbox_grant_response", id: question.request.id, decision: "session" });
    end = await next((m) => m.type === "tool_end");
  } else end = question;
  await next((m) => m.type === "agent_end");
  check("localhost, whatever the user answers: not reached, and the cause said", asked.length === 0 && /localhost (leads only to a loopback address|is never granted)/.test(answerOf(end)), answerOf(end));
  await recovers("localhost");

  // 6. A question left open by a client that leaves; a new one finds the server as it was.
  next = await prompt(curl("http://left.example/"));
  const left = await next((m) => m.type === "sandbox_grant_request");
  check("the client leaves on a question: it was asked", left?.request.grant.hosts[0] === "left.example", JSON.stringify(left));
  client.close();
  await sleep(500);
  client = connect(server.wsUrl());
  next = since();
  await client.waitFor("hello", 30_000);
  client.send({ type: "abort" });
  check("the client left on a question, another stops the turn", (await until(() => asked.length === 0)) && (await next((m) => m.type === "agent_end" || m.type === "sandbox_grant_resolved", 10_000)) !== undefined);
  await ready();
  await recovers("client gone on a question");

  // 7. The sandbox's settings are applied, three times, with a tunnel open.
  behave = (socket, line) => (line.startsWith("CONNECT") ? void socket.write("HTTP/1.1 200 OK\r\n\r\n") : serve(socket));
  next = await prompt(curl("http://listed.example/", "-p"));
  await until(() => asked.length > 0);
  for (const allowWrite of [false, true, true]) client.send({ type: "update_config", sandbox: { root, allowWrite, allowBash: true } });
  const told = await next((m) => m.type === "error" || m.type === "config_updated" || m.type === "session_replaced" || m.type === "agent_end", 30_000);
  check("settings applied during a tunnel: answered", told !== undefined);
  console.log(`     first answer: ${told?.type} ${String(told?.message ?? "").slice(0, 160)}`);
  client.send({ type: "abort" });
  await next((m) => m.type === "agent_end", 10_000);
  await sleep(1500);
  check("settings applied during a tunnel: nothing left open at the parent", await until(() => open.size === 0, 35_000), `${open.size} open`);
  client.close();
  client = connect(server.wsUrl());
  await ready();
  await recovers("settings applied");

  const said = server.log() + JSON.stringify(client.received);
  check("the password was never said", !said.includes("s3cr3t") && !said.includes(Buffer.from("corp:s3cr3t").toString("base64")));
  check("no uncaught error in the server's log", !/uncaught|Unhandled|ERR_HTTP|ERR_INVALID_CHAR|MaxListeners/i.test(server.log()), server.log().slice(-600));
} finally {
  client.close();
  await server.stop();
  await killParent().catch(() => {});
}
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length === 0 ? 0 : 1);
