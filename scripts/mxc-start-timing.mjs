// Why the agent shell's canary never answers under the Windows MXC whitelist (#593): times how long
// MXC takes to START a process (Windows building its security environment) for the real policy, and
// for the same policy with one group of paths taken out, each capped at 30 s. Then the canary itself,
// as the server runs it, with this configuration.
//
// Run on the Windows host in a clone of this repository:
//   npm run sandbox:mxc-timing -- [project-dir]   (default: cwd)
// Read-only. The last line is the answer.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mxcSdk, sdkRequest, runThroughSdk, isSecurityEnvironmentRefusal } from "../server/src/mxcSdk.ts";
import { buildTerminalConfinement, shellVerdict } from "../server/src/confinementStatus.ts";
import { confinedEnvironment } from "../server/src/terminalSandbox.ts";
import { loadConfig } from "../server/src/config.ts";

if (process.platform !== "win32") {
  console.error("Windows MXC only.");
  process.exit(1);
}
const root = path.resolve(process.argv.slice(2).find((a) => a !== "--all") ?? process.cwd());
const CAP_MS = 30_000;
const tmp = mkdtempSync(path.join(tmpdir(), "pi-outpost-timing-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
process.on("SIGINT", () => process.exit(130));

const home = process.env.USERPROFILE;
const agentDir = home ? path.join(home, ".pi", "agent") : undefined;
const configFile = home ? path.join(home, ".config", "pi-outpost", "config.json") : undefined;
const shell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const confine = buildTerminalConfinement({ runner: "mxc", root, allowWrite: true, ...(agentDir ? { agentDir } : {}), ...(configFile ? { configFile } : {}) });
const env = confinedEnvironment(process.env, { root, tmp, shell, platform: "win32", containerProfileInTmp: true });
const terminal = { tmp, shell, shellArgs: ["-NoProfile", "-NonInteractive", "-Command", "'ran'"], cwd: root, env };

const loaded = await mxcSdk();
if ("reason" in loaded) {
  console.error(`no MXC SDK on this host: ${loaded.reason}`);
  process.exit(1);
}

const lower = (p) => p.toLowerCase().replace(/[\\/]+$/, "");
const systemFolders = ["SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData"].map((n) => process.env[n]).filter(Boolean).map(lower);
const isDriveRoot = (p) => /^[a-z]:\\?$/i.test(p);
const enumerable = (w) => w.processContainer?.filesystem?.enumeratePaths ?? [];
const withEnumerable = (w, paths) => ({ ...w, processContainer: { ...w.processContainer, filesystem: { ...w.processContainer?.filesystem, enumeratePaths: paths } } });
const variants = [
  ["as shipped (level 0)", (level) => confine.policy(terminal, level ?? 0)],
  ["level 1", () => confine.policy(terminal, 1)],
  ["without Windows/Program Files/ProgramData", () => {
    const w = confine.policy(terminal, 0);
    return { ...w, filesystem: { ...w.filesystem, readonlyPaths: w.filesystem.readonlyPaths.filter((p) => !systemFolders.includes(lower(p))) } };
  }],
  ["only drive roots enumerable", () => {
    const w = confine.policy(terminal, 0);
    return withEnumerable(w, enumerable(w).filter(isDriveRoot));
  }],
  ["no denied paths", () => {
    const w = confine.policy(terminal, 0);
    return { ...w, filesystem: { ...w.filesystem, deniedPaths: [] } };
  }],
];

async function time(wire) {
  const started = Date.now();
  let out = "";
  try {
    const { exitCode } = await runThroughSdk(loaded.sdk, sdkRequest(wire), { onData: (d) => (out += d.toString("utf8")), timeoutMs: CAP_MS, timeout: CAP_MS / 1000 });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    return { ok: exitCode === 0 && /ran/.test(out), text: exitCode === 0 && /ran/.test(out) ? `ran in ${seconds} s` : `exit ${exitCode} in ${seconds} s: ${out.replace(/\s+/g, " ").slice(0, 160)}` };
  } catch (error) {
    const message = String(error.message).split("\n")[0];
    if (/^timeout:/.test(message)) return { ok: false, hung: true, text: `NOT STARTED after ${CAP_MS / 1000} s` };
    return { ok: false, text: isSecurityEnvironmentRefusal(error) ? `REFUSED: ${message.slice(0, 160)}` : `ERROR: ${message.slice(0, 160)}` };
  }
}

console.log(`root=${root}`);
const results = [];
for (const [name, build] of variants) {
  const wire = build();
  const r = await time(wire);
  results.push([name, r]);
  console.log(`  ${name.padEnd(44)} ${r.text}   (${wire.filesystem.readonlyPaths.length} ro, ${enumerable(wire).length} enum, ${wire.filesystem.deniedPaths.length} denied)`);
  // The shipped policy starts: the groups need no timing.
  if (results.length === 1 && r.ok && !process.argv.includes("--all")) break;
}

// The canary as the server runs it, with this configuration (its grants and shell).
let canary;
try {
  const config = loadConfig(process.cwd(), {}, process.env, { quiet: true });
  const started = Date.now();
  const verdict = await Promise.race([
    shellVerdict(config.sandbox, { agentDir: config.agentDir ?? agentDir, configFile: config.configFile }),
    new Promise((resolve) => setTimeout(() => resolve({ state: "HUNG", reason: "no verdict after 90 s" }), 90_000)),
  ]);
  canary = `${verdict?.state ?? "no shell configured"} in ${((Date.now() - started) / 1000).toFixed(1)} s${verdict && "reason" in verdict && verdict.reason ? ` — ${String(verdict.reason).replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
} catch (error) {
  canary = `could not run: ${String(error.message).split("\n")[0]}`;
}
console.log(`  ${"server canary (your configuration)".padEnd(44)} ${canary}`);

const [first] = results;
const fixes = results.slice(1).filter(([, r]) => r.ok).map(([name]) => name);
console.log(
  `\nVERDICT start: ${
    first[1].ok
      ? "the policy starts — the wait is elsewhere (see the canary line)"
      : fixes.length > 0
        ? `${first[1].hung ? "hangs" : "fails"} as shipped; starts ${fixes.join(" / ")}`
        : `${first[1].hung ? "hangs" : "fails"} as shipped, and in every variant`
  }`,
);
process.exit(0);
