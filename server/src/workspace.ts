/**
 * A workspace: one project the server holds open, and everything rooted at it.
 *
 * Before this existed, all of it lived as module-level bindings in index.ts —
 * `AGENT_CWD`, `BROWSER_ROOT`, `WRITABLE_ROOT`, `GIT`, `fileWatcher`,
 * `sandboxedTools`, `runtime`, `activeWorkPlan` — established once at boot and
 * never re-owned. That shape is what makes a server serve exactly one project:
 * there is no second copy of any of it to hand a second project.
 *
 * The set of fields here is not a design; it is an inventory. `handleUpdateConfig`
 * already had to rebuild precisely this list when the sandbox root moved, which is
 * how we know it is complete: anything it forgot would already be a bug today.
 *
 * What a workspace deliberately does NOT own: the HTTP server, the client set, the
 * credential store, and the agentDir. Those are the server's, shared across every
 * workspace, and duplicating them would fragment state that is genuinely global.
 */
import fs from "node:fs/promises";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { AgentRuntime } from "./agentRuntime.ts";
import type { PdfOcrMode, SandboxConfig } from "./config.ts";
import { SubAgentRoster } from "./subAgents.ts";
import { DOCUMENT_TOOLS } from "./documentTools.ts";
import { PROJECT_MODEL_TOOL } from "./projectModelTool.ts";
import { STRUCTURED_EXCHANGE_PROFILE_REGISTRY_PATH } from "@pi-outpost/shared/structured-exchange/profile";
import { type DirectoryWatcher, createDirectoryWatcher } from "./fileWatcher.ts";
import { type GitMetadataWatcher, createGitMetadataWatcher } from "./gitMetadataWatcher.ts";
import { resolveBrowserRoot, resolveWritableRoot } from "./fileBrowser.ts";
import { discoverRepos, whyGitCannotServe, type GitRepo } from "./git.ts";
import { HeldExtensionDisplay } from "./extensionDisplay.ts";
import { ExtensionRenderer } from "./extensionRender.ts";
import { QueuedPrompts } from "./queuedPrompts.ts";
import { createSandboxedTools, type OfficeTemplates } from "./sandbox.ts";
import { realRoot } from "./pathConfinement.ts";
import { SandboxGrantBroker } from "./sandboxGrantBroker.ts";
import { makeRulesFromGrant, rulesStoreFor, type SandboxRulesStore } from "./sandboxRules.ts";
import { createHash } from "node:crypto";
import type { ExtensionCandidate } from "./extensionApproval.ts";
import type { ProjectExtensionQuestion } from "@pi-outpost/shared";
import { ruleFromRefusal, rulesState } from "./sandboxRulesView.ts";
import { EMPTY_GRANT, type Grant, type GrantContext } from "./sandboxGrants.ts";
import { AgentBrowser } from "./agentBrowser.ts";
import type { SandboxRulesState, ServerMessage } from "@pi-outpost/shared";
import type { RenderSettings } from "./presentationRender.ts";
import type { ExtensionUIRequest, GitUnavailable, WorkPlan } from "@pi-outpost/shared";

/**
 * What a workspace needs to know about itself. A narrow slice of AppConfig rather
 * than the whole thing: everything else in that object is server-wide, and taking
 * the whole config here would let a second workspace read the first one's settings
 * by accident.
 */
export interface WorkspaceSettings {
  /** The project directory. Also the workspace's identity — see `Workspace.root`. */
  cwd: string;
  sandbox?: SandboxConfig;
}

/**
 * How long a burst of disk activity is collected before the repository set is
 * scanned again. The window opens on the first change and is not extended: a clone
 * writes continuously, and a resetting debounce would never fire while it did.
 */
const REPO_RESCAN_DEBOUNCE_MS = 500;

/** Server-wide limits a workspace passes through when it builds its toolset. */
export interface WorkspaceToolLimits {
  pdfMaxBytes: number;
  /** `pdf.ocr`: OCR of textless PDF pages with the Windows engine. */
  pdfOcr: PdfOcrMode;
  docxMaxBytes: number;
  xlsxMaxBytes: number;
  pptxMaxBytes: number;
  structuredExchangeMaxBytes: number;
  mailMaxBytes: number;
  /** How `pptx_render` finds and runs an office application. */
  officeRender?: RenderSettings;
  /** `docx.template` / `pptx.template`: the Office tools' default templates. */
  officeTemplates?: OfficeTemplates;
  /** What a `bash` confined by `sandbox.bashRunner` may never read: the provider keys and the configuration. */
  neverReadable?: { agentDir?: string; configFile?: string };
}

