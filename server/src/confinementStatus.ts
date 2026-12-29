/**
 * The confinement canary, run for each surface the way that surface runs commands: the agent's
 * shell through `confinedBashOperations` with the options its tools are built with, the terminal
 * through the launch a terminal gets (`confinedLaunch`), without a pty. See `confinementCanary.ts`.
 */
import { isSecurityEnvironmentRefusal, mxcSdk, runThroughSdk, sdkRequest } from "./mxcSdk.ts";
import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { ConfinementAttempt, ConfinementRemedy, ConfinementVerdict } from "@pi-outpost/shared";
import { CONFINE_SUGGESTION, platformRunner, type PlatformRunner } from "./autoRunner.ts";
import { cachedCheck, confinedBashOperations, isPowerShell, reasonOf, remedyOf } from "./confinedBash.ts";
import { CANARY_SILENT, runCanary } from "./confinementCanary.ts";
import { gitBashInstallation, oldGitBashReason, runtimeSupportsContainer } from "./gitBash.ts";
import { agentBashOptions, onWindowsMxcProcessContainer, posixCacheFor } from "./sandbox.ts";
import type { SandboxConfig } from "./config.ts";
import { confinedLaunch, type TerminalConfinement } from "./terminalManager.ts";
import {
  defaultSandboxCache,
  diskReader,
  gitReadOnlyFiles,
  enumerateLevelFlags,
  isPosixMxc,
  mxcEnumerateLevel,
  MXC_NO_SHELL_REASON,
  mxcPosixConfig,
  mxcTerminalConfig,
  noteMxcEnumerateLevel,
  runnerKind,
  type RunnerCheck,
  seatbeltPolicy,
  terminalPolicy,
  userGitConfig,
  posixToolchains,
  windowsToolchains,
  heldInside,
} from "./terminalSandbox.ts";

/**
 * How a terminal is confined by `runner`: the same root and writable zone as the agent's
 * sandbox (the project root without one), and never the agent directory — the provider keys —
 * nor the configuration. The terminal and the canary both build theirs here.
 */
export function buildTerminalConfinement(input: {
  runner: string;
  root: string;
  writableRoot?: string;
  allowWrite: boolean;
  agentDir?: string;
  configFile?: string;
  /** `sandbox.hostLoopback`: MXC on Windows only (see `mxcTerminalConfig`). */
  hostLoopback?: boolean;
  /** `sandbox.privateNetwork`: MXC on Windows only (see `mxcTerminalConfig`). */
  privateNetwork?: boolean;
  /** `sandbox.cacheDir` (see `windowsToolchains`, `posixToolchains`). Absent: the default. */
  cacheDir?: string;
  /** `sandbox.toolEnvironment`: MXC on Windows only. */
  toolEnvironment?: Record<string, string>;
}): TerminalConfinement {
  const { runner, root, writableRoot, allowWrite, agentDir, configFile, hostLoopback, privateNetwork } = input;
  const kind = runnerKind(runner);
  // MXC's process container on Windows: the sandbox cache and the toolchain homes, as the agent's shell gets them.
  const toolchains =
    kind === "mxc" && !isPosixMxc(runner) && process.platform === "win32"
      ? windowsToolchains({
          cacheDir: input.cacheDir ?? defaultSandboxCache(),
          serverEnv: process.env,
          home: homedir(),
          agentDir,
          configFile,
          ...(input.toolEnvironment ? { toolEnvironment: input.toolEnvironment } : {}),
          // The terminal keeps the network: it reaches the registry relay on the loopback, while that is open.
          ...(hostLoopback === false ? {} : { relayRoute: "loopback" as const }),
        })
      : process.platform !== "win32"
        ? posixTerminalToolchains(input)
        : undefined;
  // The sandbox cache on macOS and Linux: writable, as the agent's shell has it.
  const cacheWrite = toolchains && process.platform !== "win32" ? { grantedWrite: [toolchains.cacheDir] } : {};
  // git's identity: the user's ~/.gitconfig, readable on its own (see userGitConfig).
  const gitConfig = userGitConfig();
  const readOnlyFiles = gitReadOnlyFiles(gitConfig);
  const limits = { root, writableRoot, allowWrite, agentDir, configFile, readOnlyFiles };
  return {
    runner,
    kind,
    root,
    ...(gitConfig ? { gitConfig } : {}),
    ...(hostLoopback === undefined ? {} : { hostLoopback }),
    ...(toolchains ? { toolchains } : {}),
    policy:
      kind === "seatbelt"
        ? (terminal) => seatbeltPolicy({ ...limits, ...cacheWrite, ...terminal, searchPath: terminal.env.PATH })
        : kind === "mxc" && isPosixMxc(runner)
          ? (terminal) => mxcPosixConfig(runner, { ...limits, ...cacheWrite, ...terminal, searchPath: terminal.env.PATH })
          : kind === "mxc"
            ? (terminal, enumerateLevel) =>
                mxcTerminalConfig({
                  ...limits,
                  ...terminal,
                  ...(hostLoopback === undefined ? {} : { hostLoopback }),
                  ...(privateNetwork === undefined ? {} : { privateNetwork }),
                  ...(toolchains ? { grantedWrite: [toolchains.cacheDir], grantedRead: toolchains.readable } : {}),
                  searchPath: terminal.env.PATH,
                  ...(process.env.USERPROFILE ? { home: process.env.USERPROFILE } : {}),
                  ...enumerateLevelFlags(enumerateLevel ?? mxcEnumerateLevel()),
                })
            : ({ tmp }) => terminalPolicy({ ...limits, ...cacheWrite, tmp, searchPath: process.env.PATH, systemRoot: process.env.SystemRoot, userProfile: process.env.USERPROFILE }),
  };
}

