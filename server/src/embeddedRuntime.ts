/**
 * The default agent runtime: a Pi SDK `AgentSession` living in this process.
 *
 * Everything here was in index.ts before the runtime boundary existed, and the
 * translation it does is deliberately thin — the normalized event union and the
 * snapshot were derived *from* this backend, so any divergence would be a bug
 * rather than an adaptation. The RPC runtime is the one doing real work to match.
 */
import type { AgentSession, CreateAgentSessionRuntimeFactory, SessionManager } from "@earendil-works/pi-coding-agent";
import { createAgentSessionRuntime } from "@earendil-works/pi-coding-agent";
import type {
  AgentResourceInfo,
  ArgumentCompletion,
  CommandInfo,
  ContextUsage,
  ExtensionUIRequest,
  ExtensionUIResponse,
  ModelChoice,
  ThinkingLevel,
  WireImage,
} from "@pi-outpost/shared";
import { normalizeThinkingLevels } from "@pi-outpost/shared";
import type {
  AgentRuntime,
  CredentialCapability,
  PromptDisposition,
  PromptOptions,
  ProviderStatus,
  LoginInteraction,
  RenderCapability,
  RuntimeEntry,
  RuntimeEvent,
  RuntimeModel,
  RuntimeSnapshot,
  RuntimeTreeNode,
  TitleCapability,
  UserBashOptions,
  UserBashResult,
} from "./agentRuntime.ts";
import { toolUpdateEvent, UserShellRefusedError } from "./agentRuntime.ts";
import {
  COMMAND_RUNNING_REFUSAL,
  EXTENSIONS_STARTING_REFUSAL,
  extensionShellRefusal,
  NO_SHELL_REFUSAL,
  resolveUserShell,
  TURN_RUNNING_REFUSAL,
  typedCommandsRun,
  typedBash,
} from "./userShell.ts";
import { CredentialError, providerConfig, type ProviderDeclaration, storeApiKey, storeProvider } from "./credentials.ts";
import { isCompactable } from "./compactable.ts";
import { extensionAppsOf, type ExtensionApps } from "./extensionApps.ts";
import { ExtensionUiBridge } from "./extensionUiBridge.ts";
import { generateSessionTitle } from "./sessions.ts";

export interface EmbeddedRuntimeOptions {
  factory: CreateAgentSessionRuntimeFactory;
  cwd: string;
  agentDir: string;
  sessionManager: SessionManager;
  /** Where the SDK's own model fallback warning goes, if it made one. */
  onModelFallback?: (message: string) => void;
}

/**
 * How long a caller waits on `bindExtensions` before it stops holding the session
 * it has behind the extensions it does not have yet.
 *
 * Past it, startup serves the interface and a `/new` hands over its session; the
 * binding finishes behind either, and says so when it lands. Short, because nothing
 * the agent does can run ahead of the binding: a prompt waits for it (see `prompt`),
 * so an extension that guards tool calls with rules it loads in `session_start` has
 * them before the first tool call. The grace only decides how long the interface
 * waits to show what the extensions contribute; they arrive with `extensions_bound`.
 */
const BIND_STALL_MS = 1000;

/** How long tool changes are gathered before they are told: an MCP server registers its tools one by one. */
const TOOLS_CHANGED_MS = 50;

/** Told to the client when a prompt waiting for the extensions is cancelled by abort. */
const PROMPT_CANCELLED_WHILE_BINDING = "The message was not sent: it was waiting for the extensions to finish starting.";

/** Total build time past which startup says where the time went, rather than only being slow. */
const SLOW_BUILD_MS = 2000;

/** How many events are held for a subscriber that has not arrived yet. */
const MAX_BUFFERED_EVENTS = 100;

/** When a session was built by the factory: its services, extensions loaded, and the session made. */
export interface SessionBuild {
  startedAt: number;
  endedAt: number;
}

/** One decimal is the resolution anyone acts on here. */
function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export async function createEmbeddedRuntime(options: EmbeddedRuntimeOptions): Promise<AgentRuntime> {
  // AgentSessionRuntime keeps the factory it is constructed with for every later
  // new/resume/fork. Keep that factory indirect so a Settings update can replace
  // the sandboxed toolset before starting the replacement session.
  let currentFactory = options.factory;
  // When the last session was built: a replacement's log says how long it took, apart from
  // leaving the previous session and binding the extensions (see reportReplacement)
  let lastBuild: SessionBuild | undefined;
  const sessionStartedAt = Date.now();
  const runtime = await createAgentSessionRuntime(async (factoryOptions) => {
    const startedAt = Date.now();
    try {
      return await currentFactory(factoryOptions);
    } finally {
      lastBuild = { startedAt, endedAt: Date.now() };
    }
  }, {
    cwd: options.cwd,
    agentDir: options.agentDir,
    sessionManager: options.sessionManager,
  });
  const loadMs = Date.now() - sessionStartedAt;
  if (runtime.modelFallbackMessage) options.onModelFallback?.(runtime.modelFallbackMessage);
  const embedded = new EmbeddedRuntime(runtime, options.agentDir, (factory) => {
    const previous = currentFactory;
    currentFactory = factory;
    return previous;
  }, () => lastBuild);
  const bindStartedAt = Date.now();
  await embedded.bind();
  const bindMs = Date.now() - bindStartedAt;
  // A slow start was previously indistinguishable from a wedged one, and the two
  // halves fail for unrelated reasons: loading is the SDK compiling and evaluating
  // every extension, binding is those extensions' own `session_start` handlers —
  // a language server starting, a repository being indexed, a question nobody can
  // answer yet. Only the second can be served around, so name both.
  if (loadMs + bindMs >= SLOW_BUILD_MS) {
    console.warn(
      `[pi] agent runtime built in ${seconds(loadMs + bindMs)} — session and extension load ${seconds(loadMs)}, extension bind ${seconds(bindMs)}`,
    );
  }
  return embedded;
}

