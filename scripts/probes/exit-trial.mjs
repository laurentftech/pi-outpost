// Temporary: how often does a process with terminals open, or just closed, never exit? node --import tsx/esm exit-trial.mjs <manager.ts> <minutes>
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const [a, b, c] = process.argv.slice(2);
if (a === "--child") {
  const { TerminalManager } = await import(pathToFileURL(path.resolve(b)).href);
  const manager = new TerminalManager();
  const shell = { shell: "cmd.exe", shellArgs: [] };
  const agents = [];
  await Promise.all([0, 1, 2, 3].map((i) => new Promise((said) => manager.open({}, `t${i}`, process.cwd(), 80, 24, said, () => {}, process.platform === "win32" ? shell : undefined).then(({ ptyProcess }) => agents.push(ptyProcess._agent)))));
  if (c !== "open") manager.closeAll();
  if (c === "console" && process.platform === "win32") while (!agents[0].inSocket.destroyed) await new Promise(setImmediate);
  if (c === "closed200") await new Promise((r) => setTimeout(r, 200));
  process.exit(0);
}
const until = Date.now() + Number(b) * 60_000;
const kinds = ["open", "console", "closed", "console"];
const totals = Object.fromEntries(kinds.map((k) => [k, { runs: 0, died: 0, stuck: 0, helperHeld: 0 }]));
const cdb = "C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe";
let next = 0, dumps = 0;
const one = (kind) => new Promise((resolve) => {
  const run = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), "--child", a, kind], { stdio: ["ignore", "ignore", "pipe"] });
  run.stderr.resume();
  let stuck = false;
  const timer = setTimeout(() => {
    stuck = true;
    if (process.platform === "win32" && dumps++ < 3) {
      console.log(`--- stuck ${kind} pid ${run.pid} cdb ${existsSync(cdb)}`);
      if (existsSync(cdb)) console.log(spawnSync(cdb, ["-p", String(run.pid), "-c", "~*k 30; qd"], { encoding: "utf8", timeout: 150_000, maxBuffer: 1e8 }).stdout);
    }
    run.kill();
  }, 20_000);
  let held;
  run.on("exit", (code) => {
    clearTimeout(timer);
    const t = totals[kind];
    t.runs++;
    if (stuck) t.stuck++; else if (code !== 0) t.died++;
    held = setTimeout(() => { t.helperHeld++; resolve(); }, 10_000);
  });
  run.on("close", () => { clearTimeout(held); resolve(); });
});
await Promise.all([0, 1, 2].map(async () => { while (Date.now() < until) await one(kinds[next++ % 4]); }));
console.log(`TOTALS ${JSON.stringify(totals)}`);
process.exit(0);
