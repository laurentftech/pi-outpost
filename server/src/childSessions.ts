/**
 * The sandbox and the extension approvals, for the sessions pi-outpost does not create itself.
 *
 * An extension may create agent sessions of its own in this process: that is how sub-agents work
 * (`createAgentSession` in `@tintinweb/pi-subagents` and others). The sandboxed tools are handed to
 * the session pi-outpost creates, so such a child got Pi's own `read`, `write` and `bash` instead —
 * unconfined, under a parent whose shell was shown as confined.
 *
 * Extensions are given this process's SDK (pi's loader aliases the package to it), so every session
 * here is an `AgentSession` of the one class, and builds its tools through one method. That method is
 * wrapped: a child of a sandboxed project gets that project's own confined tools under the built-in
 * names it would have had, and no tool where the sandbox has none. A child that cannot be attributed
 * to a project gets none of them, rather than Pi's.
 *
 * The same child loads its own extensions, so the project's that the user had not allowed — withheld from
 * the parent (`extensionApproval.ts`) — ran in this process through it. Pi's loader is wrapped too: one
 * that is not already held to the approvals is, at each load. Its project's MCP servers, which pi reads
 * itself, are all left out as long as one of them is not allowed.
 *
 * The methods are the SDK's. `installChildSessionGuard` refuses to run without them, and
 * childSessions.test.ts holds real sessions to the outcome, so an SDK that moves one is noticed and
 * never silently leaves children unconfined.
 *
 * Not covered, like everything else an extension runs itself: a child in another process (`pi`
 * spawned by the extension), and tools or commands that are the extension's own code.
 */
