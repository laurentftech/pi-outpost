/**
 * Git Bash as the agent's shell under MXC on Windows (`gitBash.ts`): which installation a path names,
 * whether its runtime is recognised, the search path its commands get, and what is said. The disk is
 * a fake or a temporary folder, so this runs everywhere; `gitBashRunners.test.ts` runs the real one.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { ConfinementVerdict } from "@pi-outpost/shared";
import type { SandboxConfig } from "../src/config.ts";
import { confinedBashOperations } from "../src/confinedBash.ts";
import { CANARY_SILENT } from "../src/confinementCanary.ts";
import { gitBashVerdict } from "../src/confinementStatus.ts";
import {
  bashEnvValue,
  GIT_BASH_PREPARE,
  gitBashInstallation,
  MKDIR_ADVICE,
  mkdirRefusesAbsolutePaths,
  runtimeSupportsContainer,
  withoutMissingTmpWarning,
} from "../src/gitBash.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { confinedEnvironment, msysFoldersLeftOut, msysNote, mxcTerminalConfig, type ToolInstallationReader } from "../src/terminalSandbox.ts";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "git-bash-")));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** A Git Bash on the real disk, as far as pi-outpost looks: empty programs, and a runtime with these words. */
function gitOnDisk(name: string, runtime: string): string {
  const root = path.join(scratch, name);
  for (const dir of ["bin", "cmd", path.join("usr", "bin"), path.join("ucrt64", "bin")]) mkdirSync(path.join(root, dir), { recursive: true });
  for (const file of [path.join("bin", "bash.exe"), path.join("usr", "bin", "bash.exe"), path.join("cmd", "git.exe"), path.join("ucrt64", "bin", "git.exe")]) writeFileSync(path.join(root, file), "MZ");
  writeFileSync(path.join(root, "usr", "bin", "msys-2.0.dll"), runtime);
  return root;
}
const FIXED = "MZ\0\x003.6.12\0cannot reserve the cygheap\0";
const UNFIXED = "MZ\0\x003.6.12\0NtCreateDirectoryObject\0";

/** A disk holding only these files, compared without case, as Windows does. */
const disk = (...files: string[]): ToolInstallationReader => {
  const known = new Set(files.map((file) => file.toLowerCase()));
  return { isFile: (file) => known.has(file.toLowerCase()), isDirectory: () => false, readText: () => undefined, list: () => [], isLink: () => false, resolveLink: () => undefined };
};
const GIT = String.raw`D:\Tools\Git`;
const gitFiles = (root: string, prefix = "ucrt64") => [`${root}\\bin\\bash.exe`, `${root}\\usr\\bin\\bash.exe`, `${root}\\usr\\bin\\msys-2.0.dll`, `${root}\\cmd\\git.exe`, `${root}\\${prefix}\\bin\\git.exe`];

describe("the MSYS2 runtime's support for the container", () => {
  // openlore: scenario=TheSameVersionNumberIsToldApart spec=sandbox-runner-bash
  test("TheSameVersionNumberIsToldApart: two runtimes reporting 3.6.12, only the one with the fix is recognised", () => {
    assert.equal(runtimeSupportsContainer(path.join(gitOnDisk("fixed", FIXED), "usr", "bin")), true);
    assert.equal(runtimeSupportsContainer(path.join(gitOnDisk("unfixed", UNFIXED), "usr", "bin")), false);
  });

  test("no runtime, or one that cannot be read, is neither", () => {
    assert.equal(runtimeSupportsContainer(path.join(scratch, "nowhere")), undefined);
    const folder = path.join(scratch, "unreadable");
    mkdirSync(path.join(folder, "msys-2.0.dll"), { recursive: true });
    assert.equal(runtimeSupportsContainer(folder), undefined);
  });

  test("a runtime replaced by an update is read again, even one of the same size", () => {
    const folder = path.join(gitOnDisk("updated", UNFIXED.padEnd(100, "\0")), "usr", "bin");
    const file = path.join(folder, "msys-2.0.dll");
    const installed = new Date("2026-01-01T00:00:00Z");
    utimesSync(file, installed, installed);
    assert.equal(runtimeSupportsContainer(folder), false);
    writeFileSync(file, FIXED.padEnd(100, "\0"));
    const updated = new Date("2026-02-01T00:00:00Z");
    utimesSync(file, updated, updated);
    assert.equal(runtimeSupportsContainer(folder), true);
  });
});

