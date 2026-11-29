/**
 * Seatbelt, as the agent's shell gets it, over a uv project holding a pi-outpost.json:
 * pytest walks the project (Python 3.9 re-raised EPERM from stat), Apple's Python keeps its
 * bytecode out of the project, and the configuration's content stays refused.
 *
 *   npx tsx scripts/probes/seatbelt-friction/run.mts <project-dir>
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { confinedEnvironment, seatbeltPolicy } from "../../../server/src/terminalSandbox.ts";

const root = realpathSync(process.argv[2] ?? process.cwd());
const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "seatbelt-friction-")));
const script = path.join(tmp, "command.sh");
writeFileSync(script, process.argv[3] ?? "set -x; uv run pytest -q; ls -d Library 2>&1; cat pi-outpost.json; ls ~/.pi/agent 2>&1 | head -1; stat -f %z pi-outpost.json");
const env = confinedEnvironment(process.env, { root, tmp, shell: "/bin/bash", platform: "darwin" });
const { seatbelt, env: extra } = seatbeltPolicy({
  root, allowWrite: true, tmp, shell: "/bin/bash", shellArgs: [script], cwd: root,
  env: { ...env }, searchPath: process.env.PATH, agentDir: path.join(homedir(), ".pi", "agent"), configFile: path.join(root, "pi-outpost.json"),
});
try {
  process.stdout.write(execFileSync("/usr/bin/sandbox-exec", ["-p", seatbelt, "/bin/bash", script], { cwd: root, env: { ...env, ...extra }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
} catch (error) {
  process.stdout.write(`${error.stdout ?? ""}${error.stderr ?? ""}exit ${error.status}\n`);
}
