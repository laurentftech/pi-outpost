/**
 * A program under the Seatbelt profile pi-outpost writes, with extra mach services allowed, to find
 * which one a refusal needs. Measured with a Go HTTPS client: only com.apple.trustd.agent fixes
 * `x509: OSStatus -26276`; adding com.apple.trustd breaks it again.
 *
 *   npx tsx scripts/probes/seatbelt-friction/mach-lookups.mts <dir holding ./gotls> [service ...]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { confinedEnvironment, seatbeltPolicy } from "../../../server/src/terminalSandbox.ts";
const root = realpathSync(process.argv[2]); const extra = process.argv.slice(3);
const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "gotls-")));
const script = path.join(tmp, "c.sh"); writeFileSync(script, "./gotls");
const env = confinedEnvironment(process.env, { root, tmp, shell: "/bin/bash", platform: "darwin" });
let { seatbelt } = seatbeltPolicy({ root, allowWrite: true, tmp, shell: "/bin/bash", shellArgs: [script], cwd: root, env: { ...env }, searchPath: process.env.PATH });
if (extra.length) seatbelt += `(allow mach-lookup ${extra.map((n) => `(global-name "${n}")`).join(" ")})\n`;
try { process.stdout.write(execFileSync("/usr/bin/sandbox-exec", ["-p", seatbelt, "/bin/bash", script], { cwd: root, env, encoding: "utf8" })); } catch (e: any) { process.stdout.write(`${e.stdout}${e.stderr}`); }
