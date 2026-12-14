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
 * Every session, the server's own included, also gets the `find` that works without fd in place of Pi's.
 *
 * A child in another process is held by `childGuard.mjs`, which that process loads, and gets its tools from
 * here through `childChannel.ts`. Not covered, like everything else an extension runs itself: tools or
 * commands that are the extension's own code.
 */
import { AgentSession, DefaultResourceLoader, type SettingsManager, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { confineSession, stopper, directoryOf, policyHolding, withholdFromSettings, withholdGivenPaths, type ChildTools, type ConfinableSession } from "./childGuard.mjs";
import { approvalStoreFor, extensionGate, isGated, projectMcpCandidates, withheldFrom, type Withheld } from "./extensionApproval.ts";
import { replaceBuiltInFind } from "./findFiles.ts";
import type { ChildSession } from "./subAgents.ts";

/** What the children of one project's sessions get. */
export interface ChildPolicy extends ChildTools {
  /** Told of each child session as it is created; `ofProject`, when only its directory says whose it is. */
  onChild?: (session: ChildSession, ofProject: boolean) => void;
}

/** The parts of the SDK's session the guard reads and sets. */
interface SessionInternals extends ConfinableSession {
  _refreshToolRegistry(options?: unknown): void;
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
  changed();
}

/** Each project with sessions, by its directory, and what its children get. */
export function childPolicies(): ReadonlyMap<string, ChildPolicy> {
  return byDirectory;
}

let changed = (): void => {};

/** Calls `listener` each time `childPolicies` changes. */
export function onChildPolicies(listener: () => void): void {
  changed = listener;
}

function policyFor(session: SessionInternals): ChildPolicy | undefined {
  return byModelRuntime.get(session._modelRuntime) ?? policyHolding([...byDirectory], session._cwd);
}

/** What the user has not allowed a session in `cwd` to load. */
export async function withheldIn(cwd: string, agentDir: string): Promise<Withheld> {
  return withheldFrom((await extensionGate(cwd, agentDir, approvalStoreFor(agentDir, cwd))).excluded);
}

/** Leaves it out of `loader`. */
async function withholdUnallowed(loader: LoaderInternals, agentDir: string): Promise<void> {
  const { files, packages, paths, mcp } = await withheldIn(loader.cwd, agentDir);
  mcpAllowed.set(directoryOf(loader.cwd), mcp);
  withholdFromSettings(loader.settingsManager, files, packages);
  // Nor by its path: an extension may hand its children the files it found itself.
  withholdGivenPaths(loader, paths);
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
  confineSession(session, policy);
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
    replaceBuiltInFind(this._baseToolDefinitions, this._cwd);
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
        const child = this as unknown as ChildSession & AgentSession;
        child.stop = stopper(child);
        policyFor(this)?.onChild?.(child, !byModelRuntime.has(this._modelRuntime));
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
