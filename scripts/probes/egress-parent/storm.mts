/**
 * The egress proxy against a hostile parent and clients that leave at any moment; then closed in the
 * middle of it. Exits 1 when something is left open, unhandled, or says the password.
 *   npx tsx scripts/probes/egress-parent/storm.mts [connections] [seed]
 */
import { createServer, connect, type Socket } from "node:net";
import { parentProxiesFrom, startEgressProxy } from "../../../server/src/egressProxy.ts";

const total = Number(process.argv[2] ?? 1500);
let state = Number(process.argv[3] ?? Date.now() % 1e9);
console.log(`connections ${total}, seed ${state}`);
/** Repeatable: the seed gives the same run. */
const random = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const problems: string[] = [];
process.on("uncaughtException", (error) => problems.push(`uncaught: ${error.stack}`));
process.on("unhandledRejection", (error) => problems.push(`unhandled: ${(error as Error)?.stack ?? error}`));
process.on("warning", (warning) => problems.push(`warning: ${warning.message}`));

const body = "x".repeat(200_000);
const behaviours: Array<[string, (socket: Socket) => void]> = Object.entries({
  mute: () => {},
  closes: (s) => s.end(),
  resets: (s) => s.resetAndDestroy(),
  garbage: (s) => s.write("\u0000\u0001 not http at all\r\n\r\n"),
  endless: (s) => s.write(`HTTP/1.1 200 OK\r\n${"X-A: b\r\n".repeat(20_000)}`),
  half: (s) => s.write("HTTP/1.1 200 O", () => setTimeout(() => s.destroy(), 20)),
  auth: (s) => s.end('HTTP/1.1 407 Nope\r\nProxy-Authenticate: NTLM\r\nContent-Length: 0\r\n\r\n'),
  refuses: (s) => s.end("HTTP/1.1 403 ‮evil<b>\r\nContent-Length: 0\r\n\r\n"),
  cut: (s) => s.write(`HTTP/1.1 200 OK\r\nContent-Length: 999999\r\n\r\n${body}`, () => setTimeout(() => s.destroy(), 10)),
  // Answers Node may read and yet refuse to write: relaying one must not throw.
  zero: (s) => s.end("HTTP/1.1 000 Zero\r\nContent-Length: 0\r\n\r\n"),
  low: (s) => s.end("HTTP/1.1 099 Low\r\nContent-Length: 0\r\n\r\n"),
  high: (s) => s.end("HTTP/1.1 999 High\r\nContent-Length: 0\r\n\r\n"),
  control: (s) => s.end("HTTP/1.1 200 a\u0001\u007fb\r\nX-A: c\u0001\u007fd\r\nContent-Length: 0\r\n\r\n"),
  upgrade: (s) => s.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\nafter"),
  both: (s) => s.end("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n"),
  large: (s) => s.end(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`),
} satisfies Record<string, (socket: Socket) => void>);
const atParent = new Set<Socket>();
const parent = createServer((socket) => {
  atParent.add(socket);
  socket.on("error", () => {});
  socket.on("close", () => atParent.delete(socket));
  socket.once("data", (data) => {
    const named = /h-([a-z]+)\.example/.exec(data.toString("latin1"))?.[1];
    // Compared with the names known here: what was received never picks what is called.
    for (const [name, behave] of behaviours) if (name === (named ?? "closes")) behave(socket);
  });
});
await new Promise<void>((resolve) => parent.listen(0, "127.0.0.1", resolve));
const port = (parent.address() as { port: number }).port;

const said: string[] = [];
const counts: Record<string, number> = {};
const start = () =>
  startEgressProxy({
    allowedHosts: ["*.example"],
    onRefused: (line) => said.push(line),
    parent: parentProxiesFrom({ HTTPS_PROXY: `http://corp:s3cr3t@127.0.0.1:${port}`, NO_PROXY: "direct.example" }),
    // Direct hosts: silent, refused, slow to resolve, failing to resolve.
    lookup: async () => {
      await sleep(random() * 40);
      const answer = pick([["10.255.255.1"], ["127.0.0.1"], ["10.255.255.1", "169.254.169.254"], undefined]);
      if (!answer) throw Object.assign(new Error("no such name"), { code: "ENOTFOUND" });
      return answer.map((address) => ({ address }));
    },
    ask: async () => (await sleep(random() * 60), random() < 0.5 ? { allowed: true } : { allowed: false, why: "the user refused it" }),
  });

async function client(proxyPort: number): Promise<void> {
  const host = random() < 0.2 ? "direct.example" : random() < 0.15 ? "asked.test" : `h-${pick(behaviours)[0]}.example`;
  const tunnel = random() < 0.5;
  const leaves = random() < 0.5 ? random() * 80 : 600;
  await new Promise<void>((resolve) => {
    const socket = connect(proxyPort, "127.0.0.1", () =>
      socket.write(tunnel ? `CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}\r\n\r\n` : `${pick(["GET", "POST"])} http://${host}/ HTTP/1.1\r\nHost: ${host}\r\nContent-Length: 4\r\n\r\nab${random() < 0.5 ? "cd" : ""}`),
    );
    let first = "";
    socket.on("data", (data) => (first ||= data.toString("latin1").split("\r\n")[0]));
    socket.on("error", () => {});
    const timer = setTimeout(() => (random() < 0.5 ? socket.destroy() : socket.resetAndDestroy()), leaves);
    socket.on("close", () => {
      clearTimeout(timer);
      const status = /^HTTP\/1\.1 (\d{3})/.exec(first)?.[1] ?? "none";
      counts[status] = (counts[status] ?? 0) + 1;
      if (first.includes("s3cr3t")) problems.push(`password in: ${first}`);
      // What the proxy says itself; a relayed answer is the other side's, as it came.
      if (/sandbox|parent proxy|could not be reached/.test(first) && /[^\x20-\x7e]/.test(first)) problems.push(`not ASCII: ${JSON.stringify(first)}`);
      resolve();
    });
  });
}

// 1. The storm, then one ordinary request: the proxy still serves.
const proxy = await start();
const proxyPort = Number(new URL(proxy.url).port);
for (let sent = 0; sent < total; sent += 50) await Promise.all(Array.from({ length: 50 }, () => client(proxyPort)));
const after = await new Promise<string>((resolve) => {
  const socket = connect(proxyPort, "127.0.0.1", () => socket.write("GET http://h-large.example/ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
  let got = 0;
  socket.on("data", (data) => (got += data.length));
  socket.on("close", () => resolve(got > body.length ? "served" : `cut at ${got}`));
  socket.on("error", (error) => resolve(error.message));
  setTimeout(() => resolve("nothing after 5 s"), 5000).unref();
});
if (after !== "served") problems.push(`after the storm: ${after}`);
const leftOpen = atParent.size;
await proxy.close();

// 2. Closed in the middle of it, several times.
for (let round = 0; round < 8; round++) {
  const doomed = await start();
  const running = Array.from({ length: 60 }, () => client(Number(new URL(doomed.url).port)));
  await sleep(random() * 120);
  const closed = await Promise.race([doomed.close().then(() => true), sleep(5000).then(() => false)]);
  if (!closed) problems.push(`round ${round}: close() did not end`);
  await Promise.all(running);
}
await sleep(500);
if (atParent.size > 0) problems.push(`${atParent.size} connections to the parent left open`);
const opening = process.getActiveResourcesInfo().filter((kind) => kind === "ConnectWrap").length;
if (opening > 0) problems.push(`${opening} connections left opening`);
for (const line of said) {
  if (line.includes("s3cr3t") || line.includes(Buffer.from("corp:s3cr3t").toString("base64"))) problems.push(`password in the log: ${line}`);
  if (line.length > 500 || /[\u0000-\u001f‮<>]/.test(line)) problems.push(`not cleaned: ${JSON.stringify(line.slice(0, 120))}`);
}
console.log("answers", counts, `| refusals logged ${said.length} | open at the parent before close() ${leftOpen} | after the storm: ${after}`);
console.log("left", process.getActiveResourcesInfo().reduce<Record<string, number>>((all, kind) => ({ ...all, [kind]: (all[kind] ?? 0) + 1 }), {}));
await new Promise((resolve) => parent.close(resolve));
console.log(problems.length === 0 ? "OK" : `PROBLEMS (${problems.length})\n${[...new Set(problems)].slice(0, 12).join("\n")}`);
process.exitCode = problems.length === 0 ? 0 : 1;
