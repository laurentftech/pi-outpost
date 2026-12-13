/**
 * A command the user types with `!` runs in the agent's own shell (user-shell-commands): through
 * the operations the agent's shell tool runs with, refused where the agent has none, and through
 * an extension's `user_bash` handler where an extension supplies the shell.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import type { BashOperations } from "@earendil-works/pi-coding-agent";
import { UserShellRefusedError, type UserBashResult } from "../src/agentRuntime.ts";
import { EmbeddedRuntime } from "../src/embeddedRuntime.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { terminalCommandOperations, typedCommandArgs, typedCommandShell } from "../src/terminalCommand.ts";
import { chmod, writeFile } from "node:fs/promises";
import {
  COMMAND_RUNNING_REFUSAL,
  NO_SHELL_REFUSAL,
  localShellOperations,
  resolveUserShell,
  terminalShellFor,
  TURN_RUNNING_REFUSAL,
  typedCommandsRun,
  USER_SHELL,
  withUserShell,
} from "../src/userShell.ts";

type Tool = { name: string };

/** The terminal is off: a typed command runs in the agent's shell. */
const AGENT = { kind: "agent" } as const;

/** The two calls `resolveUserShell` makes, over a toolset as a session registers it. */
function sessionOver(tools: Tool[], source: (tool: Tool) => string = () => "sdk") {
  return {
    getAllTools: () => tools.map((tool) => ({ name: tool.name, sourceInfo: { source: source(tool), path: `<${source(tool)}:${tool.name}>` } })),
    getToolDefinition: (name: string) => tools.find((tool) => tool.name === name),
  };
}

/** Run a command through operations, collecting what it writes. */
async function exec(operations: BashOperations, command: string, cwd: string): Promise<{ output: string; exitCode: number | null }> {
  let output = "";
  const { exitCode } = await operations.exec(command, cwd, { onData: (data: Buffer) => (output += data.toString()), timeout: 30 });
  return { output, exitCode };
}

