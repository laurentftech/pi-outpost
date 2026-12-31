import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { CONFINED_POWERSHELL_ARGS, TERMINAL_KILL_GRACE_MS, TerminalManager as RealTerminalManager, bashOnPath, findWindowsGitBash, resetGitBashCache, setPtyModuleForTesting, terminalEnvironment, withTemporaryDirectoryRestored } from "../src/terminalManager.ts";
import type { WebSocket } from "ws";
import { envWithoutCoverageSink } from "./childEnv.mjs";

/**
 * Every manager a test makes, closed after it whatever the test did.
 *
 * These tests spawn real shells. One left running keeps its pty open, and the test
 * file's process then never exits — a CI job that hangs with nothing failing.
 */
const managers: RealTerminalManager[] = [];
class TerminalManager extends RealTerminalManager {
  constructor() {
    super();
    managers.push(this);
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("TerminalManager", () => {
  afterEach(() => {
    for (const manager of managers.splice(0)) manager.closeAll();
  });

  test("getDefaultShell returns a valid shell path and args", () => {
    const manager = new TerminalManager();
    const { shell, args } = manager.getDefaultShell();

    assert.ok(typeof shell === "string" && shell.length > 0);
    assert.ok(Array.isArray(args));
    if (process.platform !== "win32") {
      assert.deepEqual(args, ["-l"]);
    }
  });

  test("getDefaultShell respects explicit shell and shellArgs options", () => {
    const manager = new TerminalManager();
    const custom = manager.getDefaultShell({ shell: "/bin/sh", shellArgs: ["-e"] });
    assert.equal(custom.shell, "/bin/sh");
    assert.deepEqual(custom.args, ["-e"]);
  });

  // openlore: scenario=OnWindowsTheConfinedShellIsPowerShell spec=terminal
  test("a confined terminal on Windows opens PowerShell, not Git Bash", { skip: process.platform !== "win32" && "Windows shell selection" }, () => {
    const manager = new TerminalManager();
    const confined = manager.getDefaultShell({ confined: true });
    assert.match(confined.shell, /powershell\.exe$|cmd\.exe$/i, `a confined shell must not be Git Bash: ${confined.shell}`);
    assert.doesNotMatch(confined.shell, /bash\.exe$/i);
    // Confined, PowerShell starts with its progress bars off (drawing one is refused there)
    // and its execution policy given (reading it from the registry is refused there).
    if (/powershell\.exe$/i.test(confined.shell)) {
      assert.deepEqual(confined.args, ["-ExecutionPolicy", "RemoteSigned", "-NoExit", "-Command", "$ProgressPreference='SilentlyContinue'"]);
    }
    // A shell the user names keeps the arguments the user gave, confined or not.
    assert.deepEqual(manager.getDefaultShell({ confined: true, shell: confined.shell }).args, []);
    // An explicit choice still wins, confined or not.
    assert.equal(manager.getDefaultShell({ confined: true, shell: "C:\\tools\\sh.exe" }).shell, "C:\\tools\\sh.exe");
  });

  // openlore: scenario=NoRunnerConfiguredKeepsTodaysTerminal spec=terminal
  test("without a runner, the shell itself is spawned, with the server's environment, unconfined", async () => {
    const spawned: Array<{ file: string; args: string[]; env: Record<string, string | undefined> }> = [];
    const fakePty = {
      spawn: (file: string, args: string[], options: { env: Record<string, string | undefined> }) => {
        spawned.push({ file, args, env: options.env });
        return { pid: 0, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), kill() {}, resize() {}, write() {} };
      },
    };
    setPtyModuleForTesting(fakePty as unknown as Parameters<typeof setPtyModuleForTesting>[0]);
    const saved = process.env.PI_OUTPOST_TERMINAL_PROBE;
    process.env.PI_OUTPOST_TERMINAL_PROBE = "server-variable";
    try {
      const manager = new TerminalManager();
      const session = await manager.open({} as WebSocket, "plain", process.cwd(), 80, 24, () => {}, () => {}, { shell: "/bin/sh", shellArgs: ["-l"] });
      assert.equal(session.confined, undefined, "marked confined without a runner");
      assert.deepEqual(spawned.map(({ file, args }) => ({ file, args })), [{ file: "/bin/sh", args: ["-l"] }], "something other than the shell was spawned");
      assert.equal(spawned[0].env.PI_OUTPOST_TERMINAL_PROBE, "server-variable", "the server's environment did not reach the shell, as it always has");
      manager.closeAll();
    } finally {
      setPtyModuleForTesting(null);
      if (saved === undefined) delete process.env.PI_OUTPOST_TERMINAL_PROBE;
      else process.env.PI_OUTPOST_TERMINAL_PROBE = saved;
    }
  });

  test("on Linux confinement does not change the shell; on macOS the confined shell is not a login shell", () => {
    const manager = new TerminalManager();
    if (process.platform === "win32") return;
    const confined = manager.getDefaultShell({ confined: true });
    assert.equal(confined.shell, manager.getDefaultShell().shell);
    // A login shell's path_helper would put Apple's xcrun shim ahead of the real git again.
    assert.deepEqual(confined.args, process.platform === "darwin" ? ["-i"] : ["-l"]);
    assert.deepEqual(manager.getDefaultShell({ confined: true, shell: "/bin/zsh" }).args, process.platform === "darwin" ? ["-i"] : ["-l"]);
    assert.deepEqual(manager.getDefaultShell({ confined: true, shell: "/bin/zsh", shellArgs: ["-l"] }).args, ["-l"], "arguments named in the configuration are kept");
  });

  test("findWindowsGitBash and Windows shell fallback resolution", () => {
    const manager = new TerminalManager();
    if (process.platform !== "win32") {
      assert.equal(findWindowsGitBash(), undefined);
      assert.equal(findWindowsGitBash("/nonexistent/git"), undefined);
    } else {
      const defaultShell = manager.getDefaultShell();
      assert.ok(typeof defaultShell.shell === "string" && defaultShell.shell.length > 0);
      assert.ok(
        defaultShell.shell.toLowerCase().endsWith("bash.exe") ||
        defaultShell.shell.toLowerCase().endsWith("powershell.exe") ||
        defaultShell.shell.toLowerCase().endsWith("pwsh.exe") ||
        defaultShell.shell.toLowerCase().endsWith("cmd.exe"),
      );
      const bash = findWindowsGitBash("C:\\nonexistent\\path\\to\\git.exe");
      assert.ok(bash === undefined || typeof bash === "string");
    }
  });

  // openlore: scenario=WslBashIsNotGitBash spec=terminal
  test("WslBashIsNotGitBash: a bash.exe on the PATH is a candidate unless it is one of WSL's launchers", () => {
    const pathEnv = [
      "C:\\WINDOWS\\system32",
      "C:\\Windows\\Sysnative\\",
      "\"C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\"",
      "D:\\tools\\git\\bin",
      "relative\\bin",
      "",
      "C:\\msys64\\usr\\bin",
    ].join(";");
    assert.deepEqual(bashOnPath(pathEnv, "C:\\Windows", "C:\\Users\\me\\AppData\\Local"), ["D:\\tools\\git\\bin\\bash.exe", "C:\\msys64\\usr\\bin\\bash.exe"]);
    assert.deepEqual(bashOnPath(undefined, "C:\\Windows", undefined), []);
    // Without SystemRoot nothing is known to be a launcher: every absolute entry stays.
    assert.deepEqual(bashOnPath("C:\\Windows\\System32", undefined, undefined), ["C:\\Windows\\System32\\bash.exe"]);
  });

  // A WSL that works answers "GNU bash" from System32\bash.exe. Git's own bash, copied with its DLLs
  // into a System32 under a SystemRoot of the test's, plays it: it answers the same, and must be
  // passed over, while the same copy elsewhere on the PATH is taken.
  const gitUsrBin = [process.env.ProgramFiles, process.env.ProgramW6432].filter(Boolean).map((base) => path.join(base!, "Git", "usr", "bin")).find((dir) => existsSync(path.join(dir, "bash.exe")));
  // openlore: scenario=WslBashIsNotGitBash spec=terminal
  test("WslBashIsNotGitBash: Git Bash detection passes over a bash.exe in System32 that answers as bash, and takes one elsewhere on the PATH", { skip: process.platform !== "win32" ? "Windows only" : !gitUsrBin ? "needs Git for Windows to play the launcher" : false }, () => {
    const root = mkdtempSync(path.join(tmpdir(), "wsl-bash-"));
    const copyBash = (dir: string) => {
      mkdirSync(dir, { recursive: true });
      for (const name of readdirSync(gitUsrBin!).filter((file) => file === "bash.exe" || file.endsWith(".dll"))) copyFileSync(path.join(gitUsrBin!, name), path.join(dir, name));
    };
    const saved = Object.fromEntries(["PATH", "Path", "SystemRoot", "LOCALAPPDATA", "ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"].map((name) => [name, process.env[name]]));
    try {
      const launcher = path.join(root, "Windows", "System32");
      const elsewhere = path.join(root, "tools", "bin");
      copyBash(launcher);
      copyBash(elsewhere);
      for (const name of ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"]) process.env[name] = path.join(root, "no-program-files");
      process.env.LOCALAPPDATA = path.join(root, "no-local-app-data");
      process.env.SystemRoot = path.join(root, "Windows");
      delete process.env.Path;
      process.env.PATH = launcher;
      resetGitBashCache();
      assert.equal(findWindowsGitBash(), undefined, "the launcher answers as bash and is still passed over");
      process.env.PATH = [launcher, elsewhere].join(";");
      resetGitBashCache();
      assert.equal(findWindowsGitBash(), path.join(elsewhere, "bash.exe"), "the same bash elsewhere on the PATH is taken");
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      resetGitBashCache();
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  test("open, write, resize, and close terminal lifecycle", async () => {
    const manager = new TerminalManager();
    const fakeSocket = {} as WebSocket;

    let receivedData = "";
    const onData = (_id: string, data: string) => {
      receivedData += data;
    };

    let exitCodeReported: number | undefined;
    const onExit = (_id: string, code?: number) => {
      exitCodeReported = code;
    };

    const session = await manager.open(
      fakeSocket,
      "test-term-1",
      process.cwd(),
      80,
      24,
      onData,
      onExit,
    );

    assert.equal(session.terminalId, "test-term-1");
    assert.equal(session.socket, fakeSocket);
    assert.ok(session.ptyProcess);

    // Test resize
    const resized = manager.resize(fakeSocket, "test-term-1", 100, 30);
    assert.equal(resized, true);

    // Test write echo
    const wrote = manager.write(fakeSocket, "test-term-1", "echo hello-terminal-test\n");
    assert.equal(wrote, true);

    // Wait a bit for output
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.ok(receivedData.length > 0);

    // Test getCwd
    const cwd = await manager.getCwd(fakeSocket, "test-term-1");
    assert.ok(typeof cwd === "string" && cwd.length > 0);

    // Close
    const closed = manager.close(fakeSocket, "test-term-1");
    assert.equal(closed, true);

    // Writing to closed session returns false
    const wroteAfterClose = manager.write(fakeSocket, "test-term-1", "echo after\n");
    assert.equal(wroteAfterClose, false);
  });

  test("node-pty still has what closing a terminal safely relies on", { skip: process.platform !== "win32" && "Windows consoles" }, async () => {
    const manager = new TerminalManager();
    let said = () => {};
    const ready = new Promise<void>((resolve) => (said = resolve));
    const { ptyProcess } = await manager.open({} as WebSocket, "agent", process.cwd(), 80, 24, () => said(), () => {});
    await ready;
    const agent = (ptyProcess as unknown as { _agent: Record<string, unknown> })._agent;
    assert.equal(typeof agent.kill, "function");
    assert.equal(typeof agent._getConsoleProcessList, "function");
    assert.ok((agent.innerPid as number) > 0);
    assert.ok("exitCode" in agent && agent.exitCode === undefined);
    assert.equal(typeof (agent.inSocket as { destroy?: unknown }).destroy, "function");
    assert.equal((agent.outSocket as { destroyed?: unknown }).destroyed, false);
  });

  for (const ending of ["left open", "just closed"]) {
    test(`a process exits with terminals ${ending}`, { timeout: 60_000 }, async () => {
      // Hanging takes bad timing, so what prevents it is checked too, after the manager's own exit listener.
      const script = `
        const { TerminalManager } = await import(${JSON.stringify(new URL("../src/terminalManager.ts", import.meta.url).href)});
        const manager = new TerminalManager();
        const agents = [];
        await Promise.all(["a", "b", "c"].map((id) => new Promise((said) =>
          manager.open({}, id, process.cwd(), 80, 24, said, () => {}).then(({ ptyProcess }) => agents.push(ptyProcess._agent)))));
        process.on("exit", () => { if (process.platform === "win32" && !agents.every((agent) => agent.outSocket.destroyed)) process.exitCode = 8; });
        ${ending === "just closed" ? `manager.closeAll();
        while (process.platform === "win32" && !agents[0].inSocket.destroyed) await new Promise(setImmediate);` : ""}
        process.exit(7);`;
      // A file, not `-e`: node-pty's own worker and helper inherit Node's options, and refuse those of an inline script.
      const dir = mkdtempSync(path.join(tmpdir(), "terminals-exit-"));
      const file = path.join(dir, "child.mjs");
      writeFileSync(file, script);
      try {
        const run = spawn(process.execPath, ["--import", "tsx/esm", file], { cwd: path.join(import.meta.dirname, ".."), env: envWithoutCoverageSink(), stdio: ["ignore", "ignore", "pipe"] });
        let said = "";
        run.stderr.on("data", (data) => (said += data));
        const stuck = setTimeout(() => run.kill("SIGKILL"), 30_000);
        const [code, signal] = await once(run, "exit");
        clearTimeout(stuck);
        assert.equal(code, 7, `8: a terminal's output was still held; a signal: it never exited. ${code ?? signal} ${said}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  test("isolates terminals strictly per socket", async () => {
    const manager = new TerminalManager();
    const socketA = { id: "a" } as unknown as WebSocket;
    const socketB = { id: "b" } as unknown as WebSocket;

    await manager.open(socketA, "term-1", process.cwd(), 80, 24, () => {}, () => {});
    await manager.open(socketB, "term-1", process.cwd(), 80, 24, () => {}, () => {});

    // Socket A cannot write to or inspect socket B's terminal, and vice-versa
    assert.equal(manager.write(socketA, "term-1", "echo a\n"), true);
    assert.equal(manager.write(socketB, "term-1", "echo b\n"), true);

    // Socket A cannot close a nonexistent or other socket's terminal
    const socketC = { id: "c" } as unknown as WebSocket;
    assert.equal(manager.write(socketC, "term-1", "hi"), false);
    assert.equal(manager.close(socketC, "term-1"), false);

    manager.closeAllForSocket(socketA);

    assert.equal(manager.write(socketA, "term-1", "hi"), false);
    assert.equal(manager.write(socketB, "term-1", "hi"), true);

    manager.closeAll();
  });

  test("sequential reopen preserves reachability and does not leak orphan sessions", async () => {
    const manager = new TerminalManager();
    const socket = {} as WebSocket;

    await manager.open(socket, "reopen-id", process.cwd(), 80, 24, () => {}, () => {});
    await manager.open(socket, "reopen-id", process.cwd(), 80, 24, () => {}, () => {});

    // Wait for previous session to terminate and trigger its exit callback
    await new Promise((resolve) => setTimeout(resolve, 200));

    // Second session must remain active and reachable
    assert.equal(manager.write(socket, "reopen-id", "echo alive\n"), true);
    assert.equal(manager.close(socket, "reopen-id"), true);
  });

  test("concurrent same-tick opens serialize cleanly without leaking orphan processes", async () => {
    const manager = new TerminalManager();
    const socket = {} as WebSocket;

    // Dispatch two opens in the exact same event loop tick (React StrictMode scenario)
    await Promise.all([
      manager.open(socket, "tick-id", process.cwd(), 80, 24, () => {}, () => {}),
      manager.open(socket, "tick-id", process.cwd(), 80, 24, () => {}, () => {}),
    ]);

    await new Promise((resolve) => setTimeout(resolve, 200));

    // The final session must be reachable and clean up without issue
    assert.equal(manager.write(socket, "tick-id", "echo same-tick\n"), true);
    assert.equal(manager.close(socket, "tick-id"), true);
  });

  test("a shell that ignores SIGHUP is killed outright after the grace period", { skip: process.platform === "win32" && "ConPTY takes no signals" }, async () => {
    const manager = new TerminalManager();
    const socket = {} as WebSocket;
    const session = await manager.open(socket, "hup", process.cwd(), 80, 24, () => {}, () => {}, {
      shell: "/bin/bash",
      shellArgs: ["-c", "trap '' HUP; while :; do sleep 1; done"],
    });
    const pid = session.ptyProcess.pid;
    // Long enough for bash to have installed the trap before it is sent SIGHUP.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(manager.close(socket, "hup"), true);

    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.ok(alive(pid), "the shell survived SIGHUP, so this exercises the escalation");

    const deadline = Date.now() + TERMINAL_KILL_GRACE_MS + 3_000;
    while (alive(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(!alive(pid), "and it is gone once the grace period has passed");
  });

  test("a shell that exits on its own reports its code and is forgotten", async () => {
    const manager = new TerminalManager();
    const socket = {} as WebSocket;
    // node as the "shell": the same on every platform, and it exits when told to.
    const exited = new Promise<{ id: string; code?: number }>((resolve) => {
      void manager.open(socket, "self-exit", process.cwd(), 80, 24, () => {}, (id, code) => resolve({ id, code }), {
        shell: process.execPath,
        shellArgs: ["-e", "setTimeout(() => process.exit(3), 200)"],
      });
    });
    assert.deepEqual(await exited, { id: "self-exit", code: 3 });
    assert.equal(manager.write(socket, "self-exit", "x"), false, "nothing is left to write to");
    assert.equal(manager.resize(socket, "self-exit", 80, 24), false);
    assert.equal(await manager.getCwd(socket, "self-exit"), undefined);
    assert.equal(manager.close(socket, "self-exit"), false, "it was already removed");
  });

  test("a terminal id the socket does not hold is refused by every operation", async () => {
    const manager = new TerminalManager();
    const socket = {} as WebSocket;
    await manager.open(socket, "held", process.cwd(), 80, 24, () => {}, () => {});
    try {
      assert.equal(manager.resize(socket, "not-held", 80, 24), false);
      assert.equal(await manager.getCwd(socket, "not-held"), undefined);
      assert.equal(manager.close(socket, "not-held"), false);
      assert.equal(manager.write(socket, "held", "echo still\n"), true, "the held terminal is untouched");
    } finally {
      // A live ConPTY keeps the test process alive on Windows: the file would never finish.
      manager.close(socket, "held");
    }
  });
});

describe("terminalEnvironment", () => {
  // openlore: scenario=TheTerminalKeepsTheUsersAgentDirectory spec=sandbox-delegated-bash
  test("puts back what the user started the server with, and drops what they did not set", () => {
    const server = { PATH: "/usr/bin", PI_CODING_AGENT_DIR: "/srv/outpost-agent" };
    assert.equal(terminalEnvironment(server, { PI_CODING_AGENT_DIR: "/home/me/.pi/agent" }).PI_CODING_AGENT_DIR, "/home/me/.pi/agent");
    const unset = terminalEnvironment(server, { PI_CODING_AGENT_DIR: undefined });
    assert.equal("PI_CODING_AGENT_DIR" in unset, false);
    assert.equal(unset.PATH, "/usr/bin");
    assert.equal(unset.TERM, "xterm-256color");
  });
});

// openlore: scenario=OnWindowsTheTerminalHasAWritableTemp spec=terminal
describe("withTemporaryDirectoryRestored", () => {
  test("PowerShell's start command restores TEMP, TMP and LOCALAPPDATA first, keeping what it already ran", () => {
    const args = withTemporaryDirectoryRestored("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe", CONFINED_POWERSHELL_ARGS);
    assert.deepEqual(args.slice(0, -1), CONFINED_POWERSHELL_ARGS.slice(0, -1));
    assert.equal(args.at(-1), "$env:TEMP = $env:TMPDIR; $env:TMP = $env:TMPDIR; $env:LOCALAPPDATA = $env:TMPDIR; $ProgressPreference='SilentlyContinue'");
    assert.deepEqual(withTemporaryDirectoryRestored("pwsh.exe", ["-NoLogo"]), ["-NoLogo", "-NoExit", "-Command", "$env:TEMP = $env:TMPDIR; $env:TMP = $env:TMPDIR; $env:LOCALAPPDATA = $env:TMPDIR"]);
  });

  test("cmd gets it as /K, with no quote cmd could not read; a user's /C or /K and other shells are left alone", () => {
    const args = withTemporaryDirectoryRestored("C:/Windows/System32/cmd.exe", []);
    assert.deepEqual(args, ["/K", "set TEMP=%TMPDIR%& set TMP=%TMPDIR%& set LOCALAPPDATA=%TMPDIR%"]);
    assert.ok(!args[1].includes('"'));
    assert.deepEqual(withTemporaryDirectoryRestored("cmd.exe", ["/K", "doskey"]), ["/K", "doskey"]);
    assert.deepEqual(withTemporaryDirectoryRestored("C:/tools/sh.exe", ["-l"]), ["-l"]);
  });
});
