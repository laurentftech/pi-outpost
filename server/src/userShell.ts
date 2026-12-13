/**
 * Which shell a command the user typed with `!` runs in.
 *
 * pi's terminal runs `!command` itself, with its own local shell. pi-outpost may confine the
 * agent's shell (a sandbox runner), refuse it one, or take it from an extension; a command the
 * user types must not reach further than one the agent could run, so it runs in the agent's own
 * shell tool's operations, in the directory that tool runs its commands in — never in a shell of
 * its own.
 *
 * The sandbox's shell tool says what those operations are by carrying them under `USER_SHELL`;
 * pi's built-in shell, registered only where there is no sandbox, runs pi's local operations; any
 * other shell (an extension's) runs a typed command only through that extension's `user_bash`
 * handler, which is how pi lets an extension take it.
 */
import path from "node:path";
import { createLocalBashOperations, createLocalPowerShellOperations, getAgentDir, type BashOperations } from "@earendil-works/pi-coding-agent";
import { withoutChildGuard } from "./childGuard.mjs";

/** Where a shell tool built by the sandbox keeps the operations its own commands run with. */
export const USER_SHELL = Symbol.for("pi-outpost.userShell");

/** What a shell tool carries under `USER_SHELL`. */
export interface UserShellOperations {
  /** The operations the tool's own commands run with. */
  operations: BashOperations;
}

/** `tool`, carrying the operations its own commands run with, for a command the user types. */
export function withUserShell<T extends object>(tool: T, operations: BashOperations): T {
  return Object.assign(tool, { [USER_SHELL]: { operations } satisfies UserShellOperations });
}

/** The names pi gives its shell tools; a session registers one at most. */
export const SHELL_TOOL_NAMES = ["bash", "powershell"] as const;

/** Operations that run every command in `cwd`, whatever directory they are asked for. */
export function pinnedOperations(operations: BashOperations, cwd: string): BashOperations {
  return { exec: (command, _cwd, options) => operations.exec(command, cwd, options) };
}

/** The local operations pi's own shell tool of that name runs with. */
export function localOperations(toolName: string): BashOperations {
  return toolName === "powershell" ? createLocalPowerShellOperations() : createLocalBashOperations();
}

/**
 * Which shell a command the user types runs in, as the server decides it from the terminal's
 * settings — a typed command is the user's own hand, as the terminal panel is:
 * - `agent`: the terminal is off, so no shell beyond the agent's own: the agent's shell tool.
 * - `local`: the terminal is on and unconfined: a local shell, the one the terminal opens here
 *   (`terminalShellFor`) — `operations` when that is not pi's own local bash.
 * - `operations`: the terminal is confined by a runner: these operations, through that runner.
 */
export type UserShellChoice =
  | { kind: "agent" }
  | { kind: "local"; operations?: BashOperations }
  | { kind: "operations"; operations: BashOperations };

/**
 * Which local shell an unconfined `!` runs in: the one the terminal panel opens on this platform, so a
 * command typed in the conversation means what it means in the terminal.
 * - Windows: PowerShell — pi's choice of it, PowerShell 7 where installed, else Windows PowerShell —
 *   unless `terminal.shell` names a bash, which then runs it. A Windows path such as `L:\dir\x.cmd`
 *   reaches the command as typed: Git Bash, pi's own default there, read its backslashes as escapes.
 * - Elsewhere: pi's local bash, as pi's terminal runs `!`.
 */
export type LocalUserShell = { shell: "pi-bash" } | { shell: "powershell" } | { shell: "bash"; path: string };

export function terminalShellFor(platform: NodeJS.Platform, terminalShell?: string): LocalUserShell {
  if (platform !== "win32") return { shell: "pi-bash" };
  if (terminalShell && /^(ba)?sh(\.exe)?$/i.test(path.win32.basename(terminalShell))) return { shell: "bash", path: terminalShell };
  return { shell: "powershell" };
}