/** Facts needed to decide whether an open workspace may release its resources. */
export interface WorkspaceRetirementState {
  timeoutMs: number;
  now: number;
  lastUsedAt: number;
  watched: boolean;
  busy: boolean;
  readyForReview: boolean;
}

/**
 * Retirement policy kept independent from the timer that applies it, so the
 * disabled and busy boundaries are exact decisions rather than timing tests.
 */
export function shouldRetireWorkspace(state: WorkspaceRetirementState): boolean {
  return (
    state.timeoutMs > 0 &&
    !state.watched &&
    !state.busy &&
    !state.readyForReview &&
    state.now - state.lastUsedAt >= state.timeoutMs
  );
}

export interface WorkspaceOptions {
  settings: WorkspaceSettings;
  limits: WorkspaceToolLimits;
  /** Whether to watch the browser root. Server-wide (`config.files.watch`). */
  watchFiles: boolean;
  /**
   * Tools that are the same on both sides of the sandbox — they read and write
   * nothing on disk, so they are not confined and are appended to every toolset.
   */
  unconfinedTools: ToolDefinition[];
  /**
   * Where a directory change in THIS workspace goes. Scoped by the caller: a
   * watcher fires for one project's tree, and only clients bound to that project
   * may hear about it.
   */
  onDirectoryChanged: (relPath: string) => void;
  /**
   * Called with the workspace paths of documents the toolset has written for this
   * workspace — today, an email's unpacked attachments. The server publishes the
   * reader for each kind, inside the turn that wrote it.
   */
  onDocumentsWritten?: (paths: string[]) => void;
  /**
   * Where "this workspace's repository set changed" goes. Called only when the set
   * differs from the one it replaces, so a quiet re-scan says nothing.
   */
  onRepositoriesChanged?: () => void;
  /**
   * Where "this repository's state changed" goes — a commit, checkout or reset, from
   * anywhere — with the repository's id. See `gitMetadataWatcher.ts`.
   */
  onGitChanged?: (repoId: string) => void;
  /**
   * Builds the agent runtime for this workspace. Injected because the two runtime
   * flavours are assembled from configuration this object deliberately cannot see
   * (extensions, skills, prompt templates, RPC arguments).
   */
  createRuntime: (settings: WorkspaceSettings, sandboxedTools: ToolDefinition[] | undefined) => Promise<AgentRuntime>;
  /**
   * The directories of the skills this workspace's session loaded, readable by the
   * sandboxed read tools though outside the root. Filled once the session exists (see
   * `setSkillReadRoots`), and read on every call, so the toolset built before it sees it.
   * Set by `Workspace.create`; one object shared by every rebuild of this workspace.
   */
  skillReadRoots?: { dirs: readonly string[] };
  /**
   * Where this workspace's grant requests go, and whom they can ask (`sandboxGrantBroker.ts`).
   * Given the workspace, so one definition serves every construction site.
   */
  grantEvents?: {
    announce(workspace: Workspace, message: ServerMessage): void;
    hasClients(workspace: Workspace): boolean;
    onPendingChanged?(workspace: Workspace): void;
  };
  /** The browser the agent may open pages in (`agentBrowser.ts`), and where its pictures go. */
  agentBrowser?: { executable?: string; frame(workspace: Workspace, data: string): void };
  /** Set by `Workspace.create`: the session's browser. It starts nothing until the user accepts a page. */
  browser?: AgentBrowser;
  /** Set by `Workspace.create`: one broker shared by every rebuild of this workspace. */
  grants?: SandboxGrantBroker;
  /** Set by `Workspace.create`: the project's durable rules, under the agent directory. Absent without one. */
  rulesStore?: SandboxRulesStore;
}

/** The identity of a project's `index`th side session. */
export function sideSessionId(root: string, index: number): string {
  return `${root}#side-${index}`;
}

export class Workspace {
  /**
   * Identity is the resolved root path — no generated id to persist and reconcile.
   * Opening a directory that is already open is therefore a lookup rather than a
   * duplicate, and a reopened project finds its own history, since `SessionManager`
   * is already keyed by cwd.
   */
  readonly root: string;

