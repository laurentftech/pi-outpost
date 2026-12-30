/**
 * Git Bash as the agent's shell under MXC's real container (Windows 11, tier 1): the operations
 * pi-outpost hands to pi's `bash`, run by a real Git for Windows 2.98 or later.
 *
 * Only where `MXC_GIT_BASH` names that installation's folder; CI's `mxc-windows` job fetches one and
 * sets it (`scripts/mxc-windows/test.ps1`). Once it is set, a missing Git or sandbox is a failure.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { confinedBashOperations, type ConfinedBashOptions } from "../src/confinedBash.ts";
import type { SandboxConfig } from "../src/config.ts";
import { agentShellVerdict, buildTerminalConfinement } from "../src/confinementStatus.ts";
import { startEgressProxy } from "../src/egressProxy.ts";
import { MKDIR_PROBE, mkdirRefusesAbsolutePaths, runtimeSupportsContainer } from "../src/gitBash.ts";
import { mxcSdk, runThroughSdk, sdkRequest, type MxcWireRequest } from "../src/mxcSdk.ts";
import { confinedEnvironment } from "../src/terminalSandbox.ts";

const GIT = process.env.MXC_GIT_BASH;
const RUNNER = process.env.MXC_EXEC ?? "mxc";
const skip = process.platform !== "win32" ? "MXC's process container is Windows'" : !GIT ? "MXC_GIT_BASH does not name a Git for Windows 2.98 or later" : false;

const slash = (file: string) => file.replaceAll("\\", "/");

describe("Git Bash under MXC's real container", { skip }, () => {
  let base: string;
  let root: string;
  const launcher = path.join(GIT ?? "", "bin", "bash.exe");
  const real = path.join(GIT ?? "", "usr", "bin", "bash.exe");

  before(async () => {
    base = await realpath(await mkdtemp(path.join(tmpdir(), "git-bash-mxc-")));
    root = path.join(base, "app");
    await mkdir(path.join(base, "other"), { recursive: true });
    await mkdir(root);
    await writeFile(path.join(base, "other", "secret.txt"), "other-secret");
    execFileSync("git", ["init", "-q", root]);
  });
  after(async () => {
    if (base) await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  async function bash(command: string, options: Partial<ConfinedBashOptions> & { signal?: AbortSignal } = {}) {
    const { signal, ...rest } = options;
    const ops = confinedBashOperations({ runner: RUNNER, shell: launcher, root, allowWrite: true, ...rest });
    let output = "";
    const { exitCode } = await ops.exec(command, root, { onData: (data) => (output += data.toString()), signal, timeout: 60 });
    return { output, exitCode };
  }
  const sandbox = (bashShell: string) => ({ root, allowWrite: true, allowBash: true, bashRunner: RUNNER, bashShell }) as SandboxConfig;

  // openlore: scenario=OnWindowsGitBashRunsConfined spec=sandbox-runner-bash
  test("OnWindowsGitBashRunsConfined: a pipe, a subshell, a substitution, a background job, and the exit status", async () => {
    const { output, exitCode } = await bash(
      [`printf 'b\\na\\n' | sort | head -1`, `(cd / && echo "subshell $BASH_SUBSHELL")`, `echo "substitution $(echo done | tr a-z A-Z)"`, `{ sleep 0.2; echo background; } &`, `wait`, `[[ x == x ]] && echo "$BASH_VERSION"`, `exit 3`].join("\n"),
    );
    assert.equal(exitCode, 3, output);
    assert.match(output, /^a\nsubshell 1\nsubstitution DONE\nbackground\n5\./, "in order, with nothing before");
  });

  // openlore: scenario=EitherGitBashPathWorks spec=sandbox-runner-bash
  test("EitherGitBashPathWorks: bin\\bash.exe and usr\\bin\\bash.exe both run cat and this Git's git", async () => {
    assert.ok(!launcher.toLowerCase().startsWith("c:\\program files"), "outside Program Files, which every command can read anyway");
    const version = execFileSync(path.join(GIT!, "cmd", "git.exe"), ["--version"], { encoding: "utf8" }).trim();
    await writeFile(path.join(root, "read.txt"), "the-file\n");
    for (const shell of [launcher, real]) {
      const { output, exitCode } = await bash("cat read.txt && git --version", { shell });
      assert.equal(exitCode, 0, output);
      assert.equal(output, `the-file\n${version}\n`, shell);
    }
  });

  // openlore: scenario=GitBashStaysConfined spec=sandbox-runner-bash
  test("GitBashStaysConfined: a file beside the root, a write there, a write in Git's folder and an unlisted host are refused", async () => {
    const beside = path.join(base, "other");
    const proxy = await startEgressProxy({ allowedHosts: ["registry.npmjs.org"] });
    try {
      const { output } = await bash(
        [
          `cat "${slash(path.join(beside, "secret.txt"))}"; echo "read=$?"`,
          `(echo x > "${slash(path.join(beside, "written.txt"))}"); echo "write=$?"`,
          `(echo x > "${slash(path.join(GIT!, "usr", "bin", "written.txt"))}"); echo "git=$?"`,
          `curl -sS -m 20 -o /dev/null https://example.com/; echo "proxied=$?"`,
          `curl -sS -m 5 --noproxy '*' -o /dev/null https://1.1.1.1/; echo "direct=$?"`,
          `echo inside > inside.txt; echo "inside=$?"`,
        ].join("\n"),
        { networkProxy: proxy, allowedHosts: ["registry.npmjs.org"] },
      );
      for (const attempt of ["read", "write", "git", "proxied", "direct"]) assert.match(output, new RegExp(`^${attempt}=[1-9]`, "m"), `${attempt}: ${output}`);
      assert.match(output, /^inside=0$/m, "the project itself is writable, so the refusals are the sandbox's");
      assert.match(output, /network refused: example\.com/);
      assert.doesNotMatch(output, /other-secret/);
      assert.ok(!existsSync(path.join(beside, "written.txt")) && !existsSync(path.join(GIT!, "usr", "bin", "written.txt")));
    } finally {
      await proxy.close();
    }
  });

  // openlore: scenario=AShellHookRunsInACommit spec=sandbox-runner-bash
  test("AShellHookRunsInACommit: a #!/bin/sh pre-commit hook with a pipe runs, and the commit is made", async () => {
    const hook = path.join(root, ".git", "hooks", "pre-commit");
    await mkdir(path.dirname(hook), { recursive: true });
    await writeFile(hook, `#!/bin/sh\necho hook-ran | tr a-z A-Z\n`);
    await chmod(hook, 0o755);
    // CI's runner is elevated: its files belong to Administrators, whom the container's user is not.
    const { output, exitCode } = await bash(`git -c safe.directory=* -c user.name=Tester -c user.email=tester@example.com -c commit.gpgsign=false commit -q --allow-empty -m from-git-bash`, {
      // `.git` is held read-only: a commit takes a grant, as the agent asks one.
      grants: () => ({ hosts: [], directories: [{ path: path.join(root, ".git"), access: "write" as const }] }),
    });
    assert.equal(exitCode, 0, output);
    assert.match(output, /^HOOK-RAN$/m);
    assert.equal(execFileSync("git", ["-C", root, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim(), "from-git-bash");
  });

  // openlore: scenario=CancellingEndsGitBash spec=sandbox-runner-bash
  test("CancellingEndsGitBash: a cancelled sleep ends promptly, and nothing of this Git is left running", async () => {
    const running = () =>
      execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object ExecutablePath"], { encoding: "utf8" })
        .split(/\r?\n/)
        .filter((file) => file.toLowerCase().startsWith(GIT!.toLowerCase() + "\\"));
    const controller = new AbortController();
    let started!: () => void;
    const speaking = new Promise<void>((resolve) => (started = resolve));
    const ops = confinedBashOperations({ runner: RUNNER, shell: launcher, root, allowWrite: true });
    const ending = assert.rejects(ops.exec("echo ready; sleep 60 | cat", root, { onData: () => started(), signal: controller.signal, timeout: 90 }), /^Error: aborted$/);
    await speaking;
    assert.ok(running().length > 0, "the sleep is seen while it runs");
    const cancelled = Date.now();
    controller.abort();
    await ending;
    assert.ok(Date.now() - cancelled < 10_000, "the call ended promptly");
    let left = running();
    for (let i = 0; i < 10 && left.length > 0; i++) left = running();
    assert.deepEqual(left, []);
  });

  // openlore: scenario=GitBashWritesInTmp spec=sandbox-runner-bash
  // openlore: scenario=TmpDoesNotOutliveItsCommand spec=sandbox-runner-bash
  test("GitBashWritesInTmp, TmpDoesNotOutliveItsCommand: /tmp is there without a warning, and gone with its command", async () => {
    const files = await readdir(root);
    const first = await bash(`echo kept > /tmp/a && cat /tmp/a && mktemp /tmp/x.XXXX`);
    assert.equal(first.exitCode, 0, first.output);
    assert.match(first.output, /^kept\n\/tmp\/x\.\w{4}\n$/, "the command's output and nothing else");
    const second = await bash(`ls -A /tmp; [ -e /tmp/a ] || echo absent`);
    assert.equal(second.output, "absent\n");
    assert.deepEqual(await readdir(root), files, "nothing of it in the project");
  });

  // openlore: scenario=PreparingTmpChangesNothingElse spec=sandbox-runner-bash
  test("PreparingTmpChangesNothingElse: the error names line 2, the exit status is 7, and no variable is left", async () => {
    const { output, exitCode } = await bash(`echo "env=\${BASH_ENV-none}"\nno-such-program\nexit 7`);
    assert.equal(exitCode, 7, output);
    assert.match(output, /^env=none$/m);
    assert.match(output, /line 2: no-such-program: command not found/);
    assert.doesNotMatch(output, /could not find \/tmp/);
  });

  // openlore: scenario=OnlyTheRuntimesWarningIsHidden spec=sandbox-runner-bash
  test("OnlyTheRuntimesWarningIsHidden: the same words printed by the command arrive, on either stream", async () => {
    const words = "warning: could not find /tmp, please create!";
    const { output } = await bash(`echo "${words}"; echo "bash.exe: ${words}" >&2`);
    assert.equal(output.split(words).length - 1, 2, output);
  });

  // openlore: scenario=MkdirsLimitIsToldOnlyWhereItExists spec=sandbox-runner-bash
  test("MkdirsLimitIsToldOnlyWhereItExists: what is said of mkdir -p is what it does here, and the shell runs either way", async () => {
    const refused = await mkdirRefusesAbsolutePaths(real, async (command) => (await bash(command)).output);
    const { output } = await bash(`mkdir -p "$PWD/deep/er" 2>/dev/null; [ -d deep/er ] && echo made; mkdir -p rela/tive && echo relative`);
    assert.equal(output, refused ? "relative\n" : "made\nrelative\n");
  });

  test("where the folders above the project may not be entered, as on Windows before November 2026, the probe says so", async () => {
    const loaded = await mxcSdk();
    assert.ok("sdk" in loaded, "MXC's SDK loads");
    const probe = async (closed: boolean) => {
      const tmp = await mkdtemp(path.join(base, "probe-"));
      const env = confinedEnvironment(process.env, { root, tmp, shell: real, platform: "win32", containerProfileInTmp: true });
      const wire = buildTerminalConfinement({ runner: RUNNER, root, allowWrite: true }).policy({ tmp, shell: real, shellArgs: ["-c", MKDIR_PROBE], cwd: root, env }, 0) as MxcWireRequest & { processContainer: { filesystem: { enumeratePaths: string[] } } };
      if (closed) wire.processContainer.filesystem.enumeratePaths = [];
      let output = "";
      await runThroughSdk(loaded.sdk, sdkRequest(wire), { onData: (data) => (output += data.toString()), timeoutMs: 30_000, timeout: 30 });
      return output;
    };
    assert.match(await probe(true), /^PI_OUTPOST_MKDIR refused$/m);
    assert.match(await probe(false), /^PI_OUTPOST_MKDIR (?:works|refused)$/m, "this Windows' own answer");
  });

  test("the confinement check passes, at 2.98's runtime", async () => {
    assert.equal(runtimeSupportsContainer(path.dirname(real)), true);
    const verdict = await agentShellVerdict(sandbox(launcher), {});
    assert.equal(verdict.state, "verified", JSON.stringify(verdict));
  });

  // openlore: scenario=AWorkingGitBashIsNeverRefusedByDetection spec=sandbox-runner-bash
  test("AWorkingGitBashIsNeverRefusedByDetection: a runtime that works and is not recognised runs all the same", async () => {
    // The same Git, with one letter of the recognised words changed in a copy of its runtime.
    const copy = path.join(base, "unrecognised");
    const usrBin = path.join(copy, "usr", "bin");
    await mkdir(usrBin, { recursive: true });
    await cp(path.join(GIT!, "etc"), path.join(copy, "etc"), { recursive: true });
    const programs = /^(?:msys-.*\.dll|(?:bash|cat|env|grep|head|kill|mkdir|echo|cygpath)\.exe)$/i;
    for (const file of await readdir(path.dirname(real))) if (programs.test(file)) await cp(path.join(path.dirname(real), file), path.join(usrBin, file));
    const runtime = await readFile(path.join(usrBin, "msys-2.0.dll"));
    const words = runtime.indexOf("cannot reserve the cygheap");
    assert.ok(words > 0);
    runtime.write("X", words);
    await writeFile(path.join(usrBin, "msys-2.0.dll"), runtime);
    assert.equal(runtimeSupportsContainer(usrBin), false, "it is taken for an old one");
    const shell = path.join(usrBin, "bash.exe");
    const verdict = await agentShellVerdict(sandbox(shell), {});
    assert.equal(verdict.state, "verified", JSON.stringify(verdict));
    assert.equal((await bash("echo runs", { shell })).output, "runs\n");
  });

  // openlore: scenario=AnOlderGitBashNamesTheRemedy spec=sandbox-runner-bash
  const installed = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git");
  const old = runtimeSupportsContainer(path.join(installed, "usr", "bin")) === false;
  test("AnOlderGitBashNamesTheRemedy: a real older Git Bash is refused with the version to install", { skip: old ? false : "the Git installed here is not older than 2.98" }, async () => {
    const shell = path.join(installed, "bin", "bash.exe");
    const verdict = await agentShellVerdict(sandbox(shell), {});
    assert.equal(verdict.state, "failed", JSON.stringify(verdict));
    assert.match((verdict as { reason: string }).reason, /too old for this sandbox.*Git for Windows 2\.98 or later.*2\.98\.0-rc1 runs.*powershell\.exe/);
    const { output, exitCode } = await bash("echo never", { shell });
    assert.notEqual(exitCode, 0);
    assert.doesNotMatch(output, /^never$/m);
    assert.match(output, /too old for this sandbox/);
    assert.doesNotMatch(output, /git started an MSYS2 program/, "the shell failed, not a helper of git's");
  });
});