describe("which shell a typed command runs in", () => {
  // openlore: scenario=TheCommandRunsWhereTheAgentsRuns spec=user-shell-commands
  test("TheCommandRunsWhereTheAgentsRuns: refusing operations refuse the user's command with the agent's reason", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "user-shell-refused-"));
    try {
      const reason = 'MXC would confine with tier "appcontainer"; this machine is Windows build 26100.8000';
      const tools = await createSandboxedTools({ root, allowWrite: true, allowBash: true, autoRunner: { unavailable: reason }, readExceptions: [] });
      const shell = resolveUserShell(sessionOver(tools));
      assert.equal(shell.kind, "operations");
      if (shell.kind !== "operations") return;
      assert.equal(shell.toolName, "bash");
      const marker = path.join(root, "ran.txt");
      await assert.rejects(exec(shell.operations, `echo ran > "${marker}"`, root), /26100\.8000[\s\S]*"sandbox\.bashRunner": "none"/);
      assert.equal(await readFile(marker, "utf8").catch(() => undefined), undefined, "the command did not run");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("TheCommandRunsWhereTheAgentsRuns: the operations are the agent's own, in the directory its commands run in", async () => {
    // The very object the tool runs its commands with, whatever directory is asked for.
    const seen: { command: string; cwd: string }[] = [];
    const agents: BashOperations = {
      exec: async (command, cwd) => {
        seen.push({ command, cwd });
        return { exitCode: 0 };
      },
    };
    const tool = withUserShell({ name: "bash" }, { exec: (command, _cwd, options) => agents.exec(command, "/the/agents/root", options) });
    const shell = resolveUserShell(sessionOver([tool]));
    assert.equal(shell.kind, "operations");
    if (shell.kind !== "operations") return;
    await exec(shell.operations, "ls", "/somewhere/else");
    assert.deepEqual(seen, [{ command: "ls", cwd: "/the/agents/root" }]);
  });

  test("TheCommandRunsWhereTheAgentsRuns: an unconfined sandbox shell runs in the sandbox root", { skip: process.platform === "win32" ? "bash" : false }, async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "user-shell-root-")));
    try {
      const tools = await createSandboxedTools({ root, allowWrite: true, allowBash: true, readExceptions: [] });
      const shell = resolveUserShell(sessionOver(tools));
      assert.equal(shell.kind, "operations");
      if (shell.kind !== "operations") return;
      const { output, exitCode } = await exec(shell.operations, "pwd", tmpdir());
      assert.equal(exitCode, 0);
      assert.equal(output.trim(), root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // openlore: scenario=NoShellMeansNoCommand spec=user-shell-commands
  test("NoShellMeansNoCommand: a sandbox without bash leaves no shell to run a typed command in", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "user-shell-none-"));
    try {
      const tools = await createSandboxedTools({ root, allowWrite: true, allowBash: false, readExceptions: [] });
      assert.deepEqual(resolveUserShell(sessionOver(tools)), { kind: "none" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("pi's own shell runs locally; an extension's runs only through its handler", () => {
    const builtin = resolveUserShell(sessionOver([{ name: "bash" }], () => "builtin"));
    assert.equal(builtin.kind, "operations");
    const extension = resolveUserShell(sessionOver([{ name: "bash" }], () => "npm:pi-landstrip"));
    assert.deepEqual(extension, { kind: "extension", toolName: "bash", source: "npm:pi-landstrip" });
    // A shell tool without the mark is never taken for the sandbox's.
    assert.equal((({ name: "bash" }) as Record<symbol, unknown>)[USER_SHELL], undefined);
  });
});

/** A stand-in session: the tools it registers, what its extensions answer, and what it records. */
function standIn(options: {
  tools?: Tool[];
  source?: (tool: Tool) => string;
  handler?: () => Promise<unknown>;
  isStreaming?: boolean;
  isBashRunning?: boolean;
}) {
  const recorded: { command: string; result: UserBashResult; excludeFromContext?: boolean }[] = [];
  const executed: { command: string; operations: unknown; excludeFromContext?: boolean }[] = [];
  let aborted = 0;
  const session = {
    ...sessionOver(options.tools ?? [], options.source),
    subscribe: () => () => {},
    isStreaming: options.isStreaming ?? false,
    isCompacting: false,
    isBashRunning: options.isBashRunning ?? false,
    sessionManager: { getCwd: () => "/project" },
    settingsManager: { getShellPath: () => undefined },
    extensionRunner: { emitUserBash: options.handler ?? (async () => undefined) },
    recordBashResult: (command: string, result: UserBashResult, opts?: { excludeFromContext?: boolean }) =>
      recorded.push({ command, result, excludeFromContext: opts?.excludeFromContext }),
    executeBash: async (command: string, onChunk: ((chunk: string) => void) | undefined, opts: { operations: unknown; excludeFromContext?: boolean }) => {
      executed.push({ command, operations: opts.operations, excludeFromContext: opts.excludeFromContext });
      onChunk?.("hi\n");
      return { output: "hi\n", exitCode: 0, cancelled: false, truncated: false };
    },
    abortBash: () => (aborted += 1),
  };
  const runtime = new EmbeddedRuntime({ session } as never, "/nowhere");
  return { runtime, recorded, executed, aborted: () => aborted };
}

describe("EmbeddedRuntime.runUserBash", () => {
  // openlore: scenario=ABangRunsTheCommand spec=user-shell-commands
  test("ABangRunsTheCommand: runs through executeBash with the agent's operations, streaming its output", async () => {
    const operations: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const { runtime, executed } = standIn({ tools: [withUserShell({ name: "bash" }, operations)] });
    const written: string[] = [];
    const result = await runtime.runUserBash("echo hi", { shell: AGENT, excludeFromContext: false, onOutput: (delta) => written.push(delta) });
    assert.equal(result.exitCode, 0);
    assert.deepEqual(written, ["hi\n"]);
    assert.equal(executed.length, 1);
    assert.equal(executed[0].command, "echo hi");
    assert.equal(executed[0].operations, operations, "the agent's own operations, not pi's local shell");
  });

  // openlore: scenario=ADoubleBangStaysOutOfTheContext spec=user-shell-commands
  test("ADoubleBangStaysOutOfTheContext: excludeFromContext reaches executeBash", async () => {
    const { runtime, executed } = standIn({ tools: [withUserShell({ name: "bash" }, { exec: async () => ({ exitCode: 0 }) })] });
    await runtime.runUserBash("git status", { shell: AGENT, excludeFromContext: true });
    assert.equal(executed[0].excludeFromContext, true);
  });

  test("NoShellMeansNoCommand: no shell tool is refused, nothing run or recorded", async () => {
    const { runtime, executed, recorded } = standIn({ tools: [{ name: "read" }] });
    await assert.rejects(runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: false }), (error) => error instanceof UserShellRefusedError && error.message === NO_SHELL_REFUSAL);
    assert.equal(executed.length + recorded.length, 0);
  });

  // openlore: scenario=AnExtensionsShellRunsOnlyThroughItsHandler spec=user-shell-commands
  test("AnExtensionsShellRunsOnlyThroughItsHandler: refused without a handler; a handler's result is recorded", async () => {
    const extensionShell = { tools: [{ name: "bash" }], source: () => "npm:pi-landstrip" };
    const refused = standIn(extensionShell);
    await assert.rejects(refused.runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: false }), /supplied by npm:pi-landstrip, which does not run commands typed with !/);
    assert.equal(refused.executed.length + refused.recorded.length, 0, "nothing ran");

    const result = { output: "from the extension\n", exitCode: 0, cancelled: false, truncated: false };
    const handled = standIn({ ...extensionShell, handler: async () => ({ result }) });
    const written: string[] = [];
    assert.deepEqual(await handled.runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: true, onOutput: (delta) => written.push(delta) }), result);
    assert.deepEqual(handled.recorded, [{ command: "ls", result, excludeFromContext: true }]);
    assert.deepEqual(written, ["from the extension\n"]);
    assert.equal(handled.executed.length, 0);

    // A handler that supplies operations runs the command with them, as in pi.
    const theirs: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const supplied = standIn({ ...extensionShell, handler: async () => ({ operations: theirs }) });
    await supplied.runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: false });
    assert.equal(supplied.executed[0].operations, theirs);
  });

  // openlore: scenario=OneThingAtATime spec=user-shell-commands
  test("OneThingAtATime: refused while a turn runs or another command runs", async () => {
    const tools = [withUserShell({ name: "bash" }, { exec: async () => ({ exitCode: 0 }) })];
    const turn = standIn({ tools, isStreaming: true });
    await assert.rejects(turn.runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: false }), { message: TURN_RUNNING_REFUSAL });
    const command = standIn({ tools, isBashRunning: true });
    await assert.rejects(command.runtime.runUserBash("ls", { shell: AGENT, excludeFromContext: false }), { message: COMMAND_RUNNING_REFUSAL });
    assert.equal(turn.executed.length + command.executed.length, 0);
  });

  // openlore: scenario=StopEndsTheCommand spec=user-shell-commands
  test("StopEndsTheCommand: abortUserBash stops pi's running command", () => {
    const { runtime, aborted } = standIn({});
    runtime.abortUserBash();
    assert.equal(aborted(), 1);
  });
});