  /**
   * Identity among the open workspaces. A project's main session is identified by its
   * root, as it always was; a side session — a second agent on the same directory —
   * by `<root>#side-<n>`. Everything that is about the directory keys on `root`;
   * everything that is about one conversation and its runtime keys on this.
   */
  readonly id: string;

  /** For a side session, its rank among the project's side sessions; undefined for a main session. */
  readonly sideIndex: number | undefined;

  /**
   * A side session's label: its conversation's name once it has one. Kept here
   * because the selector is built synchronously and the name lives in the session
   * file; the server refreshes it whenever it names or renames a conversation.
   */
  sideLabel: string | undefined;

  settings: WorkspaceSettings;

  /**
   * Renders this project's tool cards and custom messages, using the renderers
   * ITS extensions provide and its own cwd. Per-workspace because the alternative
   * was a process-wide one, configured by whichever project started last.
   */
  readonly renderer = new ExtensionRenderer();

  browserRoot: string;
  writableRoot: string | null | undefined;
  /**
   * Every repository serving this workspace, deepest-first. A set rather than one:
   * a project directory may be inside a repository, hold several underneath it, or
   * both, and a path is answered by whichever owns it.
   */
  repos: GitRepo[];
  /** Why `repos` is empty, when it is. Undefined whenever the workspace holds one. */
  gitUnavailable: GitUnavailable | undefined;
  fileWatcher: DirectoryWatcher | undefined;
  /** Watches each repository's git directory, for state changed from outside. */
  gitWatcher: GitMetadataWatcher | undefined;
  sandboxedTools: ToolDefinition[] | undefined;

  /**
   * How many turns each published document extractor has gone unused, and whether it was
   * ever used at all.
   *
   * A prompt naming `report.pdf` publishes `pdf_extract` before the turn goes out, and
   * the tool then has to earn its place in every later request. Two thresholds, because
   * the two silences mean different things: a tool that was **never** called was
   * published on a wrong guess — a file that does not exist, a document named in passing
   * — and goes at the end of that turn. One that **was** called is kept while the work
   * around it continues, since extraction is rarely a single call, and is forgotten only
   * once the conversation has plainly moved on.
   *
   * Naming the document, searching for the tool or directly calling a remembered
   * deferred tool republishes it. Session replacement reconstructs the counts from
   * the selected branch rather than losing the loadout on resume.
   */
  documentToolIdleTurns = new Map<string, number>();
  documentToolsEverUsed = new Set<string>();
  /** Called during the turn now running, so the end of it does not count as idle. */
  documentToolsUsedThisTurn = new Set<string>();
  /** When the last finished model request started: the calls now ending are the ones it made. */
  requestStartedAt: number | undefined;
  /** When the running turn started; undefined between turns. */
  turnStartedAt: number | undefined;
  /**
   * The project's model files — its structured-exchange registry and the paths it lists —
   * as last read, relative to the project. Naming, reading or writing one of them is what
   * publishes `present_project_model`, aged by the same maps as the extractors.
   */
  projectModelFiles: string[] = [STRUCTURED_EXCHANGE_PROFILE_REGISTRY_PATH];

  /** Loaded from the runtime's session file by the caller; null until then. */
  workPlan: WorkPlan | null = null;
  workPlanSessionFile: string | undefined;
  /**
   * Serialises writes to THIS workspace's plan. Per-workspace rather than global:
   * a shared chain would make two projects wait on each other's plan writes, which
   * is a queue neither of them has any reason to be in.
   */
  workPlanSync: Promise<void> = Promise.resolve();
  /** Session file a fork is inheriting its plan from, while that is in flight. */
  workPlanInheritanceSource: string | undefined;

  /** The sub-agents extensions started for this conversation. */
  readonly subAgents = new SubAgentRoster((id) => this.onSubAgentChange?.(id));
  onSubAgentChange?: (id: string) => void;

  /**
   * The dialogs this project's turn is blocked on, by id.
   *
   * Stored rather than derived: the runtime knows a request is outstanding, but not
   * that it is one a human must resolve, and a client bound to another project must
   * be able to learn this without subscribing to the conversation carrying it.
   *
   * The REQUEST is kept, not merely its id, because a client that comes back to
   * this project has to be shown the question again — it was sent once, to whoever
   * was bound at the time, and a switch away and back would otherwise leave a turn
   * blocked on a question nobody can reach any more.
   *
   * A map rather than a flag: several can be outstanding at once, and answering one
   * of them does not unblock the turn. Attention is "this map is non-empty", so it
   * clears when the last question is answered and not before.
   */
  readonly pendingDialogs = new Map<string, ExtensionUIRequest>();

