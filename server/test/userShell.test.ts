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
import {
  COMMAND_RUNNING_REFUSAL,
  NO_SHELL_REFUSAL,
  resolveUserShell,
  TURN_RUNNING_REFUSAL,
  USER_SHELL,
  withUserShell,
} from "../src/userShell.ts";

type Tool = { name: string };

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
    const result = await runtime.runUserBash("echo hi", { excludeFromContext: false, onOutput: (delta) => written.push(delta) });
    assert.equal(result.exitCode, 0);
    assert.deepEqual(written, ["hi\n"]);
    assert.equal(executed.length, 1);
    assert.equal(executed[0].command, "echo hi");
    assert.equal(executed[0].operations, operations, "the agent's own operations, not pi's local shell");
  });

  // openlore: scenario=ADoubleBangStaysOutOfTheContext spec=user-shell-commands
  test("ADoubleBangStaysOutOfTheContext: excludeFromContext reaches executeBash", async () => {
    const { runtime, executed } = standIn({ tools: [withUserShell({ name: "bash" }, { exec: async () => ({ exitCode: 0 }) })] });
    await runtime.runUserBash("git status", { excludeFromContext: true });
    assert.equal(executed[0].excludeFromContext, true);
  });

  test("NoShellMeansNoCommand: no shell tool is refused, nothing run or recorded", async () => {
    const { runtime, executed, recorded } = standIn({ tools: [{ name: "read" }] });
    await assert.rejects(runtime.runUserBash("ls", { excludeFromContext: false }), (error) => error instanceof UserShellRefusedError && error.message === NO_SHELL_REFUSAL);
    assert.equal(executed.length + recorded.length, 0);
  });

  // openlore: scenario=AnExtensionsShellRunsOnlyThroughItsHandler spec=user-shell-commands
  test("AnExtensionsShellRunsOnlyThroughItsHandler: refused without a handler; a handler's result is recorded", async () => {
    const extensionShell = { tools: [{ name: "bash" }], source: () => "npm:pi-landstrip" };
    const refused = standIn(extensionShell);
    await assert.rejects(refused.runtime.runUserBash("ls", { excludeFromContext: false }), /supplied by npm:pi-landstrip, which does not run commands typed with !/);
    assert.equal(refused.executed.length + refused.recorded.length, 0, "nothing ran");

    const result = { output: "from the extension\n", exitCode: 0, cancelled: false, truncated: false };
    const handled = standIn({ ...extensionShell, handler: async () => ({ result }) });
    const written: string[] = [];
    assert.deepEqual(await handled.runtime.runUserBash("ls", { excludeFromContext: true, onOutput: (delta) => written.push(delta) }), result);
    assert.deepEqual(handled.recorded, [{ command: "ls", result, excludeFromContext: true }]);
    assert.deepEqual(written, ["from the extension\n"]);
    assert.equal(handled.executed.length, 0);

    // A handler that supplies operations runs the command with them, as in pi.
    const theirs: BashOperations = { exec: async () => ({ exitCode: 0 }) };
    const supplied = standIn({ ...extensionShell, handler: async () => ({ operations: theirs }) });
    await supplied.runtime.runUserBash("ls", { excludeFromContext: false });
    assert.equal(supplied.executed[0].operations, theirs);
  });

  // openlore: scenario=OneThingAtATime spec=user-shell-commands
  test("OneThingAtATime: refused while a turn runs or another command runs", async () => {
    const tools = [withUserShell({ name: "bash" }, { exec: async () => ({ exitCode: 0 }) })];
    const turn = standIn({ tools, isStreaming: true });
    await assert.rejects(turn.runtime.runUserBash("ls", { excludeFromContext: false }), { message: TURN_RUNNING_REFUSAL });
    const command = standIn({ tools, isBashRunning: true });
    await assert.rejects(command.runtime.runUserBash("ls", { excludeFromContext: false }), { message: COMMAND_RUNNING_REFUSAL });
    assert.equal(turn.executed.length + command.executed.length, 0);
  });

  // openlore: scenario=StopEndsTheCommand spec=user-shell-commands
  test("StopEndsTheCommand: abortUserBash stops pi's running command", () => {
    const { runtime, aborted } = standIn({});
    runtime.abortUserBash();
    assert.equal(aborted(), 1);
  });
});