/** What pi's local shells run with, less the guard of the agents extensions start: a typed `pi` is the user's own. */
function typedEnvironment(): NodeJS.ProcessEnv {
  const env = withoutChildGuard(process.env);
  const name = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  // pi's own folder of tools first, as pi puts it.
  return { ...env, [name]: [path.join(getAgentDir(), "bin"), env[name]].filter(Boolean).join(path.delimiter) };
}

/** `operations`, with pi's own environment unless told another, less the guard. */
const asTyped = (operations: BashOperations): BashOperations => ({
  exec: (command, cwd, options) => operations.exec(command, cwd, { ...options, env: options.env ?? typedEnvironment() }),
});

/** pi's own local bash, as pi's terminal runs `!`: the `shellPath` of pi's settings, if one is set. */
export function typedBash(shellPath: string | undefined): BashOperations {
  return asTyped(createLocalBashOperations({ shellPath }));
}

/** The operations for `terminalShellFor`'s answer; none for pi's own local bash, which the session runs (`typedBash`). */
export function localShellOperations(local: LocalUserShell): BashOperations | undefined {
  if (local.shell === "powershell") return asTyped(createLocalPowerShellOperations());
  if (local.shell === "bash") return typedBash(local.path);
  return undefined;
}

export type UserShell =
  /** Run through these operations. */
  | { kind: "operations"; toolName: string; operations: BashOperations }
  /** An extension's shell: only its `user_bash` handler may run the command. */
  | { kind: "extension"; toolName: string; source: string }
  /** The agent has no shell. */
  | { kind: "none" };

/** The parts of a session `resolveUserShell` reads. */
export interface ShellToolSource {
  getAllTools(): { name: string; sourceInfo: { source: string; path: string } }[];
  getToolDefinition(name: string): unknown;
}

/** The shell a typed command runs in: the agent's, as the session has it registered now. */
export function resolveUserShell(session: ShellToolSource): UserShell {
  const tools = session.getAllTools();
  const tool = tools.find((candidate) => (SHELL_TOOL_NAMES as readonly string[]).includes(candidate.name));
  if (!tool) return { kind: "none" };
  const carried = (session.getToolDefinition(tool.name) as { [USER_SHELL]?: UserShellOperations } | undefined)?.[USER_SHELL];
  if (carried) return { kind: "operations", toolName: tool.name, operations: carried.operations };
  // pi's own: registered only where pi-outpost confines nothing (`createSandboxedTools` excludes
  // every built-in it does not replace), so it runs as pi's terminal would run it.
  if (tool.sourceInfo.source === "builtin") return { kind: "operations", toolName: tool.name, operations: localOperations(tool.name) };
  return { kind: "extension", toolName: tool.name, source: extensionName(tool.sourceInfo) };
}

/**
 * Whether a command the user types can run in this session's shell: one run through operations, or
 * an extension's whose extension handles `user_bash` — the only way such a shell runs one.
 */
export function typedCommandsRun(session: ShellToolSource & { extensionRunner: { hasHandlers(eventType: string): boolean } }): boolean {
  const shell = resolveUserShell(session);
  if (shell.kind === "none") return false;
  return shell.kind === "operations" || session.extensionRunner.hasHandlers("user_bash");
}

function extensionName(source: { source: string; path: string }): string {
  return ["cli", "local", "auto", "temporary", "sdk"].includes(source.source) ? source.path || source.source : source.source;
}

/** What the user is told when the session has no shell to run a typed command in. */
export const NO_SHELL_REFUSAL = "This session has no shell: the agent has none, so a command typed with ! cannot run either.";

export function extensionShellRefusal(source: string): string {
  return `The shell here is supplied by ${source}, which does not run commands typed with !.`;
}

export const TURN_RUNNING_REFUSAL = "A command typed with ! waits for no turn: stop the agent, or wait for it to finish, then run it.";
export const EXTENSIONS_STARTING_REFUSAL = "The session's extensions are still starting: run the command once they have.";
export const COMMAND_RUNNING_REFUSAL = "A command typed with ! is already running: stop it first.";