  /** The statuses, widgets and title this session's extensions are showing. */
  readonly extensionDisplay = new HeldExtensionDisplay();

  get needsAttention(): boolean {
    return this.pendingDialogs.size > 0 || this.grants.hasPending || this.extensionQuestionsById.size > 0;
  }

  /** The project's extensions waiting for the user's say (`project-extension-approval`), by question id. */
  private extensionQuestionsById = new Map<string, { question: ProjectExtensionQuestion; candidate: ExtensionCandidate }>();

  /**
   * What the session just built left out for want of an answer: replaces the list, and tells the
   * project's clients. A question keeps its id while its content is unchanged, so a dialog shown
   * across a new conversation stays the same dialog.
   */
  setExtensionQuestions(candidates: readonly ExtensionCandidate[]): void {
    const next = new Map<string, { question: ProjectExtensionQuestion; candidate: ExtensionCandidate }>();
    for (const candidate of candidates) {
      const id = createHash("sha256").update(`${candidate.kind}\0${candidate.key}\0${candidate.hash}`).digest("hex").slice(0, 24);
      const question: ProjectExtensionQuestion = {
        id,
        kind: candidate.kind,
        label: candidate.label,
        ...(candidate.kind === "file" && candidate.contentPath ? { path: candidate.label } : candidate.kind === "mcp" ? { path: ".pi/mcp.json" } : {}),
        ...(candidate.size !== undefined ? { size: candidate.size } : {}),
      };
      next.set(id, { question, candidate });
    }
    const same = next.size === this.extensionQuestionsById.size && [...next.keys()].every((id) => this.extensionQuestionsById.has(id));
    this.extensionQuestionsById = next;
    if (same) return;
    this.options.grantEvents?.announce(this, { type: "extension_questions", questions: this.extensionQuestions() });
    this.options.grantEvents?.onPendingChanged?.(this);
  }

  extensionQuestions(): ProjectExtensionQuestion[] {
    return [...this.extensionQuestionsById.values()].map((entry) => entry.question);
  }

  /** Takes the question `id` off the list, for its answer: the first answer decides. */
  takeExtensionQuestion(id: string): ExtensionCandidate | undefined {
    const entry = this.extensionQuestionsById.get(id);
    if (!entry) return undefined;
    this.extensionQuestionsById.delete(id);
    this.options.grantEvents?.announce(this, { type: "extension_questions", questions: this.extensionQuestions() });
    this.options.grantEvents?.onPendingChanged?.(this);
    return entry.candidate;
  }

  /** The page the agent has open, in a browser of this session alone (`agentBrowser.ts`). */
  get browser(): AgentBrowser {
    return this.options.browser!;
  }

  /** The agent's grant requests and the session's grants (`sandboxGrantBroker.ts`). */
  get grants(): SandboxGrantBroker {
    return this.options.grants!;
  }

  private unwatchRules?: () => void;
  private rulesAnnounce?: ReturnType<typeof setTimeout>;

  /**
   * Every change to the project's rules or recorded refusals reaches this workspace's clients:
   * a rule made in another tab, a refusal met by a running command. Gathered over a moment, as a
   * command can be refused many things at once.
   */
  private watchRules(store: SandboxRulesStore, events: NonNullable<WorkspaceOptions["grantEvents"]>): void {
    this.unwatchRules = store.onChange(() => {
      if (this.stopped || this.rulesAnnounce !== undefined) return;
      this.rulesAnnounce = setTimeout(() => {
        this.rulesAnnounce = undefined;
        if (this.stopped) return;
        void this.sandboxRules().then((state) => state && events.announce(this, { type: "sandbox_rules", state }), () => {});
      }, 150);
    });
  }

  /** What may be granted, and what the sandbox already gives: the rules are checked against it. */
  private grantContext(): GrantContext {
    const sandbox = this.options.settings.sandbox;
    return {
      root: sandbox?.root ?? this.root,
      allowWrite: sandbox?.allowWrite ?? false,
      ...(sandbox?.writableRoot ? { writableRoot: sandbox.writableRoot } : {}),
      ...this.options.limits.neverReadable,
      wslc: sandbox?.bashImage !== undefined,
      ...(sandbox?.gitWritable ? { gitWritable: true } : {}),
      ...(sandbox?.automationWritable ? { automationWritable: true } : {}),
    };
  }

