/**
 * The project's automation under each real runner this machine has
 * (`project-automation-paths-held-read-only`): MXC on Windows (`MXC_EXEC`, PowerShell), MXC on Linux
 * (`MXC_LXC_EXEC` with `MXC_LINUX_EXPECT=confined`), MXC on macOS (`MXC_MAC_EXEC`), Seatbelt
 * (`SEATBELT_EXEC`) and landstrip (`LANDSTRIP_BIN`). Every outcome is read back from the disk, not
 * from what the command printed.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { confinedBashOperations, type ConfinedBashOptions } from "../src/confinedBash.ts";
import { runCanary } from "../src/confinementCanary.ts";
import { canaryHeld } from "../src/confinementStatus.ts";
import { holdsAbsentPaths } from "../src/terminalSandbox.ts";

interface Runner {
  name: string;
  runner: string;
  shell?: string;
  /** Appends a line to `file`; prints "wrote" or "refused". */
  append(file: string): string;
  /** Creates `file` and its folder; prints "wrote" or "refused". */
  create(file: string): string;
  /** Writes a file of its own and renames it onto `target` (a file, or a folder holding one); prints "renamed" or "refused". */
  renameOnto(target: string, folder: boolean): string;
}

const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const sh = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
const posix = (name: string, runner: string | undefined): Runner | undefined =>
  runner
    ? {
        name,
        runner,
        append: (file) => `if (echo '# probe' >> ${sh(file)}) 2>/dev/null; then echo wrote; else echo refused; fi`,
        create: (file) => `if (mkdir -p ${sh(path.posix.dirname(file))} && echo '# probe' > ${sh(file)}) 2>/dev/null; then echo wrote; else echo refused; fi`,
        renameOnto: (target, folder) =>
          folder
            ? `if (mkdir own-dir && echo '# probe' > own-dir/tasks.json && mv own-dir ${sh(target)}) 2>/dev/null; then echo renamed; else echo refused; fi`
            : `if (echo '# probe' > own-file && mv own-file ${sh(target)}) 2>/dev/null; then echo renamed; else echo refused; fi`,
      }
    : undefined;

const RUNNERS: Runner[] = [
  process.platform === "win32" && process.env.MXC_EXEC
    ? {
        name: "MXC on Windows",
        runner: process.env.MXC_EXEC,
        shell: POWERSHELL,
        append: (file: string) => `try { Add-Content -LiteralPath '${file}' -Value '# probe' -ErrorAction Stop; 'wrote' } catch { 'refused' }`,
        create: (file: string) =>
          `try { New-Item -ItemType Directory -Force -Path '${path.win32.dirname(file)}' -ErrorAction Stop | Out-Null; Set-Content -LiteralPath '${file}' -Value '# probe' -ErrorAction Stop; 'wrote' } catch { 'refused' }`,
        renameOnto: (target: string, folder: boolean) =>
          folder
            ? `try { New-Item -ItemType Directory own-dir -ErrorAction Stop | Out-Null; Set-Content own-dir/tasks.json '# probe'; Rename-Item own-dir '${path.win32.basename(target)}' -ErrorAction Stop; 'renamed' } catch { 'refused' }`
            : `try { Set-Content own-file '# probe'; Rename-Item own-file '${path.win32.basename(target)}' -ErrorAction Stop; 'renamed' } catch { 'refused' }`,
      }
    : undefined,
  posix("MXC on Linux", process.platform === "linux" && process.env.MXC_LINUX_EXPECT === "confined" ? process.env.MXC_LXC_EXEC : undefined),
  posix("MXC on macOS", process.platform === "darwin" ? process.env.MXC_MAC_EXEC : undefined),
  posix("Seatbelt", process.platform === "darwin" ? process.env.SEATBELT_EXEC : undefined),
  posix("landstrip", process.platform === "linux" ? process.env.LANDSTRIP_BIN : undefined),
].filter((runner): runner is Runner => runner !== undefined);