describe("the Git Bash a shell's path names", () => {
  test("bin\\bash.exe and usr\\bin\\bash.exe are the same installation, whatever the case and the slashes", () => {
    const expected = { root: GIT, bash: `${GIT}\\usr\\bin\\bash.exe`, searchPath: [`${GIT}\\usr\\bin`, `${GIT}\\cmd`] };
    for (const shell of [`${GIT}\\bin\\bash.exe`, `${GIT}\\usr\\bin\\bash.exe`, "D:/Tools/Git/bin/bash.exe"]) {
      assert.deepEqual(gitBashInstallation(shell, disk(...gitFiles(GIT))), expected, shell);
    }
    assert.equal(gitBashInstallation(`${GIT}\\BIN\\Bash.EXE`, disk(...gitFiles(GIT)))?.root, GIT);
  });

  test("an MSYS2 install without Git's cmd folder has only its own programs", () => {
    const msys = String.raw`C:\msys64`;
    assert.deepEqual(gitBashInstallation(`${msys}\\usr\\bin\\bash.exe`, disk(`${msys}\\usr\\bin\\bash.exe`, `${msys}\\usr\\bin\\msys-2.0.dll`))?.searchPath, [`${msys}\\usr\\bin`]);
  });

  test("busybox, PowerShell, WSL's bash, a bare name and a bash without the runtime are not one", () => {
    const wsl = String.raw`C:\Windows\System32\bash.exe`;
    const other = String.raw`C:\other\bin\bash.exe`;
    const reader = disk(...gitFiles(GIT), wsl, other, String.raw`C:\bb\sh.exe`);
    for (const shell of [undefined, "bash.exe", wsl, other, String.raw`C:\bb\sh.exe`, String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`, `${GIT}\\usr\\bin\\sh.exe`]) {
      assert.equal(gitBashInstallation(shell, reader), undefined, shell);
    }
  });
});

describe("a command's search path under MXC on Windows", () => {
  const msys64 = String.raw`C:\msys64\usr\bin`;
  const system32 = String.raw`C:\Windows\System32`;
  const reader = disk(...gitFiles(GIT), `${msys64}\\msys-2.0.dll`);
  const pathFor = (shell: string) =>
    confinedEnvironment({ PATH: [msys64, system32, `${GIT}\\usr\\bin`].join(";") }, { root: "D:\\work", tmp: "D:\\tmp\\1", shell, platform: "win32", containerProfileInTmp: true, reader }).PATH;

  // openlore: scenario=AnotherMsysInstallationStaysOut spec=sandbox-runner-bash
  test("AnotherMsysInstallationStaysOut: Git Bash's own programs come first, another MSYS2's not at all", () => {
    assert.equal(pathFor(`${GIT}\\usr\\bin\\bash.exe`), [`${GIT}\\usr\\bin`, `${GIT}\\cmd`, system32].join(";"));
    assert.deepEqual(msysFoldersLeftOut([msys64, `${GIT}\\usr\\bin\\`].join(";"), `${GIT}\\bin\\bash.exe`, reader), [msys64], "the startup line does not name the shell's own");
  });

  test("PowerShell and busybox keep none, as before", () => {
    for (const shell of [String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`, String.raw`C:\bb\sh.exe`]) assert.equal(pathFor(shell), system32, shell);
    assert.deepEqual(msysFoldersLeftOut([msys64, `${GIT}\\usr\\bin`].join(";"), "powershell.exe", reader), [msys64, `${GIT}\\usr\\bin`]);
  });

  test("the installation is readable and never writable, whichever folder holds its native git", () => {
    for (const prefix of ["mingw64", "ucrt64", "clangarm64"]) {
      const shell = `${GIT}\\usr\\bin\\bash.exe`;
      const config = mxcTerminalConfig(
        { root: "D:\\work", allowWrite: true, tmp: "D:\\tmp\\1", shell, shellArgs: ["D:\\tmp\\1\\command.sh"], cwd: "D:\\work", env: {}, home: "C:\\Users\\me", searchPath: [`${GIT}\\usr\\bin`, `${GIT}\\cmd`].join(";"), toolReader: disk(...gitFiles(GIT, prefix)) } as Parameters<typeof mxcTerminalConfig>[0],
      );
      const filesystem = config.filesystem as { readonlyPaths: string[]; readwritePaths: string[] };
      assert.ok(filesystem.readonlyPaths.includes(GIT), `${prefix}: ${JSON.stringify(filesystem)}`);
      assert.ok(!filesystem.readwritePaths.some((entry) => entry.toLowerCase().startsWith(GIT.toLowerCase())), prefix);
    }
  });
});

