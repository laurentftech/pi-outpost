/**
 * `pi-outpost config --confine`: confine an unconfined shell, once this machine has shown it can.
 *
 * It writes `"sandbox.bashRunner": "auto"` into the configuration file, but only after the
 * runner `"auto"` would choose has passed its self-check and the confinement canary, run the
 * way the server runs them. Otherwise the file is left byte for byte as it was, and the reason
 * is printed. With `"sandbox": false` it restores the default sandbox, which also scopes the
 * agent's file tools to the project, and says so.
 *
 * `pi-outpost config --unconfine`: the way round a machine that cannot confine (a Windows that
 * cannot be updated to the build MXC needs), written for the user to run, never by the agent — a
 * confined command cannot write this file, and an unconfined shell has nothing to loosen. It sets
 * `"sandbox.bashRunner": "none"` and nothing else: the file tools stay limited to the project, and
 * what the shell then may do is said before anything else.
 */
import fs from "node:fs";
import path from "node:path";
import type { ConfinementVerdict } from "@pi-outpost/shared";
import { AUTO_RUNNER, NO_RUNNER } from "./autoRunner.ts";
import { type CliOptions, findConfigFile, loadConfig, NoConfigError, type SandboxConfig } from "./config.ts";
import { agentShellVerdict, autoUnavailableRefusal, autoVerdictRefusal } from "./confinementStatus.ts";
import { runningPackage } from "./update.ts";

/** What the user types to run this copy: the native package has a command of its own. */
const { command } = runningPackage();

export interface ConfineResult {
  /** 0: confined, or nothing to do; 1: refused, the file unchanged. */
  exitCode: number;
  lines: string[];
}

export interface ConfineInput {
  launchDir: string;
  flags: CliOptions;
  env?: NodeJS.ProcessEnv;
  /** The provider keys' directory, never readable by a confined command. */
  agentDir: string;
  /** The canary; a parameter for tests. */
  verdict?: (sandbox: SandboxConfig, neverReadable: { agentDir?: string; configFile?: string }) => Promise<ConfinementVerdict>;
}

/** The file's own indentation and line ending, so a rewrite changes one line and nothing else. */
export function serializeLike(original: string, value: unknown): string {
  const indent = /^([ \t]+)"/m.exec(original)?.[1] ?? "  ";
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const body = JSON.stringify(value, null, indent).replace(/\n/g, eol);
  return /\r?\n$/.test(original) ? body + eol : body;
}

/**
 * Replaces the configuration file by `next`, once the server has been shown able to read it: written
 * beside the original, so that relative paths mean the same, then renamed over it. Throws, the file
 * untouched, when it could not be read or when someone wrote it meanwhile.
 */
export function rewriteConfiguration(input: { file: string; original: string; next: Record<string, unknown>; launchDir: string; flags: CliOptions; env: NodeJS.ProcessEnv }): void {
  const { file, original } = input;
  const candidate = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  // Nobody else's to read until it takes the file's own permissions: it may hold a token.
  fs.writeFileSync(candidate, serializeLike(original, input.next), { mode: 0o600 });
  try {
    loadConfig(input.launchDir, { ...input.flags, config: candidate, profile: undefined }, input.env, { quiet: true });
    // Content and permissions of one opened file, not of whatever the path names at two moments.
    const current = fs.openSync(file, "r");
    try {
      if (fs.readFileSync(current, "utf8") !== original) throw new Error(`${file} changed in the meantime, so nothing was written: run this again`);
      fs.chmodSync(candidate, fs.fstatSync(current).mode & 0o777);
    } finally {
      fs.closeSync(current);
    }
    fs.renameSync(candidate, file);
  } finally {
    fs.rmSync(candidate, { force: true });
  }
}

/** What an unconfined shell may do, said by `--unconfine` and nowhere softer. */
export const UNCONFINED_COST = [
  "The agent's commands now run with every right of your account: they can read, change and delete any file you can,",
  "outside the project too, and reach any host. The agent's file tools stay limited to the project.",
];

export async function unconfineConfiguration(input: Pick<ConfineInput, "launchDir" | "flags" | "env">): Promise<ConfineResult> {
  const env = input.env ?? process.env;
  let file: string;
  try {
    file = findConfigFile(input.launchDir, input.flags, env);
  } catch (error) {
    if (error instanceof NoConfigError) {
      return { exitCode: 1, lines: [`No configuration file to change: "${command} init" writes one, then run "${command} config --unconfine" again.`] };
    }
    throw error;
  }
  const original = fs.readFileSync(file, "utf8");
  const raw = JSON.parse(original) as Record<string, unknown>;
  const unchanged = (exitCode: number, ...lines: string[]): ConfineResult => ({ exitCode, lines: [`${file}: unchanged.`, ...lines] });

  if (raw.sandbox === false) return unchanged(0, `"sandbox" is false: nothing is confined, so nothing to unconfine.`);
  // No section is the default sandbox: written out as it is, but for its runner.
  const section = (raw.sandbox === undefined ? { allowWrite: true, allowBash: true, bashRunner: AUTO_RUNNER } : raw.sandbox) as Record<string, unknown>;
  if (section.bashFrom !== undefined) {
    return unchanged(0, `The shell is the extension's ("sandbox.bashFrom": ${JSON.stringify(section.bashFrom)}): pi-outpost does not confine it.`);
  }
  if (section.allowBash !== true) {
    return unchanged(0, `The agent has no shell ("sandbox.allowBash" is not true): set it to true to give it one.`);
  }
  if (section.bashRunner === undefined || section.bashRunner === NO_RUNNER) {
    return unchanged(0, "The agent's shell is already unconfined.");
  }
  const before = JSON.stringify(section.bashRunner);
  const next = { ...raw, sandbox: { ...section, bashRunner: NO_RUNNER } };
  rewriteConfiguration({ file, original, next, launchDir: input.launchDir, flags: input.flags, env });
  return {
    exitCode: 0,
    lines: [
      `${file}: "sandbox.bashRunner": ${before} → "none"`,
      ...UNCONFINED_COST,
      `Restart pi-outpost for it to take effect. Once this machine can confine, "${command} config --confine" confines the shell again.`,
    ],
  };
}

