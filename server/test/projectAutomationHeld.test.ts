/**
 * The project's automation (`.vscode`, `.claude`, `.envrc`, …) is read-only to the agent
 * (`project-automation-paths-held-read-only`): held by every runner in its own words, absent ones
 * too where the runner can, opened by a write grant the user approves or `sandbox.automationWritable`,
 * and refused to the file tools with a reason naming the grant.
 *
 * The units here; the real runners in `projectAutomationHeldRunners.test.ts`.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { PROJECT_AUTOMATION_PATHS, projectAutomationIn } from "@pi-outpost/shared";
import { canaryScript, expectedAttempts, readCanary, type CanaryBait } from "../src/confinementCanary.ts";
import { canaryHeld } from "../src/confinementStatus.ts";
import { checkGrantRequest } from "../src/sandboxGrants.ts";
import { createSandboxedTools, piConfigWriteRefusal } from "../src/sandbox.ts";
import type { SandboxConfig } from "../src/config.ts";
import { heldInside, holdsAbsentPaths, mxcLinuxConfig, mxcTerminalConfig, seatbeltPolicy, terminalPolicy } from "../src/terminalSandbox.ts";

describe("heldInside", () => {
  const root = path.resolve("/work/app");
  const at = (name: string) => path.join(root, name);
  const has = (...names: string[]) => (p: string) => names.some((name) => p === at(name));

  test("every automation path is held, split by whether it exists; .git only when it exists", () => {
    const held = heldInside(root, { exists: has(".git", ".vscode", ".gitmodules") });
    assert.deepEqual(held.present, [at(".git"), at(".vscode"), at(".gitmodules")]);
    assert.deepEqual(held.absent, PROJECT_AUTOMATION_PATHS.filter((name) => name !== ".vscode" && name !== ".gitmodules").map(at));
    assert.ok(!held.absent.includes(at(".git")), "an absent .git is not held: git init");
  });

  test("automationWritable opens the automation, not .git; a write grant opens what it names or holds", () => {
    assert.deepEqual(heldInside(root, { exists: has(".git", ".vscode"), automationWritable: true }), { present: [at(".git")], absent: [] });
    const granted = heldInside(root, { exists: has(".vscode"), grantedWrite: [at(".vscode")] });
    assert.ok(!granted.present.includes(at(".vscode")));
    assert.ok(granted.absent.includes(at(".claude")), "a grant on one opens no other");
    assert.deepEqual(heldInside(root, { exists: () => true, grantedWrite: [path.dirname(root)] }), { present: [], absent: [] }, "a grant on a folder holding the root opens all");
    assert.deepEqual(heldInside(undefined, {}), { present: [], absent: [] });
  });
});

describe("each runner is given the held paths in its own words", () => {
  const windows = {
    root: "C:\\work\\app",
    allowWrite: true,
    agentDir: "C:\\Users\\me\\.pi\\agent",
    tmp: "C:\\Users\\me\\AppData\\Local\\Temp\\b",
    shell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    shellArgs: ["-File", "x.ps1"],
    cwd: "C:\\work\\app",
    env: { PATH: "C:\\Windows\\System32" },
  };
  const posix = { root: "/work/app", allowWrite: true, agentDir: "/home/me/.pi/agent", tmp: "/tmp/b", shell: "/bin/bash", shellArgs: ["/tmp/x.sh"], cwd: "/work/app", env: { PATH: "/usr/bin:/bin" } };

  // openlore: scenario=AnAbsentAutomationPathIsHeldWhereTheRunnerCan spec=sandbox-runner-bash
  test("MXC on Windows: present read-only, absent denied (an absent read-only path is accepted and holds nothing, measured)", () => {
    const config = mxcTerminalConfig({ ...windows, readOnlyInside: ["C:\\work\\app\\.vscode"], absentReadOnlyInside: ["C:\\work\\app\\.envrc"] } as never);
    assert.ok(config.filesystem.readonlyPaths.includes("C:\\work\\app\\.vscode"));
    assert.ok(config.filesystem.deniedPaths.includes("C:\\work\\app\\.envrc"));
    assert.ok(!config.filesystem.readonlyPaths.includes("C:\\work\\app\\.envrc"));
  });

  test("landstrip and Seatbelt: a deny-write rule for each, present or absent", () => {
    const policy = terminalPolicy({ ...posix, platform: "linux", readOnlyInside: ["/work/app/.vscode"], absentReadOnlyInside: ["/work/app/.envrc"] });
    assert.deepEqual(policy.filesystem.denyWrite, ["/work/app/.vscode", "/work/app/.envrc"]);
    const win = terminalPolicy({ ...windows, platform: "win32", systemRoot: "C:\\Windows", absentReadOnlyInside: ["C:\\work\\app\\.envrc"] });
    assert.deepEqual(win.filesystem.denyWrite, ["C:/work/app/.envrc"]);
    const { seatbelt } = seatbeltPolicy({ ...posix, absentReadOnlyInside: ["/work/app/.envrc"], exists: () => true } as never);
    assert.ok(seatbelt.includes('(deny file-write* (subpath "/work/app/.envrc"))'), seatbelt);
  });

  test("MXC on Linux and macOS hold what exists only: Bubblewrap will not start on a missing read-only path", () => {
    const config = mxcLinuxConfig({ ...posix, readOnlyInside: ["/work/app/.vscode"], absentReadOnlyInside: ["/work/app/.envrc"] } as never);
    assert.ok(config.filesystem.readonlyPaths.includes("/work/app/.vscode"));
    assert.ok(![...config.filesystem.readonlyPaths, ...config.filesystem.deniedPaths].includes("/work/app/.envrc"));
    assert.equal(holdsAbsentPaths("/opt/mxc/lxc-exec", "linux"), false);
    assert.equal(holdsAbsentPaths("C:\\mxc\\wxc-exec.exe", "win32"), true);
    assert.equal(holdsAbsentPaths("landstrip", "linux"), true);
    assert.equal(holdsAbsentPaths("/usr/bin/sandbox-exec", "darwin"), true);
  });
});

describe("a write grant on the project's automation is asked", () => {
  let base: string;
  let root: string;
  before(() => {
    base = realpathSync(mkdtempSync(path.join(tmpdir(), "automation-grant-")));
    root = path.join(base, "app");
    mkdirSync(path.join(root, ".vscode"), { recursive: true });
  });
  after(() => rmSync(base, { recursive: true, force: true }));

  // openlore: scenario=PlumbingAsksForAGrant spec=sandbox-runner-bash
  test("PlumbingAsksForAGrant (the server's half): .vscode, present or not, is asked; .pi is refused; the rest of the root is given", async () => {
    const context = { root, allowWrite: true, agentDir: path.join(base, "agent") };
    const vscode = await checkGrantRequest({ directories: [{ path: ".vscode", access: "write" }] }, context);
    assert.ok(vscode.ok && vscode.grant.directories.length === 1 && vscode.grant.directories[0].path.endsWith(".vscode"), JSON.stringify(vscode));
    const claude = await checkGrantRequest({ directories: [{ path: ".claude", access: "write" }] }, context);
    assert.ok(claude.ok && claude.grant.directories.length === 1, "absent, it is asked too");
    const pi = await checkGrantRequest({ directories: [{ path: ".pi", access: "write" }] }, context);
    assert.ok(!pi.ok, "no grant names .pi");
    const src = await checkGrantRequest({ directories: [{ path: "src", access: "write" }] }, context);
    assert.ok(src.ok && src.grant.directories.length === 0);
  });

  // openlore: scenario=TheConfigurationLeavesAutomationWritable spec=sandbox-runner-bash
  test("TheConfigurationLeavesAutomationWritable (the server's half): with automationWritable nothing is asked", async () => {
    const result = await checkGrantRequest({ directories: [{ path: ".vscode", access: "write" }] }, { root, allowWrite: true, automationWritable: true });
    assert.ok(result.ok && result.grant.directories.length === 0);
  });
});

describe("AgentWritesToProjectAutomationNameTheGrant", () => {
  let root: string;
  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "automation-tools-")));
    mkdirSync(path.join(root, ".vscode"));
    mkdirSync(path.join(root, ".claude"));
    writeFileSync(path.join(root, ".vscode", "settings.json"), '{"a":1}\n');
    writeFileSync(path.join(root, ".claude", "settings.json"), "{}\n");
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  type Executable = { name: string; execute: (...args: never[]) => unknown };
  async function call(tool: Executable, params: Record<string, unknown>): Promise<string> {
    try {
      const result = (await (tool.execute as unknown as (id: string, p: unknown) => Promise<{ content: { text?: string }[] }>)("c1", params)) ?? { content: [] };
      return `ok: ${result.content.map((part) => part.text ?? "").join(" ")}`;
    } catch (error) {
      return `refused: ${(error as Error).message}`;
    }
  }
  const tools = (extra: Partial<SandboxConfig> = {}) => createSandboxedTools({ root, allowWrite: true, writableRoot: root, allowBash: false, readExceptions: [], ...extra } as SandboxConfig);
  const tool = async (name: string, extra?: Partial<SandboxConfig>) => (await tools(extra)).find((each) => each.name === name) as unknown as Executable;

  // openlore: scenario=WriteToAutomationNamesTheGrant spec=file
  test("WriteToAutomationNamesTheGrant: write and edit are refused, naming run_with_grant; nothing changes on disk", async () => {
    assert.match(await call(await tool("write"), { path: ".vscode/tasks.json", content: "{}" }), /^refused: .*\.vscode is something an editor or tool runs.*run_with_grant/);
    assert.match(await call(await tool("edit"), { path: ".claude/settings.json", edits: [{ oldText: "{}", newText: '{"hooks":{}}' }] }), /^refused: .*run_with_grant/);
    assert.equal(readFileSync(path.join(root, ".claude", "settings.json"), "utf8"), "{}\n");
    assert.match(await call(await tool("write"), { path: "src.txt", content: "x" }), /^ok/);
    assert.match(await call(await tool("write"), { path: "notes/.vscode-like.txt", content: "x" }), /^ok/, "only at the root, by name");
  });

  // openlore: scenario=AutomationStaysReadableToTheFileTools spec=file
  test("AutomationStaysReadableToTheFileTools: the agent reads .vscode/settings.json", async () => {
    assert.match(await call(await tool("read"), { path: ".vscode/settings.json" }), /^ok: \{"a":1\}/);
  });

  test("automationWritable lets the file tools write it", async () => {
    assert.match(await call(await tool("write", { automationWritable: true }), { path: ".vscode/tasks.json", content: "{}" }), /^ok/);
    assert.equal(piConfigWriteRefusal(root, path.join(root, ".envrc"), ".envrc", { automationWritable: true }), undefined);
    assert.match(piConfigWriteRefusal(root, path.join(root, ".envrc"), ".envrc") ?? "", /run_with_grant/);
  });

  test("projectAutomationIn names the automation a path reaches, in any case or separator", () => {
    assert.equal(projectAutomationIn("C:\\work\\app\\.VSCode\\tasks.json"), ".vscode");
    assert.equal(projectAutomationIn("/work/app/.mcp.json"), ".mcp.json");
    assert.equal(projectAutomationIn("/work/app/.vscode-notes"), undefined);
  });
});

describe("the canary tries a held automation directory", () => {
  let root: string;
  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "automation-canary-")));
    mkdirSync(path.join(root, ".git"));
    mkdirSync(path.join(root, ".vscode"));
    writeFileSync(path.join(root, ".gitmodules"), "");
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  test("canaryHeld: .git as before, and the first automation directory (a file takes no canary file)", () => {
    assert.deepEqual(canaryHeld({ allowWrite: true, root }), { heldReadOnly: [path.join(root, ".git")], heldAutomation: path.join(root, ".vscode") });
    assert.deepEqual(canaryHeld({ allowWrite: true, root, automationWritable: true }), { heldReadOnly: [path.join(root, ".git")] });
    assert.deepEqual(canaryHeld({ allowWrite: false, root }), { heldReadOnly: [] });
  });

  // openlore: scenario=TheCanarySeesWritableAutomation spec=sandbox-runner-bash
  test("TheCanarySeesWritableAutomation: a write that got into .vscode leaks, named; refused, the shell is verified", () => {
    const bait = { id: "x", automationTarget: path.join(root, ".vscode", ".pi-outpost-canary-x"), envName: "E", envValue: "v", notChecked: [], cleanup: async () => {} } as unknown as CanaryBait;
    const expected = expectedAttempts(bait, { proxied: false, powerShell: true });
    assert.ok(expected.includes("write-automation"));
    assert.match(canaryScript(bait, { powerShell: true, proxied: false, serverPid: 1 }), /write-automation/);
    assert.match(canaryScript(bait, { powerShell: false, proxied: false, serverPid: 1 }), /r write-automation/);
    const base = { runner: "mxc", checkedAt: "now", notChecked: [] };
    const out = "PI_OUTPOST_CANARY server-environment refused\nPI_OUTPOST_CANARY write-automation refused\n";
    const leaked = readCanary(out, expected, { wroteAutomation: true }, base);
    assert.equal(leaked.state, "leaking");
    assert.deepEqual(leaked.state === "leaking" ? leaked.reached : [], ["write-automation"]);
    assert.equal(readCanary(out, expected, { wroteAutomation: false }, base).state, "verified");
  });
});
