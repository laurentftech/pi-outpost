import type { SettingsManager, ToolDefinition } from "@earendil-works/pi-coding-agent";

export const GUARD_ENV: "PI_OUTPOST_CHILD_GUARD";
export function withoutChildGuard(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export const PI_BUILTIN_TOOL_NAMES: string[];

/** The sandbox of one project, as its children get it. */
export interface ChildTools {
  /** The project's directory: the one its sandboxed tools run in. */
  cwd: string;
  /** The project's sandboxed tools; undefined when it has no sandbox, and children keep pi's. */
  tools: readonly ToolDefinition[] | undefined;
  /** The built-in names no tool may take, an extension's included: those the project's own session excludes. */
  withheld?: readonly string[];
}

/** The parts of the SDK's session that confining it reads and sets. */
export interface ConfinableSession {
  _baseToolDefinitions: Map<string, ToolDefinition>;
  _customTools: ToolDefinition[];
  _excludedTools?: (name: string) => boolean;
  _cwd: string;
}

export function directoryOf(directory: string): string;
export function policyHolding<Policy>(policies: readonly (readonly [string, Policy])[], cwd: string): Policy | undefined;
export function confinedChildTools(names: Iterable<string>, cwd: string, policy: ChildTools | undefined): ToolDefinition[];
export function confineSession(session: ConfinableSession, policy: ChildTools | undefined): void;
export function packageKey(entry: unknown): string | undefined;
export function withholdFromSettings(settingsManager: SettingsManager, files: readonly string[], packages: readonly string[]): void;
export function withholdGivenPaths(loader: { cwd: string; additionalExtensionPaths: string[] }, paths: readonly string[]): void;

export const STOPPED_BY_USER: string;
/** Returns how to stop `session`: interrupts it, and makes what its extension waits on fail, saying the user did. */
export function stopper(session: { prompt(...args: never[]): Promise<unknown>; clearQueue(): unknown; abort(): Promise<void> }): () => Promise<void>;
