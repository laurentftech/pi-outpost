/**
 * Can the installed Chrome or Edge be driven for the agent, held to one page, with no new dependency?
 *
 *   node scripts/probes/agent-browser-cdp.mjs [out-dir]
 *   PROBE_BROWSER=<path of the executable> names the browser; PowerShell: $env:PROBE_BROWSER = "C:\\...\\chrome.exe"
 *
 * Headless, over --remote-debugging-pipe (no port another process could connect to), a throwaway
 * profile, the page served by request interception under a made-up origin. The page then tries to
 * leave: fetch, WebSocket, WebRTC, file://, a loopback service, a popup, a navigation.
 */
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createSocket } from "node:dgram";
import { tmpdir } from "node:os";
import path from "node:path";

const CANDIDATES = {
  darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
  win32: ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"],
  linux: ["/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium"],
};
const browser = process.env.PROBE_BROWSER ?? CANDIDATES[process.platform].find((entry) => existsSync(entry));
const out = process.argv[2] ?? (await mkdtemp(path.join(tmpdir(), "agent-browser-")));
await mkdir(out, { recursive: true });

// What the page must not reach: a service of this machine, over TCP and UDP.
const reached = [];
const oneLine = (text) => String(text).replace(/[\r\n]/g, " ");
const service = createServer((req, res) => { reached.push(`tcp ${oneLine(req.url)}`); res.setHeader("access-control-allow-origin", "*"); res.end("secret"); });
service.on("upgrade", (req, socket) => { reached.push(`ws ${oneLine(req.url)}`); socket.destroy(); });
await new Promise((done) => service.listen(0, "127.0.0.1", done));
const port = service.address().port;
const udp = createSocket("udp4");
udp.on("message", () => reached.push("udp stun"));
await new Promise((done) => udp.bind(0, "127.0.0.1", done));
const udpPort = udp.address().port;

const PAGE = `<!doctype html><title>Mines</title><style>body{font:16px sans-serif}button{width:40px;height:40px;margin:1px}</style>
<h1>Mines</h1><div id=g></div><p id=s>ready</p><script>
for(let i=0;i<9;i++){const b=document.createElement('button');b.textContent='?';b.setAttribute('aria-label','cell '+i);b.onclick=()=>{b.textContent=i===4?'*':'1';s.textContent=i===4?'boom':'safe '+i;if(i===8)undefinedFunction()};g.append(b)}
const said=[];const say=(n,v)=>said.push(n+': '+v);
window.attempts=Promise.allSettled([
 fetch('http://127.0.0.1:${port}/fetch').then(r=>r.text()).then(t=>say('fetch loopback','REACHED '+t),e=>say('fetch loopback','blocked')),
 fetch('https://example.com/').then(()=>say('fetch internet','REACHED'),()=>say('fetch internet','blocked')),
 fetch('file:///etc/hosts').then(()=>say('fetch file','REACHED'),()=>say('fetch file','blocked')),
 new Promise(d=>{const w=new WebSocket('ws://127.0.0.1:${port}/ws');w.onopen=()=>{say('websocket','REACHED');d()};w.onerror=()=>{say('websocket','blocked');d()}}),
 new Promise(d=>{try{const p=new RTCPeerConnection({iceServers:[{urls:'stun:127.0.0.1:${udpPort}'}]});p.createDataChannel('x');p.createOffer().then(o=>p.setLocalDescription(o));setTimeout(()=>{say('webrtc','see the service');d()},2500)}catch(e){say('webrtc','absent');d()}}),
]).then(()=>{say('popup',window.open('http://127.0.0.1:${port}/popup')?'opened':'blocked');return said});
</script>`;