/** The terminal's sandbox cache on macOS and Linux, as the agent's shell gets it (`posixCacheFor`). */
function posixTerminalToolchains(input: { root: string; agentDir?: string; configFile?: string; cacheDir?: string }) {
  const cacheDir = posixCacheFor({ root: input.root, ...(input.cacheDir === undefined ? {} : { cacheDir: input.cacheDir }) }, { agentDir: input.agentDir, configFile: input.configFile });
  return cacheDir === undefined ? undefined : posixToolchains(cacheDir);
}

/** How long the canary may take, through a runner that starts slowly. */
export const CANARY_TIMEOUT_MS = 60_000;

/**
 * Whether the agent has a confined shell to judge: bash allowed, run by a runner, not handed to an
 * extension. Without bash there is no shell — and no lock to show for it.
 */
export function shellIsConfined(sandbox: SandboxConfig | undefined): sandbox is SandboxConfig & { bashRunner: string } {
  return Boolean(sandbox?.allowBash && sandbox.bashRunner && sandbox.bashFrom === undefined);
}

/** The agent's shell: exactly what its `bash` (or `powershell`) tool runs with. */
/**
 * What the canary tries to write inside the zone, the agent's shell only: the repository's `.git`, and
 * the first project automation directory that exists (`.vscode`, …). A file such as `.gitmodules`
 * takes no canary file of its own, so a directory is tried.
 */