describe("the runtime's warning about /tmp", () => {
  const WARNING = "bash.exe: warning: could not find /tmp, please create!";
  const through = (...chunks: string[]) => {
    let out = "";
    const filter = withoutMissingTmpWarning((data) => (out += data.toString()));
    for (const chunk of chunks) filter.write(Buffer.from(chunk));
    filter.flush();
    return out;
  };

  test("it is dropped from the start of standard error, whole, in pieces, or without its newline", () => {
    assert.equal(through(`${WARNING}\n`), "");
    assert.equal(through(`${WARNING}\r\nsh: line 2: x\n`), "sh: line 2: x\n");
    assert.equal(through(...`${WARNING}\r\nerror\n`), "error\n", "a byte at a time");
    assert.equal(through(WARNING), "", "the command ended there");
    assert.equal(through(`${WARNING}\r`), "");
  });

  // openlore: scenario=OnlyTheRuntimesWarningIsHidden spec=sandbox-runner-bash
  test("OnlyTheRuntimesWarningIsHidden: the same words anywhere else, and every other output, arrive whole", () => {
    assert.equal(through(`${WARNING}\n${WARNING}\n`), `${WARNING}\n`, "only the first line");
    assert.equal(through(`x\n${WARNING}\n`), `x\n${WARNING}\n`);
    assert.equal(through("warning: could not find /tmp, please create!\n"), "warning: could not find /tmp, please create!\n");
    assert.equal(through(`${WARNING} really\n`), `${WARNING} really\n`);
    assert.equal(through("bash.exe: war"), "bash.exe: war", "a beginning that never became the warning");
    assert.equal(through("bash.exe: warning: other\n", "next\n"), "bash.exe: warning: other\nnext\n");
    assert.equal(through(), "");
  });
});

test("the file bash runs first unsets its variable, and its own path survives bash's expansion", () => {
  assert.match(GIT_BASH_PREPARE, /^unset BASH_ENV\n/);
  assert.equal(bashEnvValue(String.raw`C:\Users\a$b` + "\\`x`\\prepare.sh"), "C:/Users/a\\$b/\\`x\\`/prepare.sh");
});