export async function confineConfiguration(input: ConfineInput): Promise<ConfineResult> {
  const env = input.env ?? process.env;
  let file: string;
  try {
    file = findConfigFile(input.launchDir, input.flags, env);
  } catch (error) {
    if (error instanceof NoConfigError) {
      return {
        exitCode: 0,
        lines: [
          "No configuration file, so nothing to change: the server needs one to start, and \"pi-outpost init\" writes one",
          "whose default sandbox already chooses a runner automatically and confines the shell once it passes its check.",
        ],
      };
    }
    throw error;
  }

  const original = fs.readFileSync(file, "utf8");
  const raw = JSON.parse(original) as Record<string, unknown>;
  const unchanged = (exitCode: number, ...lines: string[]): ConfineResult => ({ exitCode, lines: [`${file}: unchanged.`, ...lines] });

  // `"sandbox": false` turns the whole sandbox off; confining the shell means turning it back on,
  // as the default, which also scopes the file tools to the project: said before and after.
  const restoring = raw.sandbox === false;
  if (restoring && (raw.agentRuntime as { mode?: unknown } | undefined)?.mode === "rpc") {
    return unchanged(
      1,
      `"sandbox" is false, and the agent runs as an RPC child, which builds its own tools: a sandbox cannot be`,
      `enforced there. Confine the child by other means (a container, a dedicated user).`,
    );
  }
  if (raw.sandbox === undefined) {
    return unchanged(0, `No "sandbox" section: the default sandbox already chooses a runner ("bashRunner": "auto").`);
  }
  const section = (restoring ? { allowWrite: true, allowBash: true } : raw.sandbox) as Record<string, unknown>;
  if (section.bashFrom !== undefined) {
    return unchanged(0, `The shell is the extension's ("sandbox.bashFrom": ${JSON.stringify(section.bashFrom)}): pi-outpost's own shell is not in use.`);
  }
  if (section.allowBash !== true) {
    return unchanged(0, `The shell is off ("sandbox.allowBash" is not true): pi-outpost's own shell is not in use, nothing to confine.`);
  }
  if (section.bashRunner !== undefined && section.bashRunner !== NO_RUNNER) {
    return unchanged(0, `The shell is already confined by ${JSON.stringify(section.bashRunner)}.`);
  }

  // Rehearse the configuration as it would be, beside the original so relative paths mean the
  // same, and load it as the server would: the runner, the shell, the sandbox, all resolved there.
  const next = { ...raw, sandbox: { ...section, bashRunner: AUTO_RUNNER } };
  const serialized = serializeLike(original, next);
  const candidate = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.confine.tmp`);
  let mode: number | undefined;
  try {
    mode = fs.statSync(file).mode & 0o777;
  } catch {
    mode = undefined;
  }
  fs.writeFileSync(candidate, serialized, mode === undefined ? undefined : { mode });
  try {
    const sandbox = loadConfig(input.launchDir, { ...input.flags, config: candidate, profile: undefined }, env, { quiet: true }).sandbox!;
    if (sandbox.autoRunner?.unavailable !== undefined) {
      return unchanged(1, autoUnavailableRefusal(sandbox.autoRunner.unavailable));
    }
    const label = sandbox.autoRunner?.label ?? path.basename(sandbox.bashRunner!);
    const verdict = await (input.verdict ?? agentShellVerdict)(sandbox, { agentDir: input.agentDir, configFile: file });
    const refusal = autoVerdictRefusal(verdict);
    if (refusal !== undefined) return unchanged(1, refusal);
    // The canary can take a minute: someone — the user, a server persisting Settings — may have
    // written the file meanwhile. Replacing it would lose that; say so, and let them run it again.
    if (fs.readFileSync(file, "utf8") !== original) {
      return unchanged(1, `It changed while ${label} was being checked, so nothing was written: run "${command} config --confine" again.`);
    }
    fs.renameSync(candidate, file);
    return {
      exitCode: 0,
      lines: [
        restoring
          ? `${file}: "sandbox": false → the default sandbox (writing allowed, the shell confined by "auto")`
          : `${file}: "sandbox.bashRunner": ${section.bashRunner === undefined ? "(absent)" : JSON.stringify(section.bashRunner)} → "auto"`,
        `${label} (${sandbox.bashRunner}) passed its self-check and the confinement canary on this machine.`,
        ...(sandbox.bashShell && section.bashShell === undefined ? [`Commands will run in ${sandbox.bashShell}.`] : []),
        ...(restoring
          ? ["The agent's file tools are now limited to the project: reads and writes outside it will be refused."]
          : []),
        "Restart pi-outpost for the agent's shell to be confined.",
      ],
    };
  } finally {
    fs.rmSync(candidate, { force: true });
  }
}