describe("a typed command runs as the terminal does (user-shell-availability)", () => {
  // openlore: scenario=TheTerminalsShellRunsIt spec=user-shell-commands
  test("TheTerminalsShellRunsIt: the unconfined terminal's shell is pi's local one, even where the agent has no shell", async () => {
    const { runtime, executed } = standIn({ tools: [{ name: "read" }] });
    const written: string[] = [];
    const result = await runtime.runUserBash("echo hi", { shell: { kind: "local" }, excludeFromContext: true, onOutput: (delta) => written.push(delta) });
    assert.equal(result.exitCode, 0);
    assert.deepEqual(written, ["hi\n"]);
    assert.equal(executed.length, 1);
    // pi's own local shell, as pi's terminal runs `!`: the one its settings name.
    assert.equal(typeof (executed[0].operations as { exec?: unknown } | undefined)?.exec, "function");
    assert.equal(executed[0].excludeFromContext, true);
  });

  // openlore: scenario=AWindowsPathRunsAsTyped spec=user-shell-commands
  test("AWindowsPathRunsAsTyped: the unconfined shell is the terminal's — PowerShell on Windows unless terminal.shell names a bash", () => {
    assert.deepEqual(terminalShellFor("win32"), { shell: "powershell" });
    assert.deepEqual(terminalShellFor("win32", "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"), { shell: "powershell" });
    assert.deepEqual(terminalShellFor("win32", "pwsh.exe"), { shell: "powershell" });
    assert.deepEqual(terminalShellFor("win32", "C:\\Program Files\\Git\\bin\\bash.exe"), { shell: "bash", path: "C:\\Program Files\\Git\\bin\\bash.exe" });
    // Elsewhere, pi's own local bash, which executeBash runs when given no operations.
    assert.deepEqual(terminalShellFor("linux", "/bin/zsh"), { shell: "pi-bash" });
    assert.equal(localShellOperations({ shell: "pi-bash" }), undefined);
    assert.equal(typeof localShellOperations({ shell: "powershell" })?.exec, "function");
    assert.equal(typeof localShellOperations({ shell: "bash", path: "/bin/bash" })?.exec, "function");
  });

  test("TheTerminalsShellRunsIt: unconfined, the terminal's local operations — after an extension's own, as in pi", async () => {
    const terminal: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const theirs: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const plain = standIn({ tools: [{ name: "read" }] });
    await plain.runtime.runUserBash("ls", { shell: { kind: "local", operations: terminal }, excludeFromContext: false });
    assert.equal(plain.executed[0].operations, terminal);
    const extended = standIn({ tools: [{ name: "read" }], handler: async () => ({ operations: theirs }) });
    await extended.runtime.runUserBash("ls", { shell: { kind: "local", operations: terminal }, excludeFromContext: false });
    assert.equal(extended.executed[0].operations, theirs);
  });

  test("TheTerminalsShellRunsIt: confined, the terminal runner's operations — never an extension's in their place", async () => {
    const runner: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const theirs: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const { runtime, executed } = standIn({ tools: [{ name: "read" }], handler: async () => ({ operations: theirs }) });
    await runtime.runUserBash("ls", { shell: { kind: "operations", operations: runner }, excludeFromContext: false });
    assert.equal(executed[0].operations, runner);
  });

  test("TheTerminalsShellRunsIt: an extension's user_bash result is honoured, as in pi", async () => {
    const result = { output: "theirs\n", exitCode: 0, cancelled: false, truncated: false };
    const { runtime, executed, recorded } = standIn({ tools: [], handler: async () => ({ result }) });
    assert.deepEqual(await runtime.runUserBash("ls", { shell: { kind: "local" }, excludeFromContext: false }), result);
    assert.equal(executed.length, 0);
    assert.equal(recorded.length, 1);
  });

  // openlore: scenario=TheStateSaysWhetherThereIsAShell spec=user-shell-commands
  // openlore: scenario=AnExtensionsShellCountsOnceBound spec=user-shell-commands
  test("TheStateSaysWhetherThereIsAShell: the agent's shell counts when it runs through operations, or an extension handles user_bash", () => {
    const handlers = (yes: boolean) => ({ extensionRunner: { hasHandlers: (event: string) => yes && event === "user_bash" } });
    assert.equal(typedCommandsRun({ ...sessionOver([withUserShell({ name: "bash" }, { exec: async () => ({ exitCode: 0 }) })]), ...handlers(false) }), true);
    assert.equal(typedCommandsRun({ ...sessionOver([{ name: "read" }]), ...handlers(true) }), false, "no shell tool");
    const extension = sessionOver([{ name: "bash" }], () => "npm:pi-landstrip");
    assert.equal(typedCommandsRun({ ...extension, ...handlers(false) }), false, "an extension's shell without a handler");
    assert.equal(typedCommandsRun({ ...extension, ...handlers(true) }), true, "an extension's shell that handles user_bash");
  });

  test("the shell a confined typed command runs in, and how it is given the command", () => {
    assert.equal(typedCommandShell("linux", () => true), "/bin/bash");
    assert.equal(typedCommandShell("linux", () => false), "/bin/sh");
    assert.match(typedCommandShell("win32"), /powershell\.exe$/i);
    assert.deepEqual(typedCommandArgs("/bin/bash", "ls"), ["-c", "ls"]);
    assert.deepEqual(typedCommandArgs("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "ls"), ["-NoProfile", "-NonInteractive", "-Command", "ls"]);
  });

  // openlore: scenario=AConfinedTerminalConfinesTheCommand spec=user-shell-commands
  test(
    "AConfinedTerminalConfinesTheCommand: each command is launched through the terminal's runner with a policy, streamed, its exit code kept",
    { skip: process.platform === "win32" ? "a POSIX stand-in runner" : false },
    async () => {
      const root = await realpath(await mkdtemp(path.join(tmpdir(), "user-shell-runner-")));
      try {
        // A stand-in for landstrip: logs its policy argument, then runs what follows "--".
        const runner = path.join(root, "runner.sh");
        const log = path.join(root, "runner.log");
        await writeFile(runner, `#!/bin/sh\necho "$@" >> "${log}"\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`);
        await chmod(runner, 0o755);
        let policies = 0;
        const operations = terminalCommandOperations(
          {
            runner,
            kind: "landstrip",
            root,
            policy: () => {
              policies += 1;
              return { filesystem: { denyRead: [], allowRead: [root], allowWrite: [root] }, network: { allowNetwork: true } };
            },
          },
          "/bin/sh",
        );
        let output = "";
        const { exitCode } = await operations.exec("echo confined; exit 3", root, { onData: (data) => (output += data.toString()) });
        assert.equal(output, "confined\n");
        assert.equal(exitCode, 3);
        assert.equal(policies, 1, "a policy written for this launch");
        assert.match(await readFile(log, "utf8"), /^run -p \S+ -- \/bin\/sh -c echo confined; exit 3$/m, "the command ran inside the runner");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});