describe("what is said", () => {
  const silent: ConfinementVerdict = { state: "failed", runner: "mxc", checkedAt: "2026-01-01T00:00:00.000Z", reason: `${CANARY_SILENT} "agent-directory"` };
  const sandboxFor = (bashShell: string) => ({ root: scratch, allowWrite: true, allowBash: true, bashRunner: "mxc", bashShell, readExceptions: [] }) as unknown as SandboxConfig;

  // openlore: scenario=AnOlderGitBashNamesTheRemedy spec=sandbox-runner-bash
  test("AnOlderGitBashNamesTheRemedy: the refusal says it is too old, which version works, and PowerShell", { skip: process.platform !== "win32" && "a Windows path on disk" }, () => {
    const old = sandboxFor(path.join(gitOnDisk("old", UNFIXED), "bin", "bash.exe"));
    const verdict = gitBashVerdict(silent, old, "win32");
    assert.equal(verdict.state, "failed");
    assert.match((verdict as { reason: string }).reason, /too old for this sandbox.*Git for Windows 2\.98 or later.*2\.98\.0-rc1 runs.*powershell\.exe/);
    // Another failure, a working shell, another shell and a fixed Git Bash keep their own words.
    const other = { ...silent, reason: "MXC could not start" } as ConfinementVerdict;
    assert.equal(gitBashVerdict(other, old, "win32"), other);
    const verified: ConfinementVerdict = { state: "verified", runner: "mxc", checkedAt: "t", refused: [], notChecked: [] };
    assert.equal(gitBashVerdict(verified, old, "win32"), verified, "the check decides, never the runtime's words");
    assert.equal(gitBashVerdict(silent, sandboxFor("powershell.exe"), "win32"), silent);
    assert.equal(gitBashVerdict(silent, sandboxFor(path.join(gitOnDisk("new", FIXED), "bin", "bash.exe")), "win32"), silent);
  });

  test("with no shell named, a command is told every shell that works, the Git Bash version included", { skip: process.platform !== "win32" && "elsewhere /bin/bash is the default" }, async () => {
    const ops = confinedBashOperations({ runner: "mxc", root: scratch, allowWrite: true, check: async () => ({ ok: true }) });
    await assert.rejects(ops.exec("true", scratch, { onData: () => {} }), /names no shell.*powershell\.exe.*Git for Windows 2\.98 or later.*busybox/);
  });

  test("a shell removed while the server runs is named, instead of a file MXC cannot name", { skip: process.platform !== "win32" && "a Windows path on disk" }, async () => {
    const git = gitOnDisk("removed", FIXED);
    const ops = confinedBashOperations({ runner: "mxc", shell: path.join(git, "bin", "bash.exe"), root: scratch, allowWrite: true, check: async () => ({ ok: true }) });
    rmSync(git, { recursive: true });
    await assert.rejects(ops.exec("true", scratch, { onData: () => {} }), (error: Error) => error.message.includes(path.join(git, "usr", "bin", "bash.exe")) && /no longer there.*sandbox\.bashShell/.test(error.message));
  });

  // openlore: scenario=AFixedRuntimeIsNotBlamed spec=sandbox-runner-bash
  test("AFixedRuntimeIsNotBlamed: the note names the program, and blames its runtime only when that is the cause", () => {
    const perl = String.raw`C:\Program Files\Git\usr\bin\perl.exe`;
    const fixed = msysNote(perl, true);
    assert.ok(fixed.includes(perl));
    assert.doesNotMatch(fixed, /too old|cannot|none of them|1061/);
    assert.match(msysNote(perl, false), /too old to start in this sandbox.*mxc#1061.*Git for Windows 2\.98 or later.*native/);
    assert.doesNotMatch(msysNote(perl, undefined), /too old/, "a runtime that cannot be read is not judged");
  });

  // openlore: scenario=MkdirsLimitIsToldOnlyWhereItExists spec=sandbox-runner-bash
  test("MkdirsLimitIsToldOnlyWhereItExists: the shell's description holds the advice only where mkdir -p was refused", { skip: process.platform !== "win32" && "MXC's process container is Windows'" }, async () => {
    for (const [name, answer, told] of [["refusing", "PI_OUTPOST_MKDIR refused\r\n", true], ["allowing", "PI_OUTPOST_MKDIR works\n", false]] as const) {
      const bash = path.join(gitOnDisk(name, FIXED), "usr", "bin", "bash.exe");
      // The Windows of the scenario: what its shell answered when it was tried.
      assert.equal(await mkdirRefusesAbsolutePaths(bash, async () => answer), told);
      const tools = await createSandboxedTools(sandboxFor(path.join(scratch, name, "bin", "bash.exe")));
      const shell = tools.find((tool) => tool.name === "bash");
      assert.ok(shell, "the shell is there on both");
      assert.equal((shell.promptGuidelines ?? []).includes(MKDIR_ADVICE), told, name);
    }
  });

  test("mkdir -p is tried once per shell, and again when the shell gave no answer", async () => {
    let asked = 0;
    const run = (answer: () => Promise<string>) => mkdirRefusesAbsolutePaths(String.raw`X:\once\bash.exe`, () => (asked++, answer()));
    assert.equal(await run(() => Promise.reject(new Error("did not start"))), false);
    assert.equal(await run(async () => "PI_OUTPOST_MKDIR refused\n"), true);
    assert.equal(await run(async () => "PI_OUTPOST_MKDIR works\n"), true, "the first answer stands");
    assert.equal(asked, 2);
  });
});