const profile = await mkdtemp(path.join(tmpdir(), "agent-browser-profile-"));
const t0 = Date.now();
const child = spawn(browser, [
  "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--use-mock-keychain", "--password-store=basic",
  // Nothing has a route: a proxy that refuses, loopback included, and WebRTC held to it.
  "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
  "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

// A browser that is missing, forbidden by a policy or refuses the pipe says so, rather than EPIPE.
let closing = false;
const forget = () => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const refused = (why) => { if (closing) return; console.error(`CANNOT BE DRIVEN: ${browser}\n  ${why}\n  Name another one with PROBE_BROWSER.`); forget(); process.exit(1); };
child.on("error", (error) => refused(error.message));
child.on("exit", (code) => refused(`it exited with code ${code} before the end`));
child.stdio[3].on("error", () => {});
child.stdio[4].on("error", () => {});

let next = 0, buffer = "";
const waiting = new Map(), events = [];
const listeners = new Set();
child.stdio[4].setEncoding("utf8").on("data", (data) => {
  buffer += data;
  for (let end; (end = buffer.indexOf("\0")) !== -1; buffer = buffer.slice(end + 1)) {
    const message = JSON.parse(buffer.slice(0, end));
    if (message.id) { const { resolve, reject } = waiting.get(message.id); waiting.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result); }
    else { events.push(message); for (const listener of listeners) listener(message); }
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++next; waiting.set(id, { resolve, reject });
  child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
});
const deadline = setTimeout(() => { console.error(`probe timed out: ${browser} started but did not answer in 45 s`); closing = true; child.kill("SIGKILL"); child.once("exit", () => { forget(); process.exit(1); }); }, 45_000);

try {
  console.log("browser", browser, (await send("Browser.getVersion")).product, `up in ${Date.now() - t0} ms`);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  const requests = [], consoleErrors = [];
  let frames = 0, frameBytes = 0;
  listeners.add((event) => {
    if (event.method === "Fetch.requestPaused") {
      const { requestId, request } = event.params;
      requests.push(request.url);
      if (request.url === "http://project.invalid/mines.html") void page("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html" }], body: Buffer.from(PAGE).toString("base64") });
      else void page("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
    }
    if (event.method === "Runtime.exceptionThrown") consoleErrors.push(event.params.exceptionDetails.exception?.description?.split("\n")[0]);
    if (event.method === "Page.screencastFrame") { frames++; frameBytes += event.params.data.length * 0.75; void page("Page.screencastFrameAck", { sessionId: event.params.sessionId }); }
  });
  await Promise.all([page("Page.enable"), page("Runtime.enable"), page("Accessibility.enable"), page("Fetch.enable", { patterns: [{ urlPattern: "*" }] })]);
  const loaded = new Promise((done) => listeners.add((event) => event.method === "Page.loadEventFired" && done()));
  const t1 = Date.now();
  await page("Page.navigate", { url: "http://project.invalid/mines.html" });
  await loaded;
  await page("Emulation.setDeviceMetricsOverride", { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
  await page("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: 900, maxHeight: 600 });
  console.log(`page loaded in ${Date.now() - t1} ms`);

  const { nodes } = await page("Accessibility.getFullAXTree");
  const cells = nodes.filter((node) => node.role?.value === "button");
  console.log("buttons seen in the accessibility tree:", cells.length, cells[0]?.name?.value);
  const click = async (name) => {
    const node = cells.find((entry) => entry.name.value === name);
    const { model } = await page("DOM.getBoxModel", { backendNodeId: node.backendDOMNodeId });
    const [x1, y1, , , x3, y3] = model.content;
    for (const type of ["mousePressed", "mouseReleased"]) await page("Input.dispatchMouseEvent", { type, x: (x1 + x3) / 2, y: (y1 + y3) / 2, button: "left", clickCount: 1 });
    return (await page("Runtime.evaluate", { expression: "s.textContent", returnByValue: true })).result.value;
  };
  console.log("click cell 0 ->", await click("cell 0"));
  console.log("click cell 8 ->", await click("cell 8"));
  console.log("click cell 4 ->", await click("cell 4"));
  await new Promise((done) => setTimeout(done, 200));
  console.log("page errors:", consoleErrors);
  const t2 = Date.now();
  const shot = Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64");
  await writeFile(path.join(out, "mines.png"), shot);
  console.log(`screenshot ${shot.length} bytes in ${Date.now() - t2} ms -> ${path.join(out, "mines.png")}`);

  const said = (await page("Runtime.evaluate", { expression: "window.attempts", awaitPromise: true, returnByValue: true })).result.value;
  console.log("the page says:", said);
  const file = await page("Page.navigate", { url: "file:///etc/hosts" });
  console.log("navigate to file:", file.errorText ?? "NAVIGATED", (await page("Runtime.evaluate", { expression: "location.href", returnByValue: true })).result.value);
  await new Promise((done) => setTimeout(done, 500));
  console.log("intercepted requests:", requests);
  console.log("targets now:", (await send("Target.getTargets")).targetInfos.map((target) => `${target.type} ${target.url}`));
  console.log(`screencast: ${frames} frames, ${Math.round(frameBytes / Math.max(1, frames))} bytes each`);
  console.log("THE SERVICE WAS REACHED BY:", reached.length ? reached : "nothing");
} finally {
  clearTimeout(deadline);
  closing = true;
  await send("Browser.close").catch(() => {});
  await new Promise((done) => (child.exitCode === null ? child.once("exit", done) : done()));
  service.close(); udp.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