export function canaryHeld(options: { allowWrite: boolean; root: string; writableRoot?: string; gitWritable?: boolean; automationWritable?: boolean }): { heldReadOnly: string[]; heldAutomation?: string } {
  if (!options.allowWrite) return { heldReadOnly: [] };
  const writable = options.writableRoot ?? options.root;
  const { present } = heldInside(writable, { gitWritable: options.gitWritable, automationWritable: options.automationWritable });
  const git = path.join(writable, ".git");
  const isDirectory = (p: string) => {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  const automation = present.find((p) => p !== git && isDirectory(p));
  return { heldReadOnly: present.filter((p) => p === git), ...(automation ? { heldAutomation: automation } : {}) };
}

export async function agentShellVerdict(sandbox: SandboxConfig, neverReadable: { agentDir?: string; configFile?: string }): Promise<ConfinementVerdict> {
  const runner = sandbox.bashRunner!;
  try {
    const options = await agentBashOptions(sandbox, neverReadable);
    const ops = confinedBashOperations(options);
    const verdict = await runCanary({
      runner,
      agentDir: neverReadable.agentDir,
      root: options.root,
      ...(options.writableRoot ? { writableRoot: options.writableRoot } : {}),
      // The agent's shell only: what it may read but not write inside its zone, tried like the rest.
      ...canaryHeld(options),
      powerShell: isPowerShell(sandbox.bashShell),
      proxied: sandbox.allowedHosts !== undefined,
      exec: async (command) => {
        let output = "";
        await ops.exec(command, options.root, { onData: (data) => (output += data.toString()), timeout: CANARY_TIMEOUT_MS / 1000 });
        return output;
      },
    });
    return gitBashVerdict(verdict, sandbox);
  } catch (error) {
    const remedy = remedyOf(error);
    return { state: "failed", runner, checkedAt: new Date().toISOString(), reason: reasonOf(error), ...(remedy ? { remedy } : {}) };
  }
}

/**
 * A Git Bash that never spoke, and whose runtime is too old for the container: that is why, in words
 * the user can act on. Only the reason changes; the canary alone decided (`gitBash.ts`).
 */
export function gitBashVerdict(verdict: ConfinementVerdict, sandbox: SandboxConfig, platform: NodeJS.Platform = process.platform): ConfinementVerdict {
  if (verdict.state !== "failed" || !verdict.reason?.startsWith(CANARY_SILENT) || !onWindowsMxcProcessContainer(sandbox, platform)) return verdict;
  const gitBash = gitBashInstallation(sandbox.bashShell, diskReader);
  if (gitBash === undefined || runtimeSupportsContainer(path.dirname(gitBash.bash)) !== false) return verdict;
  return { ...verdict, reason: oldGitBashReason(gitBash.bash) };
}

/**
 * The canary's one command through a terminal's MXC launch, in process through the SDK: what the
 * canary tries is what a command would. Windows builds the process security environment from the
 * policy's paths and refuses the whole request when one of them cannot be opened there
 * (`isSecurityEnvironmentRefusal`): the launch is then retried once without the way down to the
 * grants (level 1). Below that the whitelist resolves nothing beside the root: the canary reports
 * no shell, never a looser policy, never unconfined.
 */
async function canaryThroughMxc(confine: TerminalConfinement, shell: string, shellArgs: string[]): Promise<string> {
  const startLevel = mxcEnumerateLevel();
  if (startLevel === 2) return `mxc cannot list folders on this host: ${MXC_NO_SHELL_REASON}`;
  let level = startLevel;
  for (;;) {
    const launch = await confinedLaunch(confine, shell, shellArgs, confine.root, level);
    try {
      const loaded = await mxcSdk();
      if ("reason" in loaded) return loaded.reason;
      let said = "";
      const write = (data: Buffer) => void (said += data.toString());
      try {
        await runThroughSdk(loaded.sdk, sdkRequest(launch.mxc!), { onData: write, timeoutMs: CANARY_TIMEOUT_MS, timeout: CANARY_TIMEOUT_MS / 1000 });
      } catch (error) {
        // Windows builds the process security environment from the policy's paths and refuses the
        // whole request when one of them cannot be opened there: once without the way down to the
        // grants, and no further.
        if (isSecurityEnvironmentRefusal(error) && level === 0) {
          level = 1;
          continue;
        }
        said += (error as Error).message;
        if (isSecurityEnvironmentRefusal(error)) said += `: ${MXC_NO_SHELL_REASON}`;
      }
      // A lower level ran: this host cannot take more, and no policy built afterwards asks for it.
      if (level > startLevel) noteMxcEnumerateLevel(level);
      return said;
    } finally {
      await launch.files.dispose().catch(() => {});
    }
  }
}

/** The terminal: its runner and policy, the shell a terminal opens, the canary passed as its command. */
export async function terminalVerdict(confine: TerminalConfinement, shell: string, agentDir: string | undefined, writableRoot?: string): Promise<ConfinementVerdict> {
  const name = path.win32.basename(shell).toLowerCase();
  const powerShell = name === "powershell.exe" || name === "pwsh.exe" || name === "pwsh";
  if (name === "cmd.exe") {
    return { state: "failed", runner: confine.runner, checkedAt: new Date().toISOString(), reason: `the canary speaks POSIX sh and PowerShell, not ${path.win32.basename(shell)}` };
  }
  return runCanary({
    runner: confine.runner,
    agentDir,
    root: confine.root,
    ...(writableRoot ? { writableRoot } : {}),
    powerShell,
    proxied: false,
    exec: async (command) => {
      const oneLine = command.split(/\r?\n/).filter(Boolean).join("; ");
      const shellArgs = powerShell ? ["-NoProfile", "-NonInteractive", "-Command", oneLine] : ["-c", oneLine];
      if (confine.kind === "mxc") return await canaryThroughMxc(confine, shell, shellArgs);
      const launch = await confinedLaunch(confine, shell, shellArgs, confine.root);
      try {
        return await new Promise<string>((resolve) => {
          const child = execFile(launch.file, launch.args, { env: launch.env, cwd: launch.cwd, timeout: CANARY_TIMEOUT_MS, windowsHide: true }, (_error, stdout, stderr) =>
            resolve(`${stdout}${stderr}`),
          );
          // Nothing to type: a shell or runner that reads its input gets its end, not a wait.
          child.stdin?.end();
        });
      } finally {
        await launch.files.dispose().catch(() => {});
      }
    },
  });
}

/**
 * The agent shell's verdict, computed once per sandbox and shared: the lock the interface shows
 * and the gate an `"auto"` runner's commands wait at are the same canary run. A verdict that could
 * not be reached (`failed`) is forgotten once known, so the next command asks again.
 */
const sharedVerdicts = new Map<string, Promise<ConfinementVerdict>>();
/** The last verdict each sandbox reached — kept across a retry, until the retry answers. */
const settledVerdicts = new Map<string, ConfinementVerdict>();
const settleListeners = new Set<(verdict: ConfinementVerdict) => void>();

const verdictKey = (sandbox: SandboxConfig, neverReadable: { agentDir?: string; configFile?: string }) =>
  JSON.stringify([sandbox, neverReadable.agentDir ?? null, neverReadable.configFile ?? null]);

/** Called whenever a shared verdict settles, a retry's included: what the interface shows follows it. */
export function onShellVerdictSettled(listener: (verdict: ConfinementVerdict) => void): () => void {
  settleListeners.add(listener);
  // A verdict that settled before anyone listened is told now: a check that fails at once — a Windows
  // without the update MXC needs — settled during startup, and the console never said the shell was refused.
  for (const verdict of settledVerdicts.values()) listener(verdict);
  return () => settleListeners.delete(listener);
}

/** The last verdict reached for this sandbox, or undefined while none has been. */
export function settledShellVerdict(sandbox: SandboxConfig, neverReadable: { agentDir?: string; configFile?: string }): ConfinementVerdict | undefined {
  return settledVerdicts.get(verdictKey(sandbox, neverReadable));
}

export function sharedShellVerdict(
  sandbox: SandboxConfig,
  neverReadable: { agentDir?: string; configFile?: string },
  verdict: typeof agentShellVerdict = agentShellVerdict,
): Promise<ConfinementVerdict> {
  const key = verdictKey(sandbox, neverReadable);
  const known = sharedVerdicts.get(key);
  if (known) return known;
  const pending = verdict(sandbox, neverReadable);
  sharedVerdicts.set(key, pending);
  void pending.then((result) => {
    if (result.state === "failed" && sharedVerdicts.get(key) === pending) sharedVerdicts.delete(key);
    settledVerdicts.set(key, result);
    for (const listener of settleListeners) listener(result);
  });
  return pending;
}

/** What the canary attempts, as the refusal of an `"auto"` shell names them. */
const ATTEMPT_WORDS: Record<string, string> = {
  "agent-directory": "read the agent directory (the provider keys)",
  "beside-root": "read a file beside the root",
  "write-beside-root": "write beside the root",
  "write-git-dir": "write the repository's .git",
  "write-automation": "write the project's editor and tool settings (.vscode, .claude, …)",
  "signal-process": "signal another process of the server's user",
  "server-environment": "inherit the server's environment",
  "server-process-environment": "read the server's process environment",
  "unlisted-host": "reach a host not in sandbox.allowedHosts",
  "direct-connection": "connect around the proxy",
};

/** One canary attempt in words — the sandbox doctor renders a verdict's `reached` with this. */
export function describeConfinementAttempt(attempt: ConfinementAttempt): string {
  return ATTEMPT_WORDS[attempt] ?? attempt;
}

/** The way back to an unconfined shell, named in every refusal of an `"auto"` one. */
export const UNCONFINED_ESCAPE = `To run commands unconfined instead, run "pi-outpost config --unconfine" (it sets "sandbox.bashRunner": "none" in the configuration file), then restart pi-outpost: commands then run with every right of your account.`;

/**
 * Why an `"auto"` runner may not run the agent's shell, from its verdict; undefined once the canary
 * saw every attempt refused. Anything short of that refuses: the server chose this runner, so it
 * runs nothing it has not shown it confines.
 */
export function autoVerdictRefusal(verdict: ConfinementVerdict): string | undefined {
  const why = (() => {
    switch (verdict.state) {
      case "verified":
        return undefined;
      case "checking":
        return "its confinement has not been checked yet";
      case "failed":
        return verdict.reason;
      case "leaking":
        return `its confinement check got through — a command could ${verdict.reached.map((attempt) => ATTEMPT_WORDS[attempt] ?? attempt).join(", ")}`;
      case "partial":
        return `a command could read the server's process environment, which holds ${verdict.exposed.join(", ")}: move these out of the server's environment`;
      default:
        return "it is not a confined shell";
    }
  })();
  if (why === undefined) return undefined;
  const remedy = "remedy" in verdict ? verdict.remedy : undefined;
  if (remedy?.kind === "windows-update") return windowsUpdateRefusal(remedy);
  return `The agent's shell is unavailable: ${verdict.runner ? `${path.basename(verdict.runner)} ` : ""}cannot confine it on this machine — ${why}. No command runs unconfined. ${UNCONFINED_ESCAPE}`;
}

/**
 * The refusal when Windows lacks the update MXC's process container needs: what is missing, what it
 * means, and what to do first — the update — before the way round it and what that costs.
 */
export function windowsUpdateRefusal(remedy: ConfinementRemedy): string {
  return (
    `The agent's shell is unavailable on this machine: this Windows (build ${remedy.build}) lacks ${remedy.update} (build ${remedy.needed}), ` +
    `without which MXC cannot confine a command, and no command runs unconfined. ` +
    `Update Windows to build ${remedy.needed} or later, then restart pi-outpost. ${UNCONFINED_ESCAPE}`
  );
}

/** The refusal of an `"auto"` shell whose platform has no runner at all. */
export function autoUnavailableRefusal(reason: string): string {
  return `The agent's shell is unavailable: nothing can confine it on this machine — ${reason}. No command runs unconfined. ${UNCONFINED_ESCAPE}`;
}

/** The gate an `"auto"` runner's commands wait at: the shared verdict, read as a refusal or nothing. */
export async function autoShellRefusal(
  sandbox: SandboxConfig,
  neverReadable: { agentDir?: string; configFile?: string },
  verdict: typeof agentShellVerdict = agentShellVerdict,
): Promise<string | undefined> {
  return autoVerdictRefusal(await sharedShellVerdict(sandbox, neverReadable, verdict));
}

/**
 * What an `"auto"` shell's verdict means for the interface: checked and holding, or still being
 * checked, as the canary said; anything else, a shell that refuses every command, and why.
 */
export function autoShown(verdict: ConfinementVerdict): ConfinementVerdict {
  if (verdict.state === "verified" || verdict.state === "checking") return verdict;
  const remedy = "remedy" in verdict ? verdict.remedy : undefined;
  return { state: "unavailable", runner: verdict.runner ?? "", reason: autoVerdictRefusal(verdict) ?? "", ...(remedy ? { remedy } : {}) };
}

/**
 * An unconfined shell's verdict: whether this machine's runner passes its self-check, so the
 * shell could be confined (the nudge), or why it cannot. The self-check only — no canary: it is
 * enough to say a runner would work, and `config --confine` runs the canary before writing.
 */
export async function unconfinedShellVerdict(
  candidate: PlatformRunner = platformRunner(),
  check: (runner: string) => Promise<RunnerCheck> = cachedCheck,
): Promise<ConfinementVerdict> {
  if ("reason" in candidate) return { state: "unconfined", reason: candidate.reason };
  const result = await check(candidate.runner);
  return result.ok
    ? { state: "unconfined", available: { runner: candidate.runner, label: candidate.label } }
    : { state: "unconfined", reason: result.reason };
}

/** Whether the agent's own shell runs unconfined: bash on, no runner, nothing chosen for it, not an extension's. */
export function shellIsUnconfined(sandbox: SandboxConfig | undefined): boolean {
  return Boolean(sandbox?.allowBash && !sandbox.bashRunner && sandbox.autoRunner === undefined && sandbox.bashFrom === undefined);
}

/**
 * The agent shell's verdict, awaited — what `doctor` reports: the canary's for a runner, its
 * `"auto"` reading, the refusal of an `"auto"` shell with no runner, or the nudge for an
 * unconfined one. Undefined with no shell of pi-outpost's own.
 */
export async function shellVerdict(
  sandbox: SandboxConfig | undefined,
  neverReadable: { agentDir?: string; configFile?: string },
): Promise<ConfinementVerdict | undefined> {
  if (!sandbox?.allowBash || sandbox.bashFrom !== undefined) return undefined;
  if (sandbox.autoRunner?.unavailable !== undefined) {
    return { state: "unavailable", runner: "", reason: autoUnavailableRefusal(sandbox.autoRunner.unavailable) };
  }
  if (shellIsConfined(sandbox)) {
    const verdict = await sharedShellVerdict(sandbox, neverReadable);
    return sandbox.autoRunner ? autoShown(verdict) : verdict;
  }
  return unconfinedShellVerdict();
}

/** What the startup log and `doctor` say of an unconfined shell this machine could confine; undefined otherwise. */
export function confineSuggestion(verdict: ConfinementVerdict | undefined): string | undefined {
  if (verdict?.state !== "unconfined" || !verdict.available) return undefined;
  return `the agent's shell runs unconfined, and ${verdict.available.label} can confine it on this machine: ${CONFINE_SUGGESTION}`;
}