/**
 * Whether `work` settles within `ms`.
 *
 * A rejection inside the window is re-thrown, because that is the caller's failure
 * to handle exactly as if it had awaited directly. A rejection *after* the window
 * belongs to whoever kept the original promise: this must not leave a second,
 * unobserved promise rejecting on its own, so the race observes an outcome rather
 * than reproducing it.
 */
async function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  const observed = work.then(
    () => true as const,
    (error: unknown) => ({ error }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Not unref'd: the timer is the only thing holding this wait together, and it is
  // always cleared below — an unref'd one lets a process with nothing else running
  // resolve its loop out from under the await.
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const outcome = await Promise.race([observed, timedOut]);
  if (timer) clearTimeout(timer);
  if (outcome === false) return false;
  if (outcome !== true) throw outcome.error;
  return true;
}

/**
 * How full the context window is, or nothing when the session cannot say.
 *
 * The SDK dereferences an assistant message's `usage` unguarded once the branch holds a
 * compaction entry, so a session that pairs a compaction with a reply carrying no
 * billing counters throws here rather than answering. A provider that reports no usage
 * is a supported configuration — a self-hosted model, most of it — and a session file is
 * parsed without validation, so an imported or hand-edited one can hold the same shape.
 *
 * Reported upstream five times and closed as not planned each time (earendil-works/pi
 * #6311, #6312, #6705, #8192, #8776), so it is guarded here: a snapshot is built for
 * every client on every connection, and a conversation that cannot be priced must still
 * open. The indicator goes quiet, which is the honest answer — the runtime genuinely
 * does not know — instead of costing the reader the session.
 */
function contextUsageOf(session: AgentSession): ContextUsage | undefined {
  try {
    const usage = session.getContextUsage() as ContextUsage | undefined;
    if (!usage) return undefined;
    const compactable = compactableOf(session);
    return { ...usage, ...(compactable === undefined ? {} : { compactable }) };
  } catch (error) {
    console.warn(
      `[pi] the context window size could not be computed for this session: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/** Undefined when it cannot be established: the control stays available, and pi answers on use. */
function compactableOf(session: AgentSession): boolean | undefined {
  try {
    return isCompactable(session.sessionManager.getBranch(), session.settingsManager.getCompactionSettings(session.model).keepRecentTokens);
  } catch {
    return undefined;
  }
}

type SdkRuntime = Awaited<ReturnType<typeof createAgentSessionRuntime>>;

/**
 * Exported for the tests that drive one method against a stand-in session. Everything
 * else builds one through `createEmbeddedRuntime`, which needs a real SDK runtime.
 */
/** How long a command may take to complete its arguments before the composer gets nothing. */
export const ARGUMENT_COMPLETION_TIMEOUT_MS = 2000;
/** The most completions one answer carries. */
export const MAX_ARGUMENT_COMPLETIONS = 100;

/** What a command returned, reduced to well-formed completions: text values and labels only. */
export function argumentCompletions(answer: unknown): ArgumentCompletion[] {
  if (!Array.isArray(answer)) return [];
  const items: ArgumentCompletion[] = [];
  for (const item of answer) {
    if (items.length >= MAX_ARGUMENT_COMPLETIONS) break;
    if (typeof item !== "object" || item === null) continue;
    const { value, label, description } = item as Record<string, unknown>;
    if (typeof value !== "string" || typeof label !== "string") continue;
    items.push({ value, label, ...(typeof description === "string" && description ? { description } : {}) });
  }
  return items;
}

export class EmbeddedRuntime implements AgentRuntime {
  readonly kind = "embedded";
  readonly ok = true;

  private readonly listeners = new Set<(event: RuntimeEvent) => void>();
  private readonly bridge = new ExtensionUiBridge(
    (request) => this.emit({ type: "extension_ui_request", request }),
    (id) => this.emit({ type: "extension_ui_settled", id }),
  );
  private unsubscribe: () => void = () => {};
  /** The current session's extension binding, settled whether it succeeded or failed. */
  private binding: Promise<void> = Promise.resolve();
  private bindingDone = true;
  /** Prompts waiting for the binding, released (cancelled) by abort. */
  private readonly waitingPrompts = new Set<() => void>();
  /**
   * Events emitted before anything subscribed.
   *
   * Binding starts inside `createEmbeddedRuntime`, before the server holds the
   * runtime it subscribes to — so an extension that asks a question from its
   * `session_start` handler emitted into an empty listener set and the dialog was
   * dropped. Its handler then waited on an answer nobody could be shown how to
   * give, and the whole startup stood behind that wait. Held here instead and
   * replayed to the first subscriber, which is the same moment any event arriving
   * a millisecond later would reach.
   */
  private readonly buffered: RuntimeEvent[] = [];
  /** Whether the replay has happened; after it, an empty listener set means nobody is listening. */
  private replayed = false;

  constructor(
    private readonly runtime: SdkRuntime,
    private readonly agentDir: string,
    private readonly replaceFactory?: (factory: CreateAgentSessionRuntimeFactory) => CreateAgentSessionRuntimeFactory,
    private readonly lastBuild?: () => SessionBuild | undefined,
  ) {}

  private get session(): AgentSession {
    return this.runtime.session;
  }

  get extensionApps(): ExtensionApps | undefined {
    return extensionAppsOf(this.runtime.services);
  }

  private emit(event: RuntimeEvent): void {
    if (!this.replayed) {
      // Bounded: the buffer exists for a dialog and the handful of notifications
      // around it. A binding that emits more than this before anyone is listening
      // is not a stream anyone is going to read back.
      if (this.buffered.length < MAX_BUFFERED_EVENTS) this.buffered.push(event);
      return;
    }
    for (const listener of this.listeners) listener(event);
  }

  subscribe(listener: (event: RuntimeEvent) => void): () => void {
    this.listeners.add(listener);
    if (!this.replayed) {
      this.replayed = true;
      for (const event of this.buffered.splice(0)) listener(event);
    }
    return () => this.listeners.delete(listener);
  }

  // --- state ---------------------------------------------------------------

  snapshot(): RuntimeSnapshot {
    const session = this.session;
    const model = session.model as { provider?: string; id?: string; name?: string; reasoning?: boolean } | undefined;
    // The SDK knows which levels this model honours; a missing method (older SDK)
    // or a throw degrades to "cannot say", and the client offers the full set.
    let acceptedLevels: unknown;
    try {
      acceptedLevels = (session as { getAvailableThinkingLevels?: () => unknown }).getAvailableThinkingLevels?.();
    } catch {
      acceptedLevels = undefined;
    }
    const thinkingLevels = normalizeThinkingLevels(acceptedLevels);
    return {
      sessionId: session.sessionId,
      sessionFile: session.sessionManager.getSessionFile(),
      ...((): { sessionName?: string } => {
        const name = session.sessionManager.getSessionName()?.trim();
        return name ? { sessionName: name } : {};
      })(),
      ...(model?.provider && model.id
        ? { model: { provider: model.provider, id: model.id, name: model.name, reasoning: model.reasoning } }
        : {}),
      thinkingLevel: session.thinkingLevel as ThinkingLevel,
      ...(thinkingLevels ? { thinkingLevels } : {}),
      isStreaming: session.isStreaming,
      ...(this.bindingDone ? {} : { extensionsBinding: true }),
      // With the message being written, as the RPC runtime has it: the session holds it only once it
      // is finished, and a page that joins meanwhile would miss its beginning.
      messages: [...session.messages, ...(session.agent.state.streamingMessage ? [session.agent.state.streamingMessage] : [])] as unknown[],
      models: this.models(),
      commands: this.commands(),
      resources: this.resources(),
      resourceCapabilities: { skills: "available", extensions: "available" },
      contextUsage: contextUsageOf(session),
      providers: this.providers(),
      extensionPaths: session.extensionRunner.getExtensionPaths(),
      tools: this.tools(),
      ...(typedCommandsRun(session) ? { userShell: true } : {}),
    };
  }

  private models(): ModelChoice[] {
    return this.runtime.services.modelRuntime.getAvailableSnapshot().map((model) => ({
      provider: model.provider,
      id: model.id,
      name: model.name,
      reasoning: model.reasoning,
    }));
  }

  private toolsChangedTimer?: ReturnType<typeof setTimeout>;
  private observedSessions = new WeakSet<AgentSession>();

  /**
   * Say when the session's tools change. The SDK has no event for it, but it assigns
   * `agent.state.tools` each time a tool is registered, hidden, activated or deactivated, and
   * once per request with nothing changed: so the list is compared, and with the one at the
   * previous assignment, not the last one told. A snapshot sent between two changes that cancel
   * out showed a list that is now wrong, and only telling it again corrects that.
   */
  private observeTools(session: AgentSession): void {
    clearTimeout(this.toolsChangedTimer);
    if (this.observedSessions.has(session)) return;
    const state = session.agent?.state as object | undefined;
    const tools = state && Object.getOwnPropertyDescriptor(state, "tools");
    if (!state || !tools?.get || !tools.set || !tools.configurable) return;
    const assign = tools.set;
    this.observedSessions.add(session);
    const listed = () => JSON.stringify(this.toolsOf(session));
    let previous = listed();
    Object.defineProperty(state, "tools", {
      ...tools,
      set: (next: unknown) => {
        assign.call(state, next);
        if (this.session !== session) return;
        const current = listed();
        if (current === previous) return;
        previous = current;
        clearTimeout(this.toolsChangedTimer);
        this.toolsChangedTimer = setTimeout(() => {
          if (this.session === session) this.emit({ type: "tools_changed" });
        }, TOOLS_CHANGED_MS);
        this.toolsChangedTimer.unref?.();
      },
    });
  }

  private tools(): { name: string; active: boolean }[] {
    return this.toolsOf(this.session);
  }

  private toolsOf(session: AgentSession): { name: string; active: boolean }[] {
    const active = new Set(session.getActiveToolNames());
    return session
      .getAllTools()
      .map((tool) => ({ name: tool.name, active: active.has(tool.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Which providers can answer, and whether their credentials resolve. Kept apart
   * from the model list because "nothing is configured" (onboard the user) and
   * "configured, but `allowedModels` leaves nothing" are different problems.
   */
  private providers(): ProviderStatus[] {
    const modelRuntime = this.runtime.services.modelRuntime;
    const providers = new Map<string, ProviderStatus>();
    for (const provider of modelRuntime.getProviders()) {
      if (providers.has(provider.id)) continue;
      const status = modelRuntime.getProviderAuthStatus(provider.id);
      const methods = [...(provider.auth.oauth ? (["oauth"] as const) : []), ...(provider.auth.apiKey?.login ? (["api_key"] as const) : [])];
      providers.set(provider.id, {
        id: provider.id,
        name: provider.name ?? provider.id,
        configured: status.configured,
        ...(methods.length ? { methods } : {}),
        ...(status.configured ? { auth: modelRuntime.isUsingOAuth(provider.id) ? ("oauth" as const) : ("api_key" as const) } : {}),
        ...(status.source ? { source: status.source } : {}),
        ...(status.label ? { label: status.label } : {}),
        ...(provider.auth.oauth?.isSubscription ? { subscription: true } : {}),
      });
    }
    return [...providers.values()];
  }

  /**
   * Slash commands the composer can autocomplete. `session.prompt()` understands
   * all three: extension commands run immediately, prompt templates and
   * `/skill:name` are expanded before being sent to the model.
   */
  private commands(): CommandInfo[] {
    const commands: CommandInfo[] = [];
    for (const command of this.session.extensionRunner.getRegisteredCommands()) {
      commands.push({
        name: command.invocationName,
        ...(command.description ? { description: command.description } : {}),
        source: "extension",
        ...(typeof command.getArgumentCompletions === "function" ? { completesArguments: true as const } : {}),
      });
    }
    const { prompts } = this.runtime.services.resourceLoader.getPrompts();
    for (const prompt of prompts) {
      commands.push({
        name: prompt.name,
        ...(prompt.description ? { description: prompt.description } : {}),
        ...(prompt.argumentHint ? { argumentHint: prompt.argumentHint } : {}),
        source: "prompt",
      });
    }
    const { skills } = this.runtime.services.resourceLoader.getSkills();
    for (const skill of skills) {
      commands.push({
        name: `skill:${skill.name}`,
        ...(skill.description ? { description: skill.description } : {}),
        source: "skill",
      });
    }
    return commands.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * What an extension command offers for its arguments typed so far — pi's `getArgumentCompletions`,
   * which its terminal shows as you type and pi-outpost's composer lists the same way. Bounded: a
   * command that throws, answers something other than a list or takes longer than
   * ARGUMENT_COMPLETION_TIMEOUT_MS gives nothing, and at most MAX_ARGUMENT_COMPLETIONS come back.
   */
  async completeCommandArguments(name: string, argumentPrefix: string): Promise<ArgumentCompletion[]> {
    const command = this.session.extensionRunner.getCommand(name);
    const complete = command?.getArgumentCompletions;
    if (typeof complete !== "function") return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const answer: unknown = await Promise.race([
        Promise.resolve().then(() => complete.call(command, argumentPrefix)),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), ARGUMENT_COMPLETION_TIMEOUT_MS);
        }),
      ]);
      return argumentCompletions(answer);
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private resources(): AgentResourceInfo[] {
    const resources: AgentResourceInfo[] = [];
    const { skills } = this.runtime.services.resourceLoader.getSkills();
    for (const skill of skills) {
      const resourcePath = skill.filePath || skill.sourceInfo?.path;
      resources.push({
        id: `skill:${resourcePath || skill.name}`,
        kind: "skill",
        name: skill.name,
        origin: /built|bundled/i.test(skill.sourceInfo?.source ?? "") ? "built-in" : "runtime",
        ...(resourcePath ? { path: resourcePath } : { unavailableReason: "This runtime did not report a skill path" }),
      });
    }
    for (const extensionPath of this.session.extensionRunner.getExtensionPaths()) {
      // Pi reports built-in extensions using markers such as `<inline:codemode>`.
      // They are loaded runtime extensions, but not filesystem resources: passing
      // these markers into resource provenance makes inventory code treat them as
      // paths and fail realpath/lookups.
      if (/^<inline:[^>]+>$/.test(extensionPath)) continue;
      const name = extensionPath.split(/[\\/]/).filter(Boolean).at(-1)?.replace(/\.[^.]+$/, "") ?? extensionPath;
      resources.push({ id: `extension:${extensionPath}`, kind: "extension", name, origin: "runtime", path: extensionPath });
    }
    return resources.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  tree(): { roots: RuntimeTreeNode[]; leafId: string | null } {
    const manager = this.session.sessionManager;
    return { roots: manager.getTree() as RuntimeTreeNode[], leafId: manager.getLeafId() ?? null };
  }

  entries(): RuntimeEntry[] {
    return this.session.sessionManager.getEntries() as RuntimeEntry[];
  }

  contextEntries(): RuntimeEntry[] {
    return this.session.sessionManager.buildContextEntries() as RuntimeEntry[];
  }

  branchEntries(): RuntimeEntry[] {
    // getBranch walks the leaf's parent chain to the root and reverses it, so the
    // entries arrive in the order they were appended and compaction entries are
    // passed through rather than treated as a floor.
    return this.session.sessionManager.getBranch() as RuntimeEntry[];
  }

  takeDiagnostics(): { type: "info" | "warning" | "error"; message: string }[] {
    const runtime = this.runtime as { takeUnreportedDiagnostics?: () => { type: "info" | "warning" | "error"; message: string }[] };
    return typeof runtime.takeUnreportedDiagnostics === "function" ? runtime.takeUnreportedDiagnostics() : [];
  }

  // --- binding -------------------------------------------------------------

  private executionTools?: AgentSession["agent"]["state"]["tools"];
  private preparedSessions = new WeakSet<AgentSession>();

  /**
   * Event subscriptions attach to one AgentSession — rebind after replacement.
   *
   * `graceMs` bounds how long the caller waits for the extensions themselves.
   * `bindExtensions` runs every extension's `session_start` handler, and there is
   * no bound on what one of those may do: start a language server, index a
   * repository, ask the user something. pi's own interactive mode renders and
   * subscribes before it awaits that call (`rebindCurrentSession({
   * renderBeforeBind: true })`); the server awaited it before it would serve at
   * all, so each of those seconds was a browser reconnecting against a socket
   * answering 1013 "starting up", with nothing in the log but the stall warning.
   *
   * The same bound covers a session replacement, where the identical wait sat
   * between `/new` and a usable session. The session object exists either way
   * before its extensions have finished starting up, and it is the session the
   * caller is waiting for: the tools were registered when the extensions loaded,
   * and what binding adds — contributed skills, a `session_start` handler's own
   * work — arrives afterwards through `extensions_bound`.
   */
  async bind(options?: { graceMs?: number }): Promise<void> {
    const session = this.session;
    if (!this.preparedSessions.has(session)) {
      this.preparedSessions.add(session);
      const prepare = session.agent.prepareRequest;
      session.agent.prepareRequest = async (request, signal) => {
        const prepared = await prepare?.(request, signal);
        this.executionTools = (prepared?.context ?? request.context).tools;
        return prepared || undefined;
      };
    }
    this.unsubscribe = this.session.subscribe((event: any) => this.translate(event));
    this.observeTools(this.session);
    const bound = this.session;
    const startedAt = Date.now();
    const binding = this.bindExtensions();
    const settled = binding.then(
      () => {},
      () => {},
    );
    this.binding = settled;
    this.bindingDone = false;
    void settled.then(() => {
      if (this.binding === settled) this.bindingDone = true;
    });
    if (await settlesWithin(binding, options?.graceMs ?? BIND_STALL_MS)) return;
    console.warn(
      `[pi] extensions have not bound after ${seconds(options?.graceMs ?? BIND_STALL_MS)} — the session is usable now; they attach when they finish`,
    );
    void binding.then(
      () => {
        // A binding left behind by a session that has since been replaced has
        // nothing to announce: its skills went with it, and the snapshot the
        // announcement refreshes describes the session that took its place.
        if (this.session !== bound) return;
        console.warn(`[pi] extensions bound after ${seconds(Date.now() - startedAt)}`);
        this.emit({ type: "extensions_bound", elapsedMs: Date.now() - startedAt });
      },
      (error: unknown) => {
        // Not fatal the way a failure inside the grace is: the session is already
        // serving, so this is reported and the runtime keeps the tools it has.
        if (this.session !== bound) return;
        this.emit({ type: "error", message: `[extensions] ${error instanceof Error ? error.message : String(error)}` });
      },
    );
  }

  private translate(event: any): void {
    // Script-issued calls belong to the parent's persisted result and renderer.
    if (event.parentToolCallId !== undefined && event.type.startsWith("tool_execution_")) return;
    switch (event.type) {
      case "agent_start":
        this.emit({ type: "agent_start" });
        break;
      case "agent_end":
        this.executionTools = undefined;
        this.emit({ type: "agent_end" });
        break;
      case "agent_settled":
        this.emit({ type: "agent_settled" });
        break;
      case "message_start":
        if (event.message.role === "assistant") this.emit({ type: "assistant_start" });
        break;
      case "message_update": {
        const delta = event.assistantMessageEvent;
        if (delta.type === "text_delta") {
          this.emit({ type: "block_delta", block: "text", contentIndex: delta.contentIndex, delta: delta.delta });
        } else if (delta.type === "thinking_delta") {
          this.emit({ type: "block_delta", block: "thinking", contentIndex: delta.contentIndex, delta: delta.delta });
        }
        break;
      }
      case "entry_appended":
        if (event.entry?.type === "usage") this.emit({ type: "usage_recorded" });
        break;
      case "message_end":
        if (event.message.role === "assistant") {
          this.emit({ type: "assistant_end", message: event.message });
        } else if (event.message.role === "custom" && event.message.display) {
          this.emit({ type: "custom_message", message: event.message });
        }
        break;
      case "tool_execution_start":
        // Declarations have already reached the provider. Resolve a remembered name
        // in the execution snapshot, retaining SDK validation and extension hooks.
        // Any deferred tool, not only ours: one an extension registers deferred is as
        // loadable by tool_search, and a model calling it by name is the same case.
        // Deferred only — a `direct` tool someone switched off stays off.
        if (this.session.getToolDefinition(event.toolName)?.exposure === "deferred" && this.session.getCallableToolNames().includes(event.toolName)) {
          this.setToolPublished(event.toolName, true);
          const tool = this.session.agent.state.tools.find((candidate) => candidate.name === event.toolName);
          if (tool && this.executionTools && !this.executionTools.some((candidate) => candidate.name === tool.name)) this.executionTools.push(tool);
        }
        this.emit({ type: "tool_start", toolCallId: event.toolCallId, toolName: event.toolName, args: event.args });
        break;
      case "tool_execution_update":
        this.emit({ ...toolUpdateEvent(event.toolCallId, event.partialResult), toolName: event.toolName });
        break;
      case "tool_execution_end":
        this.emit({
          type: "tool_end",
          toolCallId: event.toolCallId,
          toolName: event.toolName ?? "tool",
          content: event.result?.content,
          details: event.result?.details,
          isError: event.isError ?? false,
        });
        break;
      case "queue_update":
        this.emit({ type: "queue", steering: [...event.steering], followUp: [...event.followUp] });
        break;
      case "thinking_level_changed":
        this.emit({ type: "thinking_changed", level: event.level as ThinkingLevel });
        break;
      case "compaction_start":
        this.emit({ type: "compaction_start" });
        break;
      case "compaction_end":
        this.emit({ type: "compaction_end", ...(event.errorMessage ? { errorMessage: event.errorMessage } : {}) });
        break;
      default:
        break;
    }
  }

  /**
   * (Re)bind the extension runtime — UI bridge, mode, error reporting — to the
   * current session.
   *
   * This has been observed never to settle: an extension whose `session_start`
   * handler asks a question waits for an answer, and until a client is listening
   * there is nobody to ask. Whether the caller waits for it is `bind()`'s decision.
   */
  private async bindExtensions(): Promise<void> {
    const apps = this.extensionApps;
    if (apps) {
      apps.onPush = (push) => {
        // An extension of a session since replaced may still hold its handle.
        if (apps === this.extensionApps) this.emit({ type: "extension_app_data", push });
      };
    }
    await this.session.bindExtensions({
      // Cast: structurally satisfies ExtensionUIContext (verified against the SDK's
      // own RPC-mode implementation). The bridge also supplies a real SDK theme.
      uiContext: this.bridge.createContext() as any,
      mode: "rpc",
      shutdownHandler: () => {
        // Unlike pi's one-shot RPC subprocess, this server is long-lived and shared
        // across tabs/sessions — an extension asking to "shut down" shouldn't kill it.
        console.warn("[pi] extension requested shutdown — ignored (pi-outpost is a persistent server)");
      },
      onError: (err) => {
        this.emit({ type: "error", message: `[extension ${err.extensionPath}] ${err.error}` });
      },
    });
  }

  /** After a session replacement, `runtime.session` is a new object — rewire everything to it. */
  private async rebind(): Promise<void> {
    this.bridge.cancelAll();
    this.emit({ type: "dialogs_cancelled" });
    this.unsubscribe();
    await this.bind();
    this.emit({ type: "session_replaced" });
  }

  // --- commands ------------------------------------------------------------

  /**
   * Send a prompt — once the session's extensions have finished binding.
   *
   * An extension may load in `session_start` the rules it applies to every tool call
   * (pi-landstrip restores its agent's permission rules there); a turn run before
   * that would call tools those rules were meant to judge. So a prompt, and an
   * extension command typed as one, waits for the binding. A binding can wait on a
   * question to the user, or never end: abort releases a waiting prompt, unsent.
   */
  async prompt(text: string, options?: PromptOptions): Promise<void> {
    if (!this.bindingDone) {
      const binding = this.binding;
      let release!: () => void;
      const cancelled = new Promise<"cancelled">((resolve) => {
        release = () => resolve("cancelled");
      });
      this.waitingPrompts.add(release);
      try {
        if ((await Promise.race([binding.then(() => "bound" as const), cancelled])) === "cancelled") {
          options?.onAccepted?.(false);
          this.emit({ type: "error", message: PROMPT_CANCELLED_WHILE_BINDING });
          return;
        }
      } finally {
        this.waitingPrompts.delete(release);
      }
    }
    const session = this.session;
    const images = options?.images;
    await session.prompt(text, {
      preflightResult: (disposition: PromptDisposition) => options?.onAccepted?.(true, disposition),
      ...(images?.length ? { images: images.map((image) => ({ type: "image" as const, ...image })) } : {}),
      ...(session.isStreaming ? { streamingBehavior: "steer" as const } : {}),
    } as never);
  }

  async abort(): Promise<void> {
    for (const release of [...this.waitingPrompts]) release();
    await this.session.abort();
  }

  readonly canClearQueue = true;

  async clearQueue(): Promise<{ steering: string[]; followUp: string[] }> {
    return this.session.clearQueue();
  }

  async queueMessage(text: string, images: WireImage[] | undefined, kind: "steer" | "followUp"): Promise<PromptDisposition> {
    const content = images?.length ? images.map((image) => ({ type: "image" as const, ...image })) : undefined;
    return kind === "steer" ? this.session.steer(text, content) : this.session.followUp(text, content);
  }

  async setModel(provider: string, id: string): Promise<RuntimeModel> {
    const model = this.runtime.services.modelRuntime.getModel(provider, id);
    if (!model) throw new Error(`Unknown model ${provider}/${id}`);
    await this.session.setModel(model);
    return { provider: model.provider, id: model.id, name: model.name, reasoning: model.reasoning };
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    this.session.setThinkingLevel(level as never);
  }

  /**
   * A command the user typed with `!`, run as pi's terminal runs it — an extension's `user_bash`
   * handler first, then `executeBash`, which records it in the session — except in which shell:
   * the agent's own, never one of its own (userShell.ts).
   */
  async runUserBash(command: string, options: UserBashOptions): Promise<UserBashResult> {
    const session = this.session;
    if (!this.bindingDone) throw new UserShellRefusedError(EXTENSIONS_STARTING_REFUSAL);
    if (session.isStreaming || session.isCompacting) throw new UserShellRefusedError(TURN_RUNNING_REFUSAL);
    if (session.isBashRunning) throw new UserShellRefusedError(COMMAND_RUNNING_REFUSAL);
    const { excludeFromContext } = options;
    if (options.shell.kind !== "agent") {
      // The terminal's shell, as pi's terminal runs `!`: an extension's `user_bash` handler first,
      // then pi's local shell, or the terminal runner's operations when the terminal is confined.
      options.onStart?.();
      const handled = await session.extensionRunner.emitUserBash({ type: "user_bash", command, excludeFromContext, cwd: session.sessionManager.getCwd() });
      if (handled?.result) {
        session.recordBashResult(command, handled.result, { excludeFromContext });
        if (handled.result.output) options.onOutput?.(handled.result.output);
        return handled.result;
      }
      // Confined, an extension's own operations do not replace the runner's: that would run unconfined.
      // Unconfined, an extension's come first, as in pi's terminal; then the terminal's local shell.
      const operations = options.shell.kind === "operations" ? options.shell.operations : (handled?.operations ?? options.shell.operations ?? typedBash(session.settingsManager.getShellPath()));
      return session.executeBash(command, options.onOutput, { excludeFromContext, operations });
    }
    const shell = resolveUserShell(session);
    if (shell.kind === "none") throw new UserShellRefusedError(NO_SHELL_REFUSAL);
    const handled = await session.extensionRunner.emitUserBash({
      type: "user_bash",
      command,
      excludeFromContext,
      cwd: session.sessionManager.getCwd(),
    });
    if (handled?.result) {
      session.recordBashResult(command, handled.result, { excludeFromContext });
      if (handled.result.output) options.onOutput?.(handled.result.output);
      return handled.result;
    }
    const operations = handled?.operations ?? (shell.kind === "operations" ? shell.operations : undefined);
    if (!operations) throw new UserShellRefusedError(extensionShellRefusal(shell.kind === "extension" ? shell.source : "an extension"));
    options.onStart?.();
    return session.executeBash(command, options.onOutput, { excludeFromContext, operations });
  }

  abortUserBash(): void {
    this.session.abortBash();
  }

  /**
   * `setActiveToolsByName` rebuilds the system prompt around the new set, so a tool
   * withheld here is not described either — which is the point: the schema is what
   * costs, and it is sent on every request whether or not anything uses it.
   *
   * Idempotent, and silent about a name the session never registered: the caller is
   * describing what should be published, not asserting what exists.
   */
  setToolPublished(name: string, published: boolean): boolean {
    if (this.session.getToolDefinition(name) === undefined) return false;
    const active = new Set(this.session.getActiveToolNames());
    if (active.has(name) === published) return true;
    if (published) active.add(name);
    else active.delete(name);
    this.session.setActiveToolsByName([...active]);
    return true;
  }

  async compact(): Promise<void> {
    await this.session.compact();
  }

  async setSessionName(name: string): Promise<void> {
    this.session.setSessionName(name);
  }

  async newSession(): Promise<{ cancelled: boolean }> {
    return this.replace("new session", () => this.runtime.newSession());
  }

  async switchSession(sessionPath: string): Promise<{ cancelled: boolean }> {
    return this.replace("session switch", () => this.runtime.switchSession(sessionPath));
  }

  async fork(entryId: string): Promise<{ cancelled: boolean; selectedText?: string }> {
    return this.replace("fork", () => this.runtime.fork(entryId));
  }

  /** Replaces the session through the SDK, binds the new one, and says where a slow one's time went. */
  private async replace<T extends { cancelled: boolean }>(what: string, sdkReplace: () => Promise<T>): Promise<T> {
    const startedAt = Date.now();
    const result = await sdkReplace();
    if (result.cancelled) return result;
    const bindStartedAt = Date.now();
    await this.rebind();
    this.reportReplacement(what, startedAt, bindStartedAt);
    return result;
  }

  /**
   * A replacement is not a new conversation alone: the SDK shuts the previous session's
   * extensions down, builds the session again from its factory — services, every extension
   * loaded and evaluated, skills read — and its extensions start again (an MCP adapter
   * reconnecting its servers). A slow one, like a slow start, says which of the three it was.
   */
  private reportReplacement(what: string, startedAt: number, bindStartedAt: number): void {
    const doneAt = Date.now();
    if (doneAt - startedAt < SLOW_BUILD_MS) return;
    const build = this.lastBuild?.();
    const parts: string[] = [];
    // Only a build made for this replacement: none means the factory never ran, or ran before it
    if (build !== undefined && build.startedAt >= startedAt) {
      parts.push(`previous session shutdown ${seconds(build.startedAt - startedAt)}`);
      parts.push(`session and extension load ${seconds(build.endedAt - build.startedAt)}`);
    }
    parts.push(`extension bind ${seconds(doneAt - bindStartedAt)}${this.bindingDone ? "" : " and still binding"}`);
    console.warn(`[pi] ${what} took ${seconds(doneAt - startedAt)} — ${parts.join(", ")}`);
  }

  async navigateTree(entryId: string): Promise<{ cancelled: boolean; editorText?: string }> {
    return await this.session.navigateTree(entryId);
  }

  /**
   * Rebuild the toolset by starting a fresh session: the runtime factory reads the
   * sandbox configuration when it constructs a session, so a new one is what makes
   * an updated sandbox take effect.
   */
  async rebuildTools(factory?: CreateAgentSessionRuntimeFactory): Promise<{ cancelled: boolean }> {
    const previousSession = this.session;
    let previousFactory: CreateAgentSessionRuntimeFactory | undefined;
    if (factory) {
      if (!this.replaceFactory) throw new Error("This embedded runtime cannot replace its session factory");
      previousFactory = this.replaceFactory(factory);
    }
    try {
      const result = await this.newSession();
      // A session_before_switch extension veto leaves the current session alive.
      // Its retained factory must stay paired with that session too: otherwise a
      // later user-created session would unexpectedly adopt settings we refused.
      if (result.cancelled && previousFactory && this.replaceFactory) this.replaceFactory(previousFactory);
      return result;
    } catch (error) {
      // bindExtensions can throw after the SDK has already installed the new
      // session. In that case the replacement factory belongs to the live session
      // and must remain current for recovery and later user-created sessions.
      // Restore only when the switch failed before the session object changed.
      if (this.session === previousSession && previousFactory && this.replaceFactory) {
        this.replaceFactory(previousFactory);
      }
      throw error;
    }
  }

  answerExtensionUI(response: ExtensionUIResponse): void {
    this.bridge.answer(response);
  }

  cancelPendingExtensionRequests(): void {
    this.bridge.cancelAll();
  }

  // --- capabilities --------------------------------------------------------

  readonly renderers: RenderCapability = {
    getToolDefinition: (name: string) => this.session.getToolDefinition(name),
    getToolRenderers: (name: string) =>
      this.session.extensionRunner.resolveToolRenderers(name, () => this.session.getToolDefinition(name)),
    getMessageRenderer: (customType: string) => this.session.extensionRunner.getMessageRenderer(customType),
  };

  readonly credentials: CredentialCapability = {
    storeApiKey: async (provider: string, apiKey: string, signal: AbortSignal) => {
      // Through the session's own ModelRuntime: the live registry reads its auth
      // through that instance, so a key written with any other one would sit on
      // disk while the agent still claims to have none.
      await storeApiKey(this.agentDir, provider, apiKey, this.runtime.services.modelRuntime, { signal });
    },
    declareProvider: async (provider: ProviderDeclaration) => {
      try {
        // Register *first*: it validates, and a declaration the registry rejects must
        // never reach models.json. The SDK falls back to built-in models only when that
        // file does not load — one bad entry would take the user's other providers with it.
        this.runtime.services.modelRuntime.registerProvider(provider.provider, providerConfig(provider));
        await storeProvider(this.agentDir, provider);
      } catch (error) {
        this.runtime.services.modelRuntime.unregisterProvider(provider.provider);
        throw error instanceof CredentialError ? error : new Error(String(error));
      }
    },
    login: async (provider: string, method: "oauth" | "api_key", interaction: LoginInteraction) => {
      await this.runtime.services.modelRuntime.login(provider, method, interaction, {
        // The installation's stable id, as pi's own /login gives it: some providers (OpenAI)
        // identify the agent host with it.
        getDeviceId: () => this.runtime.services.settingsManager.getOrCreateDeviceId(),
      });
    },
    logout: async (provider: string, signal: AbortSignal) => {
      await this.runtime.services.modelRuntime.logout(provider, { signal });
    },
    refreshModels: async (signal: AbortSignal) => {
      return await this.runtime.services.modelRuntime.refresh({ signal });
    },
    adoptModel: async (model: RuntimeModel) => {
      const target = this.runtime.services.modelRuntime.getModel(model.provider, model.id);
      if (target) await this.session.setModel(target);
    },
  };

  readonly titles: TitleCapability = {
    generateTitle: async (exchange: string, signal: AbortSignal) => {
      const session = this.session;
      const model = session.model;
      if (!model) return undefined;
      const auth = await this.runtime.services.modelRuntime.getAuth(model);
      if (!auth) return undefined;
      return await generateSessionTitle({
        exchange,
        model,
        auth: {
          apiKey: auth.auth.apiKey,
          headers: auth.auth.headers as Record<string, string> | undefined,
          env: auth.env,
        },
        // Same stream function as a real turn: a provider whose key lives in the
        // environment (the registry never resolves those) still authenticates.
        streamFn: session.agent.streamFunction,
        signal,
      });
    },
  };

  async dispose(): Promise<void> {
    clearTimeout(this.toolsChangedTimer);
    this.unsubscribe();
    this.bridge.cancelAll();
    await this.runtime.dispose();
  }
}