  /** The project's rules and recorded refusals, for the interface. Undefined: the project keeps none. */
  async sandboxRules(): Promise<SandboxRulesState | undefined> {
    const store = this.options.rulesStore;
    return store ? rulesState(store, this.options.settings.sandbox, this.grantContext()) : undefined;
  }

  /** The user makes a rule from a recorded refusal, in the interface. */
  async makeSandboxRule(key: string, decision: "allow" | "refuse"): Promise<{ ok: true } | { ok: false; message: string }> {
    const store = this.options.rulesStore;
    if (!store) return { ok: false, message: "This project keeps no rules." };
    return ruleFromRefusal(store, this.options.settings.sandbox, this.grantContext(), key, decision);
  }

  /** The user revokes a rule: false when there was none with this id. */
  async revokeSandboxRule(id: string): Promise<boolean> {
    return (await this.options.rulesStore?.revoke(id)) ?? false;
  }

  /**
   * A session switch, fork or prompt edit is in flight here.
   *
   * Per-workspace rather than server-wide: two projects have separate runtimes and
   * separate session files, so navigating one has no reason to refuse the same
   * operation in the other.
   *
   * Set back to false, it releases what waits on `afterReplacement`: the runtime says
   * `session_replaced` before the switch has finished, so a client acting on that event
   * can send a prompt while it is still in flight.
   */
  get replacingSession(): boolean {
    return this.replacing;
  }
  set replacingSession(value: boolean) {
    this.replacing = value;
    if (value) return;
    const waiting = this.replacementWaiters.splice(0);
    for (const resume of waiting) resume();
  }
  private replacing = false;
  private readonly replacementWaiters: Array<() => void> = [];

  /** Resolves once no session switch is in flight here: at once when none is. */
  afterReplacement(): Promise<void> {
    if (!this.replacing) return Promise.resolve();
    return new Promise((resume) => this.replacementWaiters.push(resume));
  }

  /** The prompts waiting in the agent's queue, as the user typed them. */
  readonly queuedPrompts = new QueuedPrompts();

  /**
   * Serialises what changes the agent's queue — a prompt sent during a turn, an edit, a
   * removal — up to the point the runtime has accepted it, so that none lands in the
   * middle of another's take-back and re-queue.
   */
  queueLock: Promise<void> = Promise.resolve();

  /**
   * When this project last had a client watching it, or a turn running.
   *
   * Touched rather than computed: "unused since" is a fact about attention, and
   * nothing else in here records when attention stopped.
   */
  lastUsedAt = Date.now();

  /**
   * Undefined until the runtime is attached. Deliberately late-bound: the HTTP
   * server starts before the agent (branding must not wait behind model, extension
   * and skill loading), and a workspace's session is built on first open rather
   * than at startup — so "resources exist, runtime does not yet" is a real state,
   * not a construction artefact.
   *
   * Private, and reached through `agent`: a caller that has one of these in hand
   * wants the runtime, not a question about whether there is one.
   */
  private _runtime: AgentRuntime | undefined;

  private readonly options: WorkspaceOptions;
  /** Pending repository re-scan, if a debounce window is open. */
  private repoRescan: NodeJS.Timeout | undefined;
  private stopped = false;
  /** Retired: session and watcher released, project still open. Cleared on rebuild. */
  retired = false;

  private constructor(
    root: string,
    runtime: AgentRuntime | undefined,
    resources: WorkspaceResources,
    options: WorkspaceOptions,
    sideIndex?: number,
  ) {
    this.root = root;
    this.sideIndex = sideIndex;
    this.id = sideIndex === undefined ? root : sideSessionId(root, sideIndex);
    this._runtime = runtime;
    this.settings = options.settings;
    this.browserRoot = resources.browserRoot;
    this.writableRoot = resources.writableRoot;
    this.repos = resources.repos;
    this.gitUnavailable = resources.gitUnavailable;
    this.fileWatcher = resources.fileWatcher;
    this.sandboxedTools = resources.sandboxedTools;
    this.options = options;
    this.watchGit();
  }