import { realpathSync } from "node:fs";
import path from "node:path";
import { AgentSession, DefaultResourceLoader, type SettingsManager, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { approvalStoreFor, extensionGate, isGated, projectMcpCandidates, withholdExtensions } from "./extensionApproval.ts";
import { isWithin, PI_BUILTIN_TOOL_NAMES } from "./sandbox.ts";

/** What the children of one project's sessions get. */
interface ChildPolicy {
  /** The project's directory: the one its sandboxed tools run in. */
  cwd: string;
  /** The project's sandboxed tools; undefined when it has no sandbox, and children keep Pi's. */
  tools: readonly ToolDefinition[] | undefined;
  /** The built-in names no tool may take, an extension's included: those the project's own session excludes. */
  withheld?: readonly string[];
  /** Told of each child session as it is created. */
  onChild?: (session: AgentSession) => void;
}

/** The parts of the SDK's session the guard reads and sets. */
interface SessionInternals {
  _refreshToolRegistry(options?: unknown): void;
  _baseToolDefinitions: Map<string, ToolDefinition>;
  _customTools: ToolDefinition[];
  _excludedTools?: (name: string) => boolean;
  _cwd: string;
  _modelRuntime: object;
  _extensionRunner: { isProjectTrustedFn: () => boolean };
}

/** The parts of the SDK's resource loader the guard reads. */
interface LoaderInternals {
  reload(options?: unknown): Promise<void>;
  cwd: string;
  settingsManager: SettingsManager;
  additionalExtensionPaths: string[];
}

/** By the model runtime a session was given: a child is created with its parent's. */
const byModelRuntime = new WeakMap<object, ChildPolicy>();
/** By project directory, for a child created with another model runtime. */
const byDirectory = new Map<string, ChildPolicy>();
/** The toolsets pi-outpost gave its own sessions, which are not children. */
const ownToolsets = new WeakSet<object>();

/** Directories whose project MCP servers were all allowed when a child's extensions were last loaded, or not. */
const mcpAllowed = new Map<string, boolean>();

/** Extension runners already held to `mayReadProjectMcp`. */
const heldRunners = new WeakSet<object>();

/** Child sessions already told to `onChild`: one builds its tools several times. */
const announced = new WeakSet<object>();

let installed = false;

/** Marks `customTools` as handed by pi-outpost to a session of its own: pass this very array to the SDK. */
export function ownToolset<T extends ToolDefinition[]>(customTools: T): T {
  ownToolsets.add(customTools);
  return customTools;
}

/** The sandbox the children of a session on `modelRuntime` get, from now on. Call before creating that session. */
export function governChildSessions(modelRuntime: object, policy: ChildPolicy, agentDir: string): void {
  installChildSessionGuard(agentDir);
  byModelRuntime.set(modelRuntime, policy);
  byDirectory.set(directoryOf(policy.cwd), policy);
}

/** One directory under one name, whichever link it was reached by. */
function directoryOf(directory: string): string {
  try {
    return realpathSync(directory);
  } catch {
    return path.resolve(directory);
  }
}

function policyFor(session: SessionInternals): ChildPolicy | undefined {
  const inherited = byModelRuntime.get(session._modelRuntime);
  if (inherited) return inherited;
  const cwd = directoryOf(session._cwd);
  const holding = [...byDirectory].filter(([directory]) => isWithin(directory, cwd)).sort(([a], [b]) => b.length - a.length);
  return holding[0]?.[1];
}

/**
 * `tool` for a child that was started in another directory than the project's (a git worktree):
 * the sandboxed tools run in the project, so they would read and write the wrong copy. Refused, and said.
 */
function refusedElsewhere(tool: ToolDefinition, childCwd: string, projectCwd: string): ToolDefinition {
  return {
    ...tool,
    execute: async () => {
      throw new Error(
        `This agent was started in ${childCwd}, and the sandbox confines tools to ${projectCwd}. ` +
          "Start it in the project's own directory, without worktree isolation.",
      );
    },
  };
}

/** The confined tools that stand in for `names` in a child started in `cwd`. */
export function confinedChildTools(names: Iterable<string>, cwd: string, policy: ChildPolicy | undefined): ToolDefinition[] {
  const wanted = new Set(names);
  const elsewhere = policy !== undefined && directoryOf(cwd) !== directoryOf(policy.cwd);
  return (policy?.tools ?? [])
    .filter((tool) => wanted.has(tool.name) && PI_BUILTIN_TOOL_NAMES.includes(tool.name))
    .map((tool) => ({
      ...(elsewhere ? refusedElsewhere(tool, cwd, policy.cwd) : tool),
      // Registered, not switched on: which of them are active stays the child's own choice.
      defaultActive: false,
    }));
}

/** Leaves out of `loader` what the user has not allowed the project it loads for to run. */
async function withholdUnallowed(loader: LoaderInternals, agentDir: string): Promise<void> {
  const { excluded } = await extensionGate(loader.cwd, agentDir, approvalStoreFor(agentDir, loader.cwd));
  mcpAllowed.set(directoryOf(loader.cwd), !excluded.some((candidate) => candidate.kind === "mcp"));
  withholdExtensions(loader.settingsManager, excluded);
  // Nor by its path: an extension may hand its children the files it found itself.
  const files = new Set(excluded.filter((candidate) => candidate.kind === "file").flatMap(({ key, contentPath }) => [key, contentPath ?? key]).map(directoryOf));
  loader.additionalExtensionPaths = loader.additionalExtensionPaths.filter((given) => !files.has(directoryOf(path.resolve(loader.cwd, given))));
}

/** Whether pi may read the project's MCP servers for a child: none of them waits for an answer, or was refused. */
function mayReadProjectMcp(cwd: string, agentDir: string): boolean {
  return mcpAllowed.get(directoryOf(cwd)) ?? projectMcpCandidates(cwd, agentDir).length === 0;
}

function confine(session: SessionInternals): void {
  if (session._baseToolDefinitions.size === 0) return;
  const policy = policyFor(session);
  // The sandbox is the server's, on or off for every project: with none anywhere, nothing to hold to.
  if (policy === undefined ? ![...byDirectory.values()].some((known) => known.tools !== undefined) : policy.tools === undefined) return;
  const names = [...session._baseToolDefinitions.keys()];
  session._baseToolDefinitions = new Map();
  const excluded = session._excludedTools;
  const withheld = new Set(policy === undefined ? PI_BUILTIN_TOOL_NAMES : policy.withheld);
  session._excludedTools = (name) => withheld.has(name) || excluded?.(name) === true;
  // Last among the custom tools, where the SDK lets them win over an extension's of the same name,
  // as they do in the parent.
  session._customTools = [
    ...session._customTools.filter((tool) => !PI_BUILTIN_TOOL_NAMES.includes(tool.name)),
    ...confinedChildTools(names, session._cwd, policy),
  ];
}

function installChildSessionGuard(agentDir: string): void {
  if (installed) return;
  const prototype = AgentSession.prototype as unknown as SessionInternals;
  const refresh = prototype._refreshToolRegistry;
  const loader = DefaultResourceLoader.prototype as unknown as LoaderInternals;
  const reload = loader.reload;
  if (typeof refresh !== "function" || typeof reload !== "function") {
    throw new Error("This version of Pi builds its sessions in a way pi-outpost does not know: sub-agents could not be confined. Refusing to start the session.");
  }
  prototype._refreshToolRegistry = function (this: SessionInternals, options?: unknown) {
    if (!ownToolsets.has(this._customTools)) {
      // Built anew with the session's extensions, so set once for each runner.
      const runner = this._extensionRunner;
      if (!heldRunners.has(runner)) {
        heldRunners.add(runner);
        const trusted = runner.isProjectTrustedFn;
        runner.isProjectTrustedFn = () => trusted() && mayReadProjectMcp(this._cwd, agentDir);
      }
      confine(this);
      if (!announced.has(this)) {
        announced.add(this);
        policyFor(this)?.onChild?.(this as unknown as AgentSession);
      }
    }
    return refresh.call(this, options);
  };
  loader.reload = async function (this: LoaderInternals, options?: unknown) {
    if (!isGated(this.settingsManager)) await withholdUnallowed(this, agentDir);
    return reload.call(this, options);
  };
  installed = true;
}
