// Does closing several terminals at once bring the process down?
//
//   node scripts/probes/node-pty-close-race.mjs <folder of a node-pty> [minutes]
//   node --import tsx/esm scripts/probes/node-pty-close-race.mjs app [minutes]     through pi-outpost's TerminalManager
//
// node-pty 1.1.0 keeps its Windows terminals in one list that each terminal's own thread edits when
// the shell ends, with no lock (fixed by microsoft/node-pty#922). Any version can also kill the process itself,
// or its neighbours, by a pid Windows has given to another program. This opens terminals in a child process and
// ends them together, again and again, and counts the children that died. Exit code: 0 when none did,
// 1 when some did, 2 when nothing was measured.
import { spawn } from "node:child_process";
import { writeSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AT_ONCE = 4;
const ROUNDS = 6;
const CHILDREN = 3;
const CHILD_TIMEOUT_MS = 90_000;
const ENDINGS = process.argv.includes("app") ? ["closed", "exited", "left open"] : ["closed", "exited"];

const [first, second, third] = process.argv.slice(2);
if (first === "--child") await child(second, third);
else await parent(first, Number(second ?? 5));

/** Terminals ended together, either closed by us or by their shell's own `exit`; then closed as the server does. */
async function child(folder, ending) {
  // node-pty kills by pid what it takes for the terminal's processes. Killing ourselves says nothing on Windows.
  const kill = process.kill.bind(process);
  process.kill = (pid, signal) => {
    if (pid === process.pid) writeSync(2, "Error: node-pty killed the process that closed the terminal\n");
    return kill(pid, signal);
  };
  if (folder === "app") return await appChild(ending);
  const pty = createRequire(import.meta.url)(folder);
  const windows = process.platform === "win32";
  for (let round = 0; round < ROUNDS; round++) {
    const terminals = Array.from({ length: AT_ONCE }, () =>
      pty.spawn(windows ? "cmd.exe" : "/bin/sh", [], { name: "xterm-256color", cols: 80, rows: 24, cwd: process.cwd(), env: process.env }),
    );
    const exits = terminals.map((terminal) => new Promise((resolve) => terminal.onExit(resolve)));
    await Promise.all(terminals.map((terminal) => new Promise((resolve) => terminal.onData(resolve))));
    if (ending === "exited") {
      for (const terminal of terminals) terminal.write("exit\r");
      await Promise.all(exits);
    }
    for (const terminal of terminals) {
      try {
        terminal.kill();
      } catch {
        // Already gone.
      }
    }
    if (ending === "closed") await Promise.all(exits);
    process.stdout.write(`round ${round + 1}\n`);
  }
  process.exit(0);
}

/** The same, as the server does it: opened and closed by its own manager. */
async function appChild(ending) {
  const { TerminalManager } = await import("../../server/src/terminalManager.ts");
  const shell = process.platform === "win32" ? { shell: "cmd.exe", shellArgs: [] } : { shell: "/bin/sh", shellArgs: [] };
  for (let round = 0; round < ROUNDS; round++) {
    const manager = new TerminalManager();
    const socket = {};
    const spoke = [];
    const exits = [];
    for (let i = 0; i < AT_ONCE; i++) {
      let said, ended;
      spoke.push(new Promise((resolve) => (said = resolve)));
      exits.push(new Promise((resolve) => (ended = resolve)));
      await manager.open(socket, `t${i}`, process.cwd(), 80, 24, said, ended, shell);
    }
    await Promise.all(spoke);
    if (ending === "exited") {
      for (let i = 0; i < AT_ONCE; i++) manager.write(socket, `t${i}`, "exit\r");
      await Promise.all(exits);
    }
    process.stdout.write(`round ${round + 1}\n`);
    // The last ones are still open, or only just closed, when the process exits: it must not wait for them.
    if (round === ROUNDS - 1 && ending === "left open") break;
    manager.closeAll();
    if (round < ROUNDS - 1) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  process.exit(0);
}

/** The helper node-pty starts to list a console's processes fails on its own, and says so on the same stream. */
function withoutHelper(errors) {
  return errors.replaceAll("\r\n", "\n").replace(/^.*conpty_console_list_agent\.\w+:\d+\n[\s\S]*?^Node\.js v.*\n?/gm, "").trim();
}

function runChild(folder, ending) {
  return new Promise((resolve) => {
    const run = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), "--child", folder, ending], { stdio: ["ignore", "pipe", "pipe"] });
    let rounds = 0;
    let errors = "";
    let timedOut = false;
    run.stdout.on("data", (data) => (rounds += String(data).split("round ").length - 1));
    run.stderr.on("data", (data) => (errors = (errors + data).slice(-20_000)));
    const timer = setTimeout(() => {
      timedOut = true;
      run.kill();
    }, CHILD_TIMEOUT_MS);
    // Not `exit`: what the process wrote last may still be on its way then.
    run.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ ending, rounds, code, signal, timedOut, errors });
    });
  });
}

async function parent(given, minutes) {
  const app = given === "app";
  const folder = app ? given : path.resolve(given);
  const { version } = createRequire(import.meta.url)(app ? "node-pty/package.json" : path.join(folder, "package.json"));
  const until = Date.now() + minutes * 60_000;
  const totals = Object.fromEntries(ENDINGS.map((ending) => [ending, { runs: 0, rounds: 0, died: 0, stuck: 0 }]));
  const causes = new Map();
  let next = 0;
  const worker = async () => {
    while (Date.now() < until) {
      const ending = ENDINGS[next++ % ENDINGS.length];
      const { rounds, code, signal, timedOut, errors } = await runChild(folder, ending);
      const total = totals[ending];
      total.runs++;
      total.rounds += rounds;
      if (timedOut) total.stuck++;
      else if (code !== 0) {
        total.died++;
        const own = withoutHelper(errors);
        const said = /Assertion failed.*|^\w*Error\b.*/m.exec(own)?.[0] ?? "nothing said";
        const cause = `${signal ?? `0x${(code >>> 0).toString(16)}`}: ${said}`;
        const seen = causes.get(cause);
        causes.set(cause, { times: (seen?.times ?? 0) + 1, example: seen?.example ?? own });
      }
    }
  };
  await Promise.all(Array.from({ length: CHILDREN }, worker));
  console.log(`${app ? "pi-outpost with " : ""}node-pty ${version}, ${process.platform}-${process.arch}, Node ${process.version}, ${AT_ONCE} terminals ended at once`);
  for (const [ending, { runs, rounds, died, stuck }] of Object.entries(totals)) {
    console.log(`  ${ending}: ${died} of ${runs} processes died, ${stuck} stuck, ${rounds} rounds`);
  }
  for (const [cause, { times }] of causes) console.log(`  ${times} x ${cause}`);
  for (const [cause, { example }] of causes) if (example) console.log(`\n--- ${cause}\n${example}`);
  const all = Object.values(totals);
  process.exitCode = all.some(({ died }) => died > 0) ? 1 : all.every(({ rounds }) => rounds > 0) ? 0 : 2;
}