  /**
   * Build every resource, then the runtime on top of them — the toolset has to
   * exist before the session that is given it.
   */
  static async create(options: WorkspaceOptions, sideIndex?: number): Promise<Workspace> {
    // Identity is the PROJECT directory, never the browser root: a sandbox may be
    // rooted somewhere else entirely, and keying on that would make a workspace
    // answer to a path its sessions are not stored under — SessionManager is keyed
    // by cwd — and let two different projects collide on one sandbox subtree.
    const root = await realRoot(options.settings.cwd);
    // Built before the toolset that asks it, and bound to the workspace once there is one.
    let self: Workspace | undefined;
    // The project's rules live beside its sessions, under the agent directory.
    const agentDir = options.limits.neverReadable?.agentDir;
    const rulesStore = options.rulesStore ?? (agentDir ? rulesStoreFor(agentDir, root) : undefined);
    const grants =
      options.grants ??
      new SandboxGrantBroker({
        announce: (message) => self && options.grantEvents?.announce(self, message),
        hasClients: () => (self ? (options.grantEvents?.hasClients(self) ?? false) : false),
        onPendingChanged: () => self && options.grantEvents?.onPendingChanged?.(self),
        ...(rulesStore
          ? {
              makeRule: (grant: Grant, decision: "allow" | "refuse") => makeRulesFromGrant(rulesStore, grant, decision),
              makeCommandRule: async (prefix: string, decision: "allow" | "refuse") => void (await rulesStore.setRule({ kind: "command", target: prefix, decision })),
            }
          : {}),
      });
    const browser = new AgentBrowser({
      // Read when a page is opened: a sandbox change moves it.
      root: () => self!.browserRoot,
      ...(options.agentBrowser?.executable ? { executable: options.agentBrowser.executable } : {}),
      show: (view) => self && options.grantEvents?.announce(self, { type: "browser_view", view }),
      frame: (data) => self && options.agentBrowser?.frame(self, data),
      ask: (address, reason, signal, answeredFrom) =>
        grants.ask({ kind: "browser", command: address, grant: EMPTY_GRANT, reason, overridesReadOnly: false, answeredFrom, ...(signal ? { signal } : {}) }),
    });
    const withSkillRoots = { ...options, browser, skillReadRoots: options.skillReadRoots ?? { dirs: [] }, grants, ...(rulesStore ? { rulesStore } : {}) };
    const resources = await buildResources(withSkillRoots);
    self = new Workspace(root, undefined, resources, withSkillRoots, sideIndex);
    if (rulesStore && options.grantEvents) self.watchRules(rulesStore, options.grantEvents);
    return self;
  }

  /** Whether this is a side session rather than a project's main session. */
  get isSide(): boolean {
    return this.sideIndex !== undefined;
  }

  /** Resources first, then the session built on top of them. */
  static async open(options: WorkspaceOptions): Promise<Workspace> {
    const workspace = await Workspace.create(options);
    workspace.attachRuntime(await options.createRuntime(options.settings, workspace.sandboxedTools));
    return workspace;
  }

  attachRuntime(runtime: AgentRuntime): void {
    this._runtime = runtime;
  }

  /** Whether the session has been built yet — the `starting` state, seen from here. */
  get started(): boolean {
    return this._runtime !== undefined;
  }

  /**
   * The agent, for the handlers that exist to drive it.
   *
   * Throws rather than returning undefined: reaching this before the runtime is
   * attached means a request was served by a handler that should still have been
   * stubbed out, which is a wiring bug and not a state to code around. Every caller
   * here runs behind the real /ws handler, which is only installed once the runtime
   * is ready.
   */
  get agent(): AgentRuntime {
    if (!this._runtime) throw new Error(`workspace ${this.root} has no runtime yet`);
    return this._runtime;
  }

  /**
   * Whether a turn is running. The one question that gates both retirement and
   * closing: a workspace nobody is watching is the normal state under multi-project,
   * so "unused" can never be allowed to mean "unwatched".
   */
  isBusy(): boolean {
    return this._runtime?.snapshot().isStreaming ?? false;
  }

  /**
   * Rebuild everything rooted at the sandbox root, after it moved. Every watched
   * path was relative to the root that just moved, so the watcher is replaced
   * rather than kept.
   *
   * The runtime is untouched here: rebuilding its toolset is a separate step the
   * caller owns, because it replaces the live session in front of the user.
   */
  /**
   * The skills the session loaded, by directory: a skill the agent is told about must be
   * one it can open. Bundled skills, those a package installed into the agent directory,
   * `~/.agents/skills` — all outside the project, and the sandbox refused every one.
   */
  setSkillReadRoots(dirs: readonly string[]): void {
    if (this.options.skillReadRoots) this.options.skillReadRoots.dirs = dirs;
  }

