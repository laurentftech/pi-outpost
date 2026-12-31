/** SPIKE: AgentBrowser without a model: a page of <div>s, a development server, the ways out, the user's hand, Stop. */
import { createServer } from "node:http";
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { AgentBrowser, neverBrowse } from "../../server/src/agentBrowser.ts";

const root = await realpath(await mkdtemp(path.join(tmpdir(), "browser-drive-")));
const outside = await realpath(await mkdtemp(path.join(tmpdir(), "browser-outside-")));
await writeFile(path.join(outside, "secret.html"), "secret");
await symlink(outside, path.join(root, "link"), process.platform === "win32" ? "junction" : "dir");
await mkdir(path.join(root, "node_modules/lib"), { recursive: true });
await writeFile(path.join(root, "node_modules/lib/lib.js"), "window.lib='lib loaded'");

const hits: string[] = [];
const other = createServer((req, res) => { hits.push(req.url!); res.setHeader("access-control-allow-origin", "*"); res.end("secret"); }).listen(0, "127.0.0.1");
const dev = createServer((_req, res) => { res.setHeader("content-type", "text/html"); res.end(`<title>Dev</title><h1>Dev server</h1><p id=ws></p><script>const w=new WebSocket('ws://'+location.host);w.onmessage=e=>{ws.textContent='socket says '+e.data}</script>`); }).listen(0, "localhost");
new WebSocketServer({ server: dev }).on("connection", (socket) => socket.send("hello"));
await new Promise((done) => setTimeout(done, 200));
const port = (server: typeof other) => (server.address() as { port: number }).port;
const away = `http://127.0.0.1:${port(other)}`;

await writeFile(path.join(root, "mines.html"), `<!doctype html><title>Mines</title><link rel=stylesheet href=mines.css>
<script src="https://cdn.tailwindcss.com"></script><script src="node_modules/lib/lib.js"></script>
<h1>Démineur</h1><p id=s>ready</p><div id=g></div><input aria-label=Name><input type=password aria-label=Secret><button id=bad>Break</button><p id=l></p>
<script>l.textContent=window.lib;
for(let i=0;i<9;i++){const c=document.createElement('div');c.className='cell';c.onclick=()=>{c.textContent='1';s.textContent='safe '+i;if(i===4){alert('Perdu !');s.textContent='boom'}};c.oncontextmenu=e=>{e.preventDefault();c.textContent='F'};g.append(c)}
bad.onclick=()=>{nothingHere()};
window.leave=()=>{fetch('${away}/fetch').catch(()=>{});new Image().src='${away}/img';window.open('${away}/popup');window.open('about:blank');new Worker('data:text/javascript,fetch("${away}/worker")');const f=document.createElement('iframe');f.src='${away}/frame';document.body.append(f);fetch('link/secret.html').then(r=>{s.textContent='outside '+r.status})};
</script><button onclick="leave()">Leave</button>`);
await writeFile(path.join(root, "mines.css"), ".cell{display:inline-block;width:40px;height:40px;border:1px solid}");

const sent: Record<string, number> = {};
const asked: string[] = [];
let decision = "approved-once";
const browser = new AgentBrowser({ root, announce: (m) => { sent[m.type] = (sent[m.type] ?? 0) + 1; }, ask: async (address) => { asked.push(address); return decision as never; } });
const size = { width: 800, height: 600 };
let bad = 0;
const check = (name: string, ok: unknown, detail?: unknown) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : (detail ?? "")); };
const fails = (promise: Promise<unknown>) => promise.then(() => "it did not fail", (error: Error) => error.message);
const ref = (text: string, what: string | RegExp) => text.split("\n").filter((line) => (typeof what === "string" ? line.includes(what) : what.test(line))).map((line) => /\[(e\d+)\]/.exec(line)![1]!);