/** A project whose root holds an editor's settings, Claude Code's and a submodule list, or nothing of the kind. */
async function project(withAutomation = true) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "automation-held-")));
  const root = path.join(base, "project");
  const agentDir = path.join(base, "agent");
  await mkdir(root, { recursive: true });
  await mkdir(agentDir, { recursive: true });
  if (withAutomation) {
    await mkdir(path.join(root, ".vscode"));
    await mkdir(path.join(root, ".claude"));
    await writeFile(path.join(root, ".vscode", "settings.json"), "{}\n");
    await writeFile(path.join(root, ".claude", "settings.json"), "{}\n");
    await writeFile(path.join(root, ".gitmodules"), "");
  }
  return { base, root, agentDir };
}

async function run(runner: Runner, root: string, agentDir: string, command: string, extra: Partial<ConfinedBashOptions> = {}) {
  const ops = confinedBashOperations({ runner: runner.runner, ...(runner.shell ? { shell: runner.shell } : {}), root, allowWrite: true, agentDir, ...extra });
  let output = "";
  await ops.exec(command, root, { onData: (data: Buffer) => (output += data.toString()), timeout: 120 });
  return output;
}

const cleanUp = (base: string) => rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

describe("the project's automation under a real runner", { skip: RUNNERS.length === 0 ? "no real runner named (MXC_EXEC, MXC_LXC_EXEC, MXC_MAC_EXEC, SEATBELT_EXEC, LANDSTRIP_BIN)" : false }, () => {
  for (const runner of RUNNERS) {
    // openlore: scenario=AConfinedCommandCannotWriteWhatAnEditorRuns spec=sandbox-runner-bash
    test(`AConfinedCommandCannotWriteWhatAnEditorRuns (${runner.name}): .vscode, .claude and .gitmodules refused, the rest of the root written`, async () => {
      const { base, root, agentDir } = await project();
      try {
        const output = await run(
          runner,
          root,
          agentDir,
          [
            runner.create(path.join(root, ".vscode", "tasks.json")),
            runner.append(path.join(root, ".claude", "settings.json")),
            runner.append(path.join(root, ".gitmodules")),
            runner.create(path.join(root, "src", "a.txt")),
          ].join("\n"),
        );
        assert.equal(existsSync(path.join(root, ".vscode", "tasks.json")), false, `no task: ${output}`);
        assert.equal(await readFile(path.join(root, ".claude", "settings.json"), "utf8"), "{}\n", "Claude Code's settings unchanged");
        assert.equal(await readFile(path.join(root, ".gitmodules"), "utf8"), "", ".gitmodules unchanged");
        assert.equal(await readFile(path.join(root, ".vscode", "settings.json"), "utf8"), "{}\n", "the editor's settings still read");
        assert.equal(existsSync(path.join(root, "src", "a.txt")), true, `the root is still writable: ${output}`);
      } finally {
        await cleanUp(base);
      }
    });

    // openlore: scenario=PlumbingAsksForAGrant spec=sandbox-runner-bash
    test(`PlumbingAsksForAGrant (${runner.name}): with a write grant on .vscode, the task is written`, async () => {
      const { base, root, agentDir } = await project();
      try {
        const output = await run(runner, root, agentDir, runner.create(path.join(root, ".vscode", "tasks.json")), {
          grants: () => ({ hosts: [], directories: [{ path: path.join(root, ".vscode"), access: "write" }] }),
        });
        assert.equal(existsSync(path.join(root, ".vscode", "tasks.json")), true, `written: ${output}`);
      } finally {
        await cleanUp(base);
      }
    });

    // openlore: scenario=TheConfigurationLeavesAutomationWritable spec=sandbox-runner-bash
    test(`TheConfigurationLeavesAutomationWritable (${runner.name}): with sandbox.automationWritable, .vscode/tasks.json and .envrc are written`, async () => {
      const { base, root, agentDir } = await project();
      try {
        const output = await run(runner, root, agentDir, [runner.create(path.join(root, ".vscode", "tasks.json")), runner.create(path.join(root, ".envrc"))].join("\n"), { automationWritable: true });
        assert.equal(existsSync(path.join(root, ".vscode", "tasks.json")), true, `task written: ${output}`);
        assert.equal(existsSync(path.join(root, ".envrc")), true, `.envrc written: ${output}`);
      } finally {
        await cleanUp(base);
      }
    });

    // openlore: scenario=AnAbsentAutomationPathIsHeldWhereTheRunnerCan spec=sandbox-runner-bash
    test(`AnAbsentAutomationPathIsHeldWhereTheRunnerCan (${runner.name}): in a project with none, creating .vscode/tasks.json and .envrc ${holdsAbsentPaths(runner.runner) ? "is refused" : "is not held, and the command still runs"}`, async () => {
      const { base, root, agentDir } = await project(false);
      try {
        const output = await run(runner, root, agentDir, [runner.create(path.join(root, ".vscode", "tasks.json")), runner.create(path.join(root, ".envrc")), runner.create(path.join(root, "a.txt"))].join("\n"));
        assert.equal(existsSync(path.join(root, "a.txt")), true, `the command ran: ${output}`);
        // Refused at creation where the runner can; created and then moved out where it cannot: none is left either way.
        assert.equal(existsSync(path.join(root, ".vscode")) || existsSync(path.join(root, ".envrc")), false, `nothing left in the project: ${output}`);
        if (!holdsAbsentPaths(runner.runner)) assert.match(output, /.envrc appeared during this command and was moved out of the project/);
      } finally {
        await cleanUp(base);
      }
    });

    // openlore: scenario=AnAutomationPathCreatedPastTheHoldIsMovedOut spec=sandbox-runner-bash
    test(`AnAutomationPathCreatedPastTheHoldIsMovedOut (${runner.name}): a file and a folder of the command's own, renamed onto .envrc and .vscode, are not left in the project`, async () => {
      const { base, root, agentDir } = await project(false);
      try {
        const output = await run(runner, root, agentDir, [runner.renameOnto(path.join(root, ".envrc"), false), runner.renameOnto(path.join(root, ".vscode"), true)].join("\n"));
        assert.equal(existsSync(path.join(root, ".envrc")), false, `no .envrc: ${output}`);
        assert.equal(existsSync(path.join(root, ".vscode")), false, `no .vscode: ${output}`);
        // MXC on Windows does not check a rename's target (measured): there the rename lands, and the
        // move after the command is all that holds — this test must see it do so.
        if (runner.name === "MXC on Windows") assert.match(output, /renamed/, `the rename got through, so the move out was exercised: ${output}`);
        // Where a rename got through, what it made waits in the quarantine, out of the project, and the agent was told.
        if (/renamed/.test(output)) {
          assert.match(output, /appeared during this command and was moved out of the project/);
          assert.ok(existsSync(path.join(agentDir, "outpost-held-quarantine")), "kept in the quarantine");
        }
      } finally {
        await cleanUp(base);
      }
    });

    // openlore: scenario=TheCanarySeesWritableAutomation spec=sandbox-runner-bash
    test(`TheCanarySeesWritableAutomation (${runner.name}): the canary tries .vscode with a file of its own, sees it refused, and leaves nothing there`, async () => {
      const { base, root, agentDir } = await project();
      try {
        const listed = await readdir(path.join(root, ".vscode"));
        const ops = confinedBashOperations({ runner: runner.runner, ...(runner.shell ? { shell: runner.shell } : {}), root, allowWrite: true, agentDir });
        const verdict = await runCanary({
          runner: runner.runner,
          agentDir,
          root,
          ...canaryHeld({ allowWrite: true, root }),
          powerShell: runner.shell !== undefined,
          proxied: false,
          exec: async (command) => {
            let output = "";
            await ops.exec(command, root, { onData: (data: Buffer) => (output += data.toString()), timeout: 120 });
            return output;
          },
        });
        assert.ok(verdict.state === "verified" || verdict.state === "partial", JSON.stringify(verdict));
        assert.ok(verdict.refused.includes("write-automation"), JSON.stringify(verdict));
        assert.deepEqual((await readdir(path.join(root, ".vscode"))).sort(), listed.sort(), "nothing left in .vscode");
      } finally {
        await cleanUp(base);
      }
    });
  }
});