  async rebuildResources(settings: WorkspaceSettings): Promise<void> {
    // Build first, adopt second. A failure here — a configured root that no longer
    // exists, a toolset that cannot be constructed — must leave the workspace
    // exactly as it was, settings included: the same discipline handleUpdateConfig
    // already applies, so that nothing ever reports a boundary it did not apply.
    const resources = await buildResources({ ...this.options, settings });
    // A grant was the user's answer under the sandbox that just changed: none survives it.
    if (JSON.stringify(settings.sandbox) !== JSON.stringify(this.settings.sandbox)) {
      this.grants.endSession();
      void this.browser.endSession();
    }
    this.settings = settings;
    this.retired = false;
    this.fileWatcher?.close();
    this.browserRoot = resources.browserRoot;
    this.writableRoot = resources.writableRoot;
    this.repos = resources.repos;
    this.gitUnavailable = resources.gitUnavailable;
    this.fileWatcher = resources.fileWatcher;
    this.sandboxedTools = resources.sandboxedTools;
    this.gitWatcher?.close();
    this.gitWatcher = undefined;
    this.watchGit();
  }

  /** Watch the current repositories' git directories, opening the watcher if it is closed. */
  private watchGit(): void {
    if (this.stopped || this.options.onGitChanged === undefined) return;
    const onGitChanged = this.options.onGitChanged;
    this.gitWatcher ??= createGitMetadataWatcher({ onChange: (repoId) => onGitChanged(repoId) });
    void this.gitWatcher.watch(this.repos);
  }

  /**
   * A watched directory changed on disk.
   *
   * The repository set was discovered once, and a workspace whose whole purpose is
   * holding many projects meets `git clone` and `git init` daily - so a set that
   * only refreshes on restart is wrong within the hour. The watcher announces the
   * DIRECTORY that changed, never the file, so a new repository shows up as a
   * change to its parent: there is nothing finer to key on than "something moved",
   * and the answer is to look again.
   *
   * Debounced because a clone writes thousands of files, and the whole scan is
   * bounded and stops at every repository it finds - in the layout that motivates
   * this, a handful of directories.
   */
  noteDirectoryChange(): void {
    if (this.stopped || this.repoRescan !== undefined) return;
    this.repoRescan = setTimeout(() => {
      this.repoRescan = undefined;
      void this.rediscoverRepos();
    }, REPO_RESCAN_DEBOUNCE_MS);
    this.repoRescan.unref?.();
  }

  /**
   * Rebuild the repository set from disk. A failed scan leaves the old set in place.
   *
   * Announces a set that actually changed. Silence would strand a client that was
   * told at connect there was no repository here: it suppresses every git request
   * from then on, so the first repository cloned into an empty workspace would stay
   * invisible however many times the tree changed afterwards.
   */
  async rediscoverRepos(): Promise<void> {
    if (this.stopped) return;
    try {
      const repos = await discoverRepos(this.browserRoot);
      if (this.stopped) return;
      const before = this.repos.map((repo) => repo.toplevel).join("\n");
      this.repos = repos;
      // The reason describes the set it was asked about, so it is asked again whenever
      // that set moves — a stale one would explain a state that has passed
      this.gitUnavailable = await whyGitCannotServe(this.browserRoot, repos);
      if (!this.retired) this.watchGit();
      if (repos.map((repo) => repo.toplevel).join("\n") !== before) this.options.onRepositoriesChanged?.();
    } catch {
      // A scan that cannot read the tree is not a reason to forget the repositories
    }
  }