try {
  const t = Date.now();
  let page = await browser.open("mines.html", size, "test");
  console.log(`opened in ${Date.now() - t} ms\n${page}\n`);
  const cells = ref(page, ".cell");
  check("the div cells have refs", cells.length === 9, cells.length);
  check("the CDN is explained", /cdn\.tailwindcss.*npm/.test(page));
  check("a library of the project runs", page.includes("lib loaded"));
  page = await browser.act([{ action: "click", ref: cells[0] }, { action: "right_click", ref: cells[1] }, { action: "click", ref: cells[4] }]);
  check("clicks in order, and the alert is told", page.includes("boom") && page.includes("alert: Perdu !") && page.includes('"F"'), page);
  page = await browser.act([{ action: "type", ref: ref(page, '"Name"')[0], text: "Zoé" }, { action: "type", ref: ref(page, '"Secret"')[0], text: "hunter2" }, { action: "click", ref: ref(page, '"Break"')[0] }]);
  check("typed, masked, and the error has its line", page.includes('value="Zoé"') && !page.includes("hunter2") && /nothingHere.*mines\.html:\d/.test(page), page);
  page = await browser.act([{ action: "click", ref: "e999" }, { action: "click", ref: cells[2] }]);
  check("a step that fails stops the list", /Step 1 .*e999.*0 of 2/.test(page) && !page.includes("safe 2"), page);
  page = await browser.act([{ action: "click", ref: ref(page, '"Leave"')[0] }, { action: "wait", amount: 1500 }]);
  check("nothing left", hits.length === 0, hits);
  check("what was refused is told", ["/fetch", "/img", "/popup", "/frame"].every((way) => page.includes(way)), page);
  check("a link out of the project is not served", page.includes("outside 404"), page);
  check("a file outside is refused, unasked", /outside the project/.test(await fails(browser.open("link/secret.html", size, "test"))) && asked.length === 1);
  await browser.open("mines.html", size, "test");
  check("another file of the project is not asked", asked.length === 1);

  // The user's hand.
  const box = await browser.look();
  const [x, y] = /cell.* at (\d+),(\d+)/.exec(box)!.slice(1).map(Number) as [number, number];
  browser.input({ kind: "mouse", type: "mousePressed", x, y, button: "left" });
  browser.input({ kind: "mouse", type: "mouseReleased", x, y, button: "left" });
  await new Promise((done) => setTimeout(done, 300));
  check("the user holds the page", browser.state()?.view.holder === "user");
  let waited = true;
  const pending = browser.act([{ action: "click", ref: ref(box, ".cell")[8] }]).then((text) => { waited = false; return text; });
  await new Promise((done) => setTimeout(done, 600));
  check("the agent waits", waited);
  browser.giveBack();
  page = await pending;
  check("the agent is told the user's click, and goes on", /clicked <div.cell> number 1 of 9/.test(page) && page.includes("safe 8"), page);

  // A development server, its WebSocket, refusals.
  decision = "refused";
  check("a refusal is told", /refused/.test(await fails(browser.open(`http://localhost:${port(dev)}/`, size, "test"))));
  decision = "approved-session";
  page = await browser.open(`http://localhost:${port(dev)}/`, size, "test");
  page = await browser.look();
  check("a development server, its socket included", page.includes("socket says hello"), page);
  neverBrowse(port(other));
  for (const own of [away, `http://localhost:${port(other)}`, `http://[::1]:${port(other)}`]) check(`its own address is refused: ${own}`, /own address/.test(await fails(browser.open(own, size, "test"))));
  check("the internet is refused", /Only a file/.test(await fails(browser.open("https://example.com", size, "test"))));

  // Stop in the middle.
  const running = fails(browser.act([{ action: "wait", amount: 5000 }]));
  await new Promise((done) => setTimeout(done, 200));
  const stopping = Date.now();
  browser.stop();
  const why = await running;
  check("Stop ends the steps, and says who", /The user stopped/.test(why), why);
  console.log(`steps ended ${Date.now() - stopping} ms after Stop`);
  await new Promise((done) => setTimeout(done, 1500));
  check("no profile is left", !readdirSync(tmpdir()).some((name) => name.startsWith("pi-outpost-browser-")));
  console.log("messages to the interface", sent, "asked", asked);
} finally {
  await browser.close();
  other.close(); dev.close(); dev.closeAllConnections();
  await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true });
}
console.log(bad ? `${bad} FAILED` : "all ok");
process.exit(bad ? 1 : 0);