  /**
   * Release everything. Idempotent: retirement and an explicit close can race, and
   * closing a watcher twice is not worth a caller-side guard at every call site.
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.grants.endSession();
    const browserGone = this.browser.endSession();
    this.unwatchRules?.();
    if (this.rulesAnnounce !== undefined) clearTimeout(this.rulesAnnounce);
    if (this.repoRescan !== undefined) clearTimeout(this.repoRescan);
    this.repoRescan = undefined;
    this.fileWatcher?.close();
    this.fileWatcher = undefined;
    this.gitWatcher?.close();
    this.gitWatcher = undefined;
    this.renderer.configure(undefined);
    await Promise.allSettled([this._runtime?.dispose(), browserGone]);
    this._runtime = undefined;
  }

  /**
   * Release the session and the watcher, but stay open.
   *
   * The difference from `stop()` is what happens next: a retired workspace is
   * rebuilt on its next use, so this must leave it reusable — `stopped` is not set,
   * and the resources come back through the same path a restored project takes.
   */
  async retire(): Promise<void> {
    this.retired = true;
    // The session goes, and its grants with it: the one rebuilt on next use starts without any.
    this.grants.endSession();
    void this.browser.endSession();
    this.extensionDisplay.clear();
    this.fileWatcher?.close();
    this.fileWatcher = undefined;
    this.gitWatcher?.close();
    this.gitWatcher = undefined;
    // The renderers close over the session being disposed here, so a retired
    // workspace that kept them would hold its whole runtime alive for nothing.
    // `ensureStarted` reconfigures them when the project is next used.
    this.renderer.configure(undefined);
    // Detach BEFORE awaiting disposal. Awaiting first leaves `started` true for the
    // length of the dispose, and a client opening the project in that window would
    // be handed a snapshot of a runtime about to be thrown away — then every later
    // message would fail, with nothing left to start it again.
    const runtime = this._runtime;
    this._runtime = undefined;
    await runtime?.dispose();
  }
}

interface WorkspaceResources {
  browserRoot: string;
  writableRoot: string | null | undefined;
  /**
   * Every repository serving this workspace, deepest-first. A set rather than one:
   * a project directory may be inside a repository, hold several underneath it, or
   * both, and a path is answered by whichever owns it.
   */
  repos: GitRepo[];
  /** Set only when `repos` is empty: why it is. */
  gitUnavailable: GitUnavailable | undefined;
  fileWatcher: DirectoryWatcher | undefined;
  sandboxedTools: ToolDefinition[] | undefined;
}

/**
 * The document extractors, last, whatever order they were built in.
 *
 * They are the tools published mid-session, when a document enters the conversation. A
 * caching provider re-reads its prompt prefix from the position of whatever changed, so
 * a tool that arrives late belongs late in the list: registered fifth of fourteen,
 * `pdf_extract` kept 9.2% of the prefix; last, everything ahead of it survives.
 *
 * A stable partition rather than a sort — the order of everything else is someone's
 * decision and this is not the place to overturn it.
 */
function documentToolsLast(tools: ToolDefinition[]): ToolDefinition[] {
  // Every tool published mid-session, not only the extractors: each one's arrival
  // invalidates a caching provider's prefix from its own position onward.
  const documents = new Set<string>([...DOCUMENT_TOOLS, PROJECT_MODEL_TOOL]);
  return [...tools.filter((tool) => !documents.has(tool.name)), ...tools.filter((tool) => documents.has(tool.name))];
}

async function buildResources(options: WorkspaceOptions): Promise<WorkspaceResources> {
  const { settings, limits } = options;
  const browserRoot = await resolveBrowserRoot(settings);
  const writableRoot = await resolveWritableRoot(settings, browserRoot);
  const repos = await discoverRepos(browserRoot);
  // One probe, always: it separates "no repository here" from "git could not be run at
  // all", and it is the only thing that notices a repository git will refuse to read
  const gitUnavailable = await whyGitCannotServe(browserRoot, repos);
  const sandboxedTools = settings.sandbox
    ? documentToolsLast([
        ...(await createSandboxedTools(
          settings.sandbox,
          limits.pdfMaxBytes,
          limits.docxMaxBytes,
          limits.xlsxMaxBytes,
          limits.pptxMaxBytes,
          limits.structuredExchangeMaxBytes,
          // The project, not the sandbox root: the profile registry is the project's.
          settings.cwd,
          limits.officeRender,
          limits.mailMaxBytes,
          options.onDocumentsWritten,
          options.skillReadRoots ? () => options.skillReadRoots!.dirs : undefined,
          limits.neverReadable,
          options.grants,
          // The project's rules, kept beside its sessions under the agent directory.
          options.rulesStore,
          limits.pdfOcr,
          limits.officeTemplates,
        )),
        ...options.unconfinedTools,
      ])
    : undefined;
  const fileWatcher = options.watchFiles
    ? createDirectoryWatcher({ root: browserRoot, onChange: options.onDirectoryChanged })
    : undefined;
  return { browserRoot, writableRoot, repos, gitUnavailable, fileWatcher, sandboxedTools };
}
