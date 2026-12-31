/**
 * Wire protocol between server and web UI — single source of truth.
 * Lean events: SDK events are transformed server-side to keep frames small
 * (raw message_update events carry the full partial message on every delta).
 */

/** Image attachment on the wire (raw base64, no data: prefix). */
export type {
  OutcomeAvailability,
  OutcomeEntry,
  OutcomeSection,
  OutcomeStatus,
  OutcomeTarget,
  OutcomeVerification,
  WorkspaceOutcome,
  WorkPlanProgress,
} from "./outcome.ts";
export { outcomeVerification, workPlanProgress } from "./outcome.ts";
import type { WorkspaceOutcome } from "./outcome.ts";
import type { ProjectAppearance, StructuredConformance } from "./structuredExchangeProfile.ts";
export type { ProjectAppearance, StructuredConformance } from "./structuredExchangeProfile.ts";

export interface WireImage {
  data: string;
  mimeType: string;
}

/**
 * What is true of an item whatever its kind.
 *
 * Intersected rather than repeated on each variant: the flag is about where the
 * item came from, not about what it contains, and narrowing on `kind` works
 * through the intersection exactly as it does on the bare union.
 */
export interface ChatItemProvenance {
  /**
   * The item was recovered from before the model's context window — compaction
   * summarized the turn it belongs to, so its session entry is no longer in the
   * context the agent would branch from.
   *
   * The operations that rewrite the conversation from a message (editing a prompt,
   * forking) cannot be honoured on it and must not be offered. Everything that
   * only reads it is unaffected.
   */
  readOnly?: boolean;
}

/** A sub-agent of the conversation: a session an extension started in the server. */
export interface SubAgentInfo {
  id: string;
  /** What the extension calls it ("Explore"); empty when it gave no name. */
  name: string;
  /** The first line of what it was asked. */
  task: string;
  status: "running" | "done" | "failed" | "stopped";
  /** Epoch milliseconds, the server's clock. */
  startedAt: number;
  endedAt?: number;
  toolCalls: number;
  /** The tool it is running or ran last, and on what. */
  lastCall?: { tool: string; detail?: string };
  /** The size of its context at its last reply, in tokens. */
  contextTokens?: number;
  /** `provider/id`. */
  model?: string;
}

/** Chat item as displayed by the UI (also used to serialize history). */
export type ChatItem = ChatItemProvenance &
  ({
      kind: "user";
      text: string;
      images?: WireImage[];
      /** Session entry id — lets the UI re-send an edited version as a new branch. */
      entryId?: string;
    }
  | {
      kind: "assistant";
      blocks: AssistantBlock[];
      errorMessage?: string;
      /** True for the in-flight message included in `hello` during streaming. */
      streaming?: boolean;
      /**
       * What this turn cost. Absent while streaming — the provider reports it with
       * the finished message — and absent on replayed history the provider never
       * priced.
       */
      usage?: TurnUsage;
    }
  | {
      kind: "tool";
      toolCallId: string;
      toolName: string;
      args: unknown;
      output: string;
      isError?: boolean;
      running?: boolean;
      /**
       * Completion fraction in `0..1` the running tool last reported, or absent
       * when it reported none. Shown as a determinate bar only while `running`;
       * never rebuilt from history, so a replayed tool call has none.
       */
      progress?: number;
      /** When the request that made the call started, by the host's clock (ms). Absent until the call ends. */
      startedAt?: number;
      /** When the call ended, by the same clock. */
      endedAt?: number;
      /** HTML from pi's renderResult (re-invoked server-side). */
      outputHtml?: string;
      /** Collapsed preview when it differs from outputHtml. */
      outputHtmlCollapsed?: string;
      /** HTML from pi's renderCall (re-invoked server-side). */
      callHtml?: string;
      /** Pictures the result holds — an MCP tool's image, a rendered page — within `toolResultImages`' bounds. */
      images?: WireImage[];
      /** Pictures of the result left out by those bounds, so the card can say so. */
      imagesOmitted?: number;
      /**
       * A structured-exchange document the tool declared for itself, exactly as it
       * arrived. Carried separately from `output` because it is not display text
       * and never reaches the model — the SDK's own `details` channel is defined
       * as metadata the LLM does not see.
       *
       * Kept as the raw serialized form rather than a parsed object: an approved
       * proposal has to be handed on exactly as validated, and a value that has been
       * through a parse and a re-serialise is no longer the document that was
       * validated and shown.
       */
      structured?: string;
      /**
       * Whether `structured` conforms to its project's profile, established against the
       * registry as it is when shown. Beside the document, never in it; absent when the
       * document is held to no profile. Arrives after the item, in its own message.
       */
      structuredConformance?: StructuredConformance;
      /** The interactive page this result is drawn in, and its data (`extensionApps.ts` on the server). */
      app?: ExtensionAppView;
    }
  | {
      /** Extension-defined message (pi.sendMessage() with a customType) — see extensions.md#message-and-entry-rendering. */
      kind: "custom";
      customType: string;
      text: string;
      /** Extension-specific structured data, shown only when expanded (avoid a wall of JSON by default). */
      details?: unknown;
      /** HTML from pi's MessageRenderer (re-invoked server-side). */
      contentHtml?: string;
      /** Collapsed preview when it differs from contentHtml. */
      contentHtmlCollapsed?: string;
      /** The sub-agent it is about, by `SubAgentInfo.id`: its `details` name that one's transcript, left out of the HTML. */
      subAgentId?: string;
    }
  | {
      /**
       * A shell command the user typed with `!` (or `!!`) in the composer, as pi's terminal runs
       * them: recorded in the session as a `bashExecution` message, not a turn of the agent.
       */
      kind: "bash";
      /** The command's id while a page follows it live (`user_bash_*`); absent from history. */
      id?: string;
      /** The command, without its `!` or `!!`. */
      command: string;
      /** What it wrote, standard output and error together; the tail when it was long. */
      output: string;
      /** Absent while it runs, or when it ended without one (stopped, failed to start). */
      exitCode?: number;
      /** The user stopped it. */
      cancelled?: boolean;
      /** `output` is the tail of a longer output; `fullOutputPath` holds the whole when pi kept it. */
      truncated?: boolean;
      fullOutputPath?: string;
      /** Typed with `!!`: shown here, never sent to the model. */
      excludeFromContext?: boolean;
      /** Still running: `output` grows until the command ends. */
      running?: boolean;
      /** It could not be run (no shell, a refusal): why. Such a command is not recorded in the session. */
      error?: string;
    }
  | {
      /**
       * Where compaction cut the conversation.
       *
       * The summary is what the model was left with in place of everything before
       * this point — so the boundary is not a decoration around missing content, it
       * *is* the content the agent now has for that stretch. Positioned by the same
       * conversion as every other item, which is what makes it land where the
       * compaction happened rather than where a client stopped loading.
       */
      kind: "compaction";
      summary: string;
      /** Size of the context that was compacted away, when the runtime reported it. */
      tokensBefore?: number;
    });

export interface AssistantBlock {
  type: "text" | "thinking";
  text: string;
  /** Index of this block in the SDK message content array (delta routing key). */
  contentIndex?: number;
  /**
   * When the page received the block's first and latest pieces, by its own clock. Set by the page
   * that saw it stream and never sent: a session file does not say how long a model thought.
   */
  receivedFrom?: number;
  receivedTo?: number;
}

export interface ModelChoice {
  provider: string;
  id: string;
  name: string;
  reasoning: boolean;
}

export interface SessionSummary {
  path: string;
  id: string;
  name?: string;
  firstMessage: string;
  modified: string;
  messageCount: number;
  /** Excerpt of the transcript around the match — search results only. */
  snippet?: string;
  /**
   * The label of another session of the same project in which this conversation is
   * live. Such a conversation cannot be opened, renamed or deleted from here.
   */
  liveIn?: string;
}

/**
 * Shortest session-search query worth sending: matching scans every saved
 * transcript server-side, and one letter matches everything anyway. The server
 * enforces it too — this is here so the client doesn't bother asking.
 */
export const MIN_SESSION_QUERY_LENGTH = 2;

/**
 * Most items one `history_before` request may fetch.
 *
 * Read back in chunks rather than all at once: the conversation is not
 * virtualised, so a reader who asks for the beginning of a thousand-turn session
 * would otherwise be handed a thousand turns to lay out at once. The server
 * clamps to this — a request for more is answered with this many, not refused —
 * and the client asks for `HISTORY_CHUNK` at a time.
 */
export const MAX_HISTORY_CHUNK = 200;

/** What one activation of "older messages" fetches. */
export const HISTORY_CHUNK = 50;

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

/**
 * The thinking levels a model accepts, as a runtime reports them, sanitised for
 * the wire: only names this build knows, in the canonical `THINKING_LEVELS`
 * order, without adding levels the model did not report: some models require
 * reasoning and cannot use `off`. An input that names nothing recognisable (an empty
 * list, or a runtime that could not answer) yields `undefined`, which a client
 * reads as "offer the full set".
 */
export function normalizeThinkingLevels(levels: unknown): ThinkingLevel[] | undefined {
  if (!Array.isArray(levels)) return undefined;
  const known = new Set(
    levels.filter((l): l is ThinkingLevel => typeof l === "string" && (THINKING_LEVELS as readonly string[]).includes(l)),
  );
  if (known.size === 0) return undefined;
  return THINKING_LEVELS.filter((l) => known.has(l));
}

/**
 * The level to keep when a model does not accept the current one — after a model
 * change, where the level the session carries may not be on the new model's scale.
 *
 * It steps *down* in effort first: a session on `high` moving to a model that tops
 * out at `low` should think as hard as that model can, and a silent step up would
 * bill the user for effort nobody asked for. Only when nothing below is on offer
 * does it step up to that model's lowest accepted level.
 */
export function clampThinkingLevel(level: ThinkingLevel, levels: readonly ThinkingLevel[]): ThinkingLevel {
  if (levels.includes(level)) return level;
  const index = THINKING_LEVELS.indexOf(level);
  for (let i = index - 1; i >= 0; i--) {
    if (levels.includes(THINKING_LEVELS[i])) return THINKING_LEVELS[i];
  }
  for (let i = index + 1; i < THINKING_LEVELS.length; i++) {
    if (levels.includes(THINKING_LEVELS[i])) return THINKING_LEVELS[i];
  }
  return levels[0] ?? "off";
}

/** Slash command available in the composer (extension command, prompt template or skill). */
export interface CommandInfo {
  /** Invocation name without the leading slash (e.g. "commit", "skill:review"). */
  name: string;
  description?: string;
  argumentHint?: string;
  source: "extension" | "prompt" | "skill";
  /** An extension command that completes its arguments: the composer may ask for them. */
  completesArguments?: true;
}

/** One completion of a command's arguments, as the command returned it. `value` replaces the arguments. */
export interface ExtensionAppView {
  /** The app an extension registered; its page is asked for with `extension_app_open`. */
  id: string;
  data: Record<string, unknown>;
}

export interface ArgumentCompletion {
  value: string;
  label: string;
  description?: string;
}

/** A loadable agent resource managed by the resource repository surface. */
export type AgentResourceKind = "skill" | "extension";
export type AgentResourceOrigin = "runtime" | "configured" | "user" | "built-in";

export interface AgentResourceInfo {
  /** Stable for the same kind and canonical source path (or runtime name). */
  id: string;
  kind: AgentResourceKind;
  name: string;
  origin: AgentResourceOrigin;
  /** Canonical server-side path, absent when the runtime cannot report one. */
  path?: string;
  /** Why this entry cannot be attributed to a repository. */
  unavailableReason?: string;
  /** User-managed root that can be removed from Settings, when applicable. */
  userRoot?: string;
}

export type AgentResourceRepositoryStatus =
  | "unchecked"
  | "checking"
  | "current"
  | "updateable"
  | "dirty"
  | "detached"
  | "ahead"
  | "diverged"
  | "no-upstream"
  | "locked"
  | "busy"
  | "unavailable"
  | "failed";

/**
 * A git operation that failed because the host wants credentials (git-host-credentials).
 * `host` is the host key for HTTPS (`https://git.example.com:8447`) — what a credential is
 * stored under — and the bare host for SSH, whose keys pi-outpost does not manage.
 */
export interface GitAuthFailure {
  scheme: "https" | "ssh";
  host: string;
}

/** A Git host with a stored credential, as a client may see it: never the secret. */
export interface GitHostEntry {
  host: string;
  username: string;
}

interface AgentResourceRepositoryAssessmentBase {
  repositoryId: string;
  reason?: string;
  /** On a failed refresh: the host refused for want of credentials. */
  auth?: GitAuthFailure;
  branch?: string;
  upstream?: string;
  localRevision?: string;
  upstreamRevision?: string;
  /** Present only when the observed revisions are eligible for an update. */
  token?: string;
  /** True when the superproject declares submodules, which the updater leaves untouched. */
  hasSubmodules?: boolean;
  checkedAt?: string;
}

export type AgentResourceRepositoryAssessment = AgentResourceRepositoryAssessmentBase &
  (
    | { status: "unchecked" | "checking" }
    | {
        status: "updateable";
        branch: string;
        upstream: string;
        localRevision: string;
        upstreamRevision: string;
        token: string;
      }
    | { status: "current"; branch: string; upstream: string; localRevision: string; upstreamRevision: string }
    | { status: Exclude<AgentResourceRepositoryStatus, "unchecked" | "checking" | "updateable" | "current">; reason: string }
  );

/**
 * A collection skill as the user sees it: off, or on — and when on, whether the
 * session actually loaded it, and why not when it did not.
 */
export type AgentCollectionSkillState = "off" | "on-loaded" | "on-not-loaded" | "on-missing";

export interface AgentCollectionSkill extends AgentSkillCatalogueEntry {
  state: AgentCollectionSkillState;
  reason?: string;
}

export interface AgentResourceCollection {
  skills: AgentCollectionSkill[];
  /** Folder groups in display order; `label` is the repository name for the root group. */
  groups: Array<{ path: string; label: string }>;
  bound?: AgentSkillCatalogueBound;
}

/** Whether Remove repository is offered, and what it would do to the files. */
export interface AgentResourceRemoval {
  allowed: boolean;
  /** True only for a clone pi-outpost manages; otherwise the files are kept. */
  deletesFiles: boolean;
  path: string;
  reason?: string;
}

export interface AgentResourceRepository {
  /** Opaque server-issued identity. Clients never send a filesystem path to update. */
  id: string;
  name: string;
  path: string;
  resourceIds: string[];
  containsExtensions: boolean;
  assessment: AgentResourceRepositoryAssessment;
  /** Present for a repository enrolled as a skill collection. */
  collection?: AgentResourceCollection;
  removal?: AgentResourceRemoval;
}

export interface AgentResourceInventory {
  resources: AgentResourceInfo[];
  repositories: AgentResourceRepository[];
  /** Whether the active runtime can provide a complete inventory for each kind. */
  capabilities: { skills: "available" | "unavailable"; extensions: "available" | "unavailable" };
}

/** One skill found in a repository's own folder tree, whether or not it is loaded. */
export interface AgentSkillCatalogueEntry {
  /** POSIX path of the skill directory, relative to the repository root. */
  relativePath: string;
  /** The frontmatter name the runtime will use, or the directory name. */
  name: string;
  description?: string;
  /** POSIX path of the folder holding the skill directory; "" for the repository root. */
  group: string;
}

/** A catalogue walk stopped at one of its bounds, so the list is not the whole repository. */
export interface AgentSkillCatalogueBound {
  kind: "depth" | "count";
  limit: number;
}

export interface AgentResourceRepositoryPreview {
  token: string;
  repositoryPath: string;
  repositoryName: string;
  headRevision: string;
  repositoryUrl?: string;
  /**
   * "collection": a repository enrolled from now on — its skills are listed one by
   * one in `skills`, all off, and `roots` holds only extension roots.
   * "roots": a worktree already registered through skill roots, which keeps
   * loading everything under the roots it selects.
   */
  mode: "collection" | "roots";
  roots: Array<{ kind: AgentResourceKind; path: string; name: string; locked?: boolean }>;
  skills: AgentSkillCatalogueEntry[];
  bound?: AgentSkillCatalogueBound;
}

/**
 * What removing a repository did. "removed": unregistered and its clone deleted.
 * "removed-files-kept": unregistered, files left in place (not pi-outpost's, or
 * still in use) — `reason` says which. "removed-delete-failed": unregistered, but
 * the deletion stopped part-way; files remain at `path`.
 */
export interface AgentResourceRemovalResult {
  status: "removed" | "removed-files-kept" | "removed-delete-failed";
  path: string;
  reason?: string;
}

export interface AgentResourceReloadResult {
  workspaceRoot: string;
  /**
   * `restart-required`: the session was rebuilt — skills are the new ones — but the
   * repository's extension code already ran in this server, and a running server cannot
   * load an extension's new code. It takes effect when pi-outpost restarts.
   */
  status: "reloaded" | "restart-required" | "not-started" | "failed";
  message?: string;
}

export type AgentResourceUpdateResult =
  | {
      status: "updated";
      repositoryId: string;
      beforeRevision: string;
      afterRevision: string;
      submodulesUpdated: false;
      reloads: AgentResourceReloadResult[];
    }
  | {
      status: "updated-reload-failed";
      repositoryId: string;
      beforeRevision: string;
      afterRevision: string;
      submodulesUpdated: false;
      reloads: AgentResourceReloadResult[];
    }
  | { status: "refused"; repositoryId?: string; reason: string; assessment?: AgentResourceRepositoryAssessment };

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

/** Branding applied by the web UI (from the server's standalone config). */
export interface Branding {
  title?: string;
  welcome?: string;
  accentColor?: string;
  /** Theme applied when the client has no stored preference. Default: "system". */
  defaultTheme?: Theme;
  /** Whether the UI shows a theme toggle button. Default: true. */
  allowThemeToggle?: boolean;
}

/**
 * What one assistant turn consumed and cost, as the provider billed it.
 *
 * Distinct from ContextUsage below, which is a *level* — how full the window is
 * right now. This is a *flow*: what this turn added. Both are needed, and only
 * this one accumulates into a session total.
 *
 * Cost is the provider's own figure in USD, not a local estimate. It is absent
 * when the provider does not report one, which is why every consumer has to
 * treat an unpriced turn as unknown rather than as zero.
 */
/**
 * Model usage the conversation's messages do not carry, recorded in the session by an extension
 * (`pi.appendUsage()`): a /btw side question's, for one. `kind` names its source.
 */
/** What an extension dialog waits for, when the extension says (`blockedKind`): pi's program status kinds. */
export type DialogKind = "permission" | "question" | "auth";

export interface RecordedUsage {
  kind: string;
  usage: TurnUsage;
}

export interface TurnUsage {
  /** Fresh input tokens — a cache miss, the expensive kind. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Subset of `output`, when the provider breaks reasoning out. */
  reasoning?: number;
  totalTokens: number;
  /** USD, provider-reported. Absent when the provider prices nothing. */
  cost?: number;
}

/** Context window usage, for the compaction button. */
export interface ContextUsage {
  /** Estimated context tokens, or null if unknown (e.g. right after compaction). */
  tokens: number | null;
  contextWindow: number;
  /** Usage as a percentage of the context window, or null if tokens is unknown. */
  percent: number | null;
  /**
   * False when compacting now would be refused because there is nothing older than what pi always
   * keeps. Absent when the runtime cannot tell: the control then stays available.
   */
  compactable?: boolean;
}

export type {
  WorkPlan,
  WorkPlanEvidence,
  WorkPlanEvidenceResult,
  WorkPlanResource,
  WorkPlanStatus,
  WorkPlanTask,
} from "./workPlan.ts";
import type { WorkPlan } from "./workPlan.ts";

/**
 * Extension "Custom UI" bridge (see pi's extensions.md#custom-ui). Mirrors the
 * shape of pi's own RPC-mode protocol (`RpcExtensionUIRequest`/Response) so the
 * server can reuse the same request/response semantics over the WebSocket.
 */
export type ExtensionUIRequest =
  | { type: "extension_ui_request"; id: string; method: "select"; title: string; options: string[]; timeout?: number; blockedKind?: DialogKind }
  | { type: "extension_ui_request"; id: string; method: "confirm"; title: string; message: string; timeout?: number; blockedKind?: DialogKind }
  | { type: "extension_ui_request"; id: string; method: "input"; title: string; placeholder?: string; timeout?: number; blockedKind?: DialogKind }
  | { type: "extension_ui_request"; id: string; method: "editor"; title: string; prefill?: string }
  | { type: "extension_ui_request"; id: string; method: "notify"; message: string; notifyType?: "info" | "warning" | "error" }
  | { type: "extension_ui_request"; id: string; method: "setStatus"; statusKey: string; statusText?: string }
  | {
      type: "extension_ui_request";
      id: string;
      method: "setWidget";
      widgetKey: string;
      widgetLines?: string[];
      widgetPlacement?: "aboveEditor" | "belowEditor";
    }
  | { type: "extension_ui_request"; id: string; method: "setTitle"; title: string }
  | { type: "extension_ui_request"; id: string; method: "set_editor_text"; text: string };

/** Client's answer to a dialog-style ExtensionUIRequest (select/confirm/input/editor). */
export type ExtensionUIResponse =
  | { type: "extension_ui_response"; id: string; value: string }
  | { type: "extension_ui_response"; id: string; confirmed: boolean }
  | { type: "extension_ui_response"; id: string; cancelled: true };

/** One entry in a directory listing for the file-browser sidebar. */
export interface DirEntry {
  name: string;
  type: "file" | "directory" | "symlink-file" | "symlink-directory" | "other";
}

/**
 * One directory on the server host, for the settings path picker. Carries its
 * absolute path as well as its name: the picker selects a server-side path, and
 * rebuilding one by joining names client-side would guess at the separator.
 */
export interface ServerDirEntry {
  name: string;
  path: string;
}

/** Failure kinds of file-browser operations; carried on file_browser_error. */
export type FileBrowserErrorReason =
  | "outside-root"
  | "not-found"
  | "too-large"
  | "binary"
  | "denied"
  | "conflict"
  | "launcher-failed"
  /**
   * The bytes are not the ones an artifact link bound its approval to. Its own
   * reason because it is neither a missing file nor a corrupt one: most often the
   * path is mutable and its content moved on, which is the case a digest exists to
   * catch.
   */
  | "digest-mismatch"
  /** The request itself is malformed — a name that is a path, an undecodable body. */
  | "invalid";

/** Mutating/opening operation acknowledged by file_operation_result. */
/** An earlier content of a file, kept before a change replaced it. */
export interface FileVersion {
  id: string;
  /** When it was kept, in milliseconds. */
  keptAt: number;
  size: number;
  /** What changed the file next: a tool of the agent, a command it ran, the user's save, a restore, or something outside pi-outpost. */
  cause: "agent" | "command" | "user" | "restore" | "other";
  /** The agent's tool, for the first two. */
  tool?: string;
  /** Why only its existence is known: the content was over `versions.maxFileBytes`. */
  missing?: "too-large";
}

export type FileOperation = "open_native" | "reveal_native" | "rename_file" | "delete_file" | "move_file" | "copy_file" | "restore_deleted";

/**
 * Why git is unavailable, when it is.
 *
 * Three states, because they call for three different things from the reader: a
 * directory that holds no repository is ordinary and needs nothing, while an
 * executable that cannot be run and a repository git refuses are both setup faults
 * somebody can fix. `message` carries git's own words where there are any — "detected
 * dubious ownership in repository at …" names the directory AND the remedy, and
 * paraphrasing it would lose both.
 */
export type GitUnavailable =
  | { reason: "no-executable"; message: string }
  | { reason: "no-repository" }
  | { reason: "refused"; message: string };

/** Working-tree state of one file, scoped to the browser root. */
export type GitFileState = "modified" | "added" | "deleted" | "untracked" | "conflicted";

export interface GitFileStatus {
  /** Path relative to the browser root (posix separators). */
  path: string;
  status: GitFileState;
  /**
   * Present on a directory reported as one entry because it holds more untracked
   * files than the server lists one by one: it holds at least this many.
   */
  atLeast?: number;
}

/**
 * Branch state of one repository serving the workspace.
 *
 * A workspace holds a set of repositories - a directory of independently
 * versioned projects has one per child - so there is no single branch to report.
 * The client attributes a file to a repository by longest matching `repo`, the
 * same rule the server resolves with.
 */
export interface GitRepoStatus {
  /** Path from the browser root to the repository (posix); "" for the root itself or an ancestor. */
  repo: string;
  /**
   * Path from the repository's toplevel down to the browser root (posix), present only for a
   * repository that is an ancestor of the root. Git names files from its toplevel wherever it
   * runs, so this is what turns a path read in git's own output into one the workspace opens.
   */
  rootPrefix?: string;
  branch: string;
  ahead: number;
  behind: number;
}

export interface GitLogEntry {
  sha: string;
  author: string;
  /** ISO 8601 author date. */
  date: string;
  subject: string;
}

/**
 * One commit of a repository's log, with what its metro map needs: the history of
 * HEAD and of every local branch, not only the branch checked out.
 */
export interface GitCommitLogEntry extends GitLogEntry {
  /**
   * Parent commit ids, pruned to the commits present in the same response. A parent
   * cut off by the limit, or hidden because it changed nothing under the browser
   * root, is dropped rather than pointed at a commit the client cannot draw.
   */
  parents: string[];
  /** Local branches whose tip is this commit (`refs/heads/` stripped). */
  refs: string[];
  /** Tags on this commit (`refs/tags/` stripped), annotated or not. */
  tags: string[];
  /** The newest listed commit reachable from HEAD: where the checked-out line starts. */
  head: boolean;
}

/** One commit touching a single file, with what the graph needs to draw it. */
export interface GitFileLogEntry extends GitLogEntry {
  /**
   * Parent commit ids, pruned to the commits present in the same response — git
   * hides commits that did not touch the file, so raw parents would point at
   * commits the client cannot draw.
   */
  parents: string[];
  /** The file's path (relative to the browser root) at this commit; differs across a rename. */
  path: string;
  added: number;
  deleted: number;
}

/** The working tree, as a revision the user can pick alongside any commit. */
export const WORKTREE_REVISION = "worktree";

/**
 * One side of a two-point file diff: a commit id (or the working-tree marker) plus
 * the path the file had there, so a diff across a rename compares the right blobs.
 */
export interface GitRevision {
  /** A commit id matching /^[0-9a-f]{7,40}$/i, or exactly WORKTREE_REVISION. */
  rev: string;
  /** Path relative to the browser root (posix separators). */
  path: string;
}

/** One match from a recursive file-name search (composer's `@` mention autocomplete). */
export interface FileSearchEntry {
  /** Path relative to the browser root (posix separators). */
  path: string;
  type: DirEntry["type"];
}

/**
 * One match from a search of file contents (Files → Search in files): a line of a text
 * file, or a page of a PDF's text layer. `excerpt` is the surrounding text, cut short.
 */
export type ContentSearchHit =
  | {
      /** Path relative to the browser root (posix separators). */
      path: string;
      kind: "line";
      /** 1-based. */
      line: number;
      /** 0-based offset of the first match within the line. */
      column: number;
      excerpt: string;
    }
  | { path: string; kind: "pdf-page"; /** 1-based. */ page: number; excerpt: string };

/**
 * One node of the conversation tree (fork/branch navigation). Only user
 * messages are nodes — assistant/tool entries are collapsed into their
 * preceding user turn — so the tree reads as "the points you can return to".
 */
export interface TreeNode {
  /** Session entry id (navigation/fork target): navigating here rewinds to *before* this message. */
  entryId: string;
  /**
   * Last entry of this turn's reply (the state right *after* the exchange).
   * Navigating here restores the full transcript, reply included. Absent when
   * the turn has no reply yet, or when the reply forks ambiguously.
   */
  tipId?: string;
  /** First line of the user message (truncated server-side). */
  text: string;
  /** True when this node is an ancestor of (or is) the current leaf. */
  onPath: boolean;
  /** Branch summary label, when the SDK generated one for an abandoned branch. */
  label?: string;
  children: TreeNode[];
}

/**
 * What a project is doing, for the selector to show without subscribing to it.
 *
 * Deliberately six named states rather than a pair of booleans: "stopped" and
 * "idle" differ in whether a session exists, "working" and "waiting" differ in
 * whether anyone must act, and a client that had to infer those from flags would
 * have to encode the same rules the server already applies.
 */
export type WorkspaceActivity =
  /** Open, but its session has been released after inactivity. Rebuilt on next open. */
  | "stopped"
  /** Session, sandbox and tools are being built. */
  | "starting"
  /** Ready, nothing running. */
  | "idle"
  /** A turn is in flight — including while nobody is looking at it. */
  | "working"
  /** A turn is blocked on a question only the user can answer. */
  | "waiting"
  /** Inactive, with an authoritative Work Plan whose completed result awaits review. */
  | "ready-for-review";

/**
 * One open project, as the selector sees it. Carries no conversation: a client
 * hears about every project's activity, and about only its own project's content.
 */
export interface WorkspaceInfo {
  /** Resolved project directory. For a side session, the directory of its project. */
  root: string;
  /**
   * The workspace's identity: `root` for a project's main session, a distinct id for
   * a side session. Absent from a server that predates side sessions, where `root`
   * is the identity.
   */
  id?: string;
  /** For a side session, the root of the project it runs on. */
  sideOf?: string;
  /** For a side session, its label: the conversation's name once it has one. */
  label?: string;
  /** Directory basename, for the selector's row. The path disambiguates two alike. */
  name: string;
  activity: WorkspaceActivity;
  /** Whether this workspace needs user attention, either to answer or to review. */
  needsAttention?: boolean;
}

/**
 * Which workspace affordances a mounted widget presents.
 *
 * `settings`: one project, its sandbox root editable through Settings alone.
 * `root`: a compact chooser in the header that moves that one workspace's
 * sandbox root. `projects`: the open/switch/close controls.
 */
export type EmbedWorkspaceControls = "settings" | "root" | "projects";

/**
 * A pi package the agent loads from npm, and what is known about a newer version.
 * `check` is absent until the first look; a failed one says why and is never
 * "current".
 */
export interface PiPackageInfo {
  /** As configured, e.g. `npm:openlore`. */
  source: string;
  name: string;
  /** The agent directory's settings (`user`) or the project's (`project`). */
  scope: "user" | "project";
  /** Absent when configured but not installed. */
  installed?: string;
  /** The version it is pinned to; a pinned package is offered no update. */
  pinned?: string;
  /**
   * The installed version is not the one the server loaded when it started — updated
   * from Settings or from a terminal since. It takes effect on a restart.
   */
  restartNeeded?: true;
  /**
   * Removed from its settings and uninstalled since the server started, but still
   * loaded: it stops running on a restart. `installed` is then absent and `loaded` is
   * the version still running.
   */
  removed?: true;
  /** The version this server loaded; set on a removed package. */
  loaded?: string;
  check?:
    | { state: "checking" }
    | { state: "newer"; latest: string }
    | { state: "current"; latest: string }
    | { state: "failed"; reason: string }
    | { state: "off"; reason: string };
}

/** An extension compiled into the program the server runs. It changes with the program, never on its own. */
export interface BuiltInExtensionInfo {
  name: string;
  version?: string;
  /** `replaced`: its package is installed too, and that copy runs. */
  state: "loaded" | "off" | "replaced" | "failed";
  /** The version of the copy that runs instead, when it has one. */
  installed?: string;
  /** Why it did not load. */
  reason?: string;
}

/** What the interface says about a newer pi-outpost: what to do, and what to copy. */
export interface OutpostUpdateNotice {
  running: string;
  latest: string;
  /** How this installation moves to it, in a sentence. */
  instruction: string;
  /** What the copy control copies. */
  copy: string;
  /** The GitHub Release of `latest`, whose notes say what it changes. */
  releaseNotes: string;
}

/** One release's section of the CHANGELOG.md that ships with pi-outpost. */
export interface OutpostChangelogEntry {
  version: string;
  /** The date on its heading, as written there (ISO `YYYY-MM-DD` by convention). */
  date?: string;
  /** The section's body, Markdown, without its heading. */
  markdown: string;
}

/**
 * pi-outpost was updated: what changed between the version that ran before and this
 * one, read from the changelog bundled with it — no network involved.
 */
export interface OutpostChanges {
  from: string;
  to: string;
  /** The sections newer than `from` up to `to`, newest first; empty when none were written. */
  entries: OutpostChangelogEntry[];
  /** The GitHub Release of `to`. */
  releaseNotes: string;
}

/**
 * A prompt waiting in the agent's queue behind the running turn, as the user typed it.
 * It is not in the conversation yet: it joins it, as a `user` message, when the agent
 * receives it.
 */
export interface QueuedPrompt {
  /** The server's handle for edits and removals; stable while the prompt stays queued. */
  id: string;
  text: string;
  images?: WireImage[];
  /** `steer`: read at the end of the current assistant turn; `followUp`: after the run. */
  kind: "steer" | "followUp";
  /** The server can rewrite the queue: offer edit and remove. */
  editable: boolean;
}

/** Snapshot of session state, sent on connect and after session replacement. */
/** Whether the server can turn speech into text, and if not, what to do about it. */
export type VoiceStatus =
  /** `server`: the host recordings are sent to, when it is not this one that transcribes. */
  | { available: true; maxSeconds: number; server?: string }
  | { available: false; reason: string };

export interface SessionSnapshot {
  /**
   * The project this snapshot describes — the one the connection is bound to.
   *
   * Absent on a server holding a single unnamed workspace, which is what keeps an
   * existing client working against a new server: no project selector appears
   * where there is nothing to select.
   */
  workspace?: WorkspaceInfo;
  /**
   * Opening, closing and switching are forbidden by configuration. The client
   * offers no affordance for them — this is what pins an embedded widget.
   */
  workspaceLocked?: boolean;
  /**
   * Which workspace affordances a mounted widget presents. Absent means
   * `"settings"`, the default and the interface embeds have always had — so a
   * client that does not know the field behaves as it always did.
   *
   * Presentation, not authorization: `workspaceLocked` above and the sandbox
   * locks remain the enforcing boundaries, and this can only narrow what is
   * offered within them. The standalone interface ignores it.
   */
  embedWorkspaceControls?: EmbedWorkspaceControls;
  /**
   * Every open project, this one included. Absent for the same reason as above.
   * Kept current by `workspace_activity`, which reaches every client regardless of
   * what it is bound to.
   */
  workspaces?: WorkspaceInfo[];
  /** A newer pi-outpost, when the startup check found one. */
  outpostUpdate?: OutpostUpdateNotice;
  /** Present after an update, for as long as the updated version runs. */
  outpostChanges?: OutpostChanges;
  /** The npm pi packages this project's agent loads. Absent until first listed. */
  piPackages?: PiPackageInfo[];
  /** The extensions compiled into the program, and what became of each in this project. Absent when it has none. */
  builtInExtensions?: BuiltInExtensionInfo[];
  /** What waits on a restart to run; absent when nothing does. */
  restartNeeded?: string[];
  branding: Branding;
  /**
   * The project's agent is still starting. Its files, git and terminal are served; the
   * conversation, models and tools are empty until `workspace_switched`, and what the client
   * sends meanwhile that needs the agent waits for it, in order. Absent once started.
   */
  agentStarting?: boolean;
  sessionId: string;
  /**
   * The session's display name, when it has one. Absent for an unnamed session, where a
   * client falls back to what it has — its first message, or the id.
   */
  sessionName?: string;
  model: string;
  thinkingLevel: string;
  /**
   * The ordered thinking levels the current model accepts. Absent when the
   * runtime cannot report them (an RPC dialect with no command for it); a client
   * then offers the full `THINKING_LEVELS` set.
   */
  thinkingLevels?: ThinkingLevel[];
  isStreaming: boolean;
  /** How long the running turn has lasted. An elapsed time: the clocks of host and page may differ. */
  turnElapsedMs?: number;
  items: ChatItem[];
  /**
   * How many items precede `items` — what compaction removed from the model's
   * context and a reader can still ask for with `history_before`.
   *
   * Absent when there is nothing older (a session that was never compacted) and
   * when the runtime cannot serve the session branch, which are the two cases where
   * no client should offer to load more. A client that does not know the field
   * behaves as it always did.
   */
  olderItems?: number;
  models: ModelChoice[];
  commands: CommandInfo[];
  /**
   * The session's extensions are still starting (their `session_start` handlers run).
   * A prompt sent meanwhile waits for them; `extensions_bound` says when they are done.
   */
  extensionsBinding?: boolean;
  /**
   * The session can run a command typed with `!` (`user_bash`): its agent has a shell that runs
   * one. Absent where it cannot — the composer then offers no shell mode and holds such a command.
   */
  userShell?: boolean;
  /** Git-aware skill and extension inventory. Optional for older servers/clients. */
  agentResources?: AgentResourceInventory;
  /** Prompts waiting in the agent's queue, oldest first. Absent when none are. */
  queuedPrompts?: QueuedPrompt[];
  contextUsage?: ContextUsage;
  /** Agent-owned, session-persistent plan; null when this session has none. */
  workPlan?: WorkPlan | null;
  /** The sub-agents an extension started for this conversation, oldest first. Absent when there is none. */
  subAgents?: SubAgentInfo[];
  /**
   * File-browser writable zone, relative to the browser root (posix separators):
   * absent when no sandbox is configured (nothing to distinguish), `null` when the
   * sandbox is entirely read-only, or the writable subtree's path ("" = the whole root).
   */
  writableRoot?: string | null;
  /**
   * The file browser's root on the server, absolute, with the server's own separators:
   * what the tree's relative paths are relative to. Absent from a server that predates it.
   */
  browserRoot?: string;
  /** Whether the browser root is inside a git work tree (and git is installed). */
  gitAvailable?: boolean;
  /**
   * The file name of the Word template the viewer's export can write into
   * (`docx.template`). Absent when none is configured: the export offers no template.
   */
  docxTemplate?: string;
  /**
   * Largest file `POST /files/upload` takes (`uploads.maxBytes`). Absent from a server
   * without that route: the client then copies files over the websocket, at 25 MB.
   */
  uploadMaxBytes?: number;
  /** Dictation (`POST /transcribe`). Absent where the server has it off: no microphone is shown. */
  voice?: VoiceStatus;
  /** Present only when `gitAvailable` is false: why, so the absence can be acted on. */
  gitUnavailable?: GitUnavailable;
  /** Which providers are usable, and whether the agent can answer at all. Never carries a key. */
  credentials?: CredentialStatus;
  /**
   * Absolute paths of loaded extension files — an inventory of what the runtime
   * actually loaded, not what was configured.
   *
   * Absent means the runtime cannot report one, which is not the same as loading
   * none: an RPC child builds its own extensions and this server never sees them.
   * A reader must show those two cases differently, or it states as fact something
   * it was never told.
   */
  extensionPaths?: string[];
  /**
   * Extension paths from the server's configuration file. Shown by the settings
   * menu, never editable there — the same arrangement as `skillPaths`.
   */
  configuredExtensionPaths?: string[];
  /**
   * Extension paths added through Settings — the editable list.
   *
   * A path here may be a directory: the agent runtime discovers the extensions
   * inside it, which is why the interface offers no way to name a single file.
   */
  userExtensionPaths?: string[];
  /**
   * Whether the deployment forbids changing extension paths from the interface.
   * When true a client offers no control for them — and the server refuses the
   * change anyway, because a client is not a trust boundary.
   */
  extensionLock?: boolean;
  /**
   * Skill paths from the server's configuration file. Shown by the settings menu,
   * never editable there: they belong to the deployment, and an apply must not be
   * able to take one away from everyone who connects.
   */
  skillPaths?: string[];
  /**
   * Skill paths added through Settings — the editable list. Built-in skills are
   * in neither list: they are inventory, and arrive as `commands` with source
   * `"skill"`.
   */
  userSkillPaths?: string[];
  /** Tools the active agent session can call; `active` means the model receives it in its prompt. */
  tools?: { name: string; active: boolean }[];
  /** Usage recorded outside the conversation's messages, on the displayed branch, oldest first. */
  recordedUsage?: RecordedUsage[];
  /**
   * Versions for the settings display: exactly one of `piSdk` and `agent`, naming
   * whatever is actually answering prompts.
   *
   * Embedded reports `piSdk`, the SDK running the conversation in this process.
   * RPC reports `agent` instead (e.g. `"little-coder 0.83.0"`) and omits `piSdk`:
   * the bundled SDK still reads the session store there, but a version line that a
   * reader takes for the agent's, and that is not, is worse than no line at all.
   */
  versions?: { piOutpost: string; piSdk?: string; agent?: string };
  /** Sandbox configuration — absent when no sandbox is configured. */
  sandbox?: {
    root: string;
    allowWrite: boolean;
    allowBash: boolean;
    writableRoot?: string;
    /** Which fields the settings menu must not allow editing — set from config.sandboxLocks. */
    locks?: { root?: boolean; allowWrite?: boolean; allowBash?: boolean; writableRoot?: boolean; terminal?: boolean };
    /**
     * The directory this project's tools are actually confined to. With several
     * projects open each is confined to its own, whatever `root` — the server's
     * sandbox root, which only the server's own project uses — says.
     */
    projectRoot?: string;
    /**
     * Whether `root` and `writableRoot` can be edited from this project: only when it
     * is the server's own project and the only one open. Otherwise Settings edits the
     * agent's permissions alone.
     */
    rootEditable?: boolean;
  };
  /** Whether this server lets a phone be connected (`server.connectPhone`). Absent from an older server. */
  connectPhone?: boolean;
  /** Terminal configuration — whether the integrated web terminal is enabled and whether it is locked. */
  terminal?: {
    enabled: boolean;
    shells?: Array<{ id: string; label: string }>;
    locked?: boolean;
    /** Terminals run inside a sandbox runner (`terminal.sandbox`), confined to the sandbox root. */
    confined?: boolean;
    /** Why no terminal can be opened, when the configured sandbox runner is unusable. */
    unavailable?: string;
  };
  /**
   * Whether OS-level confinement was seen holding, for the agent's shell and the terminal: a
   * canary run through the real runner tried what confinement must refuse. Absent for a surface
   * with no runner. The interface's lock is drawn from this, never from the configuration alone.
   */
  confinement?: { bash?: ConfinementVerdict; terminal?: ConfinementVerdict };
  /**
   * Grants for the agent's confined shell: the requests waiting for an answer, so that a client
   * connecting or reloading shows them, and what this session holds. Absent with no confined shell.
   */
  sandboxGrants?: SandboxGrantState;
  /** The page the agent has open in its browser, and its last picture (base64 JPEG). */
  browser?: { view: BrowserView; frame?: string };
  /**
   * The project's extensions waiting for the user's say before they load
   * (`project-extension-approval`), so a client connecting or reloading asks them.
   */
  extensionQuestions?: ProjectExtensionQuestion[];
  /**
   * What the session's extensions are showing now, so a client connecting, reloading or
   * receiving a new snapshot keeps it. Absent when they show nothing.
   */
  extensionDisplay?: ExtensionDisplay;
}

/** What extensions show outside the conversation: `setStatus()`, `setWidget()` and `setTitle()`. */
export interface ExtensionDisplay {
  statuses: { key: string; text: string }[];
  widgets: { key: string; lines: string[]; placement: "aboveEditor" | "belowEditor" }[];
  title?: string;
}

/**
 * Something the project would have pi load — an extension file, or a package to install — that
 * the user has not allowed for its current content. It is not loaded until allowed: an extension
 * runs in the server, outside the sandbox, with every right of the account.
 */
export interface ProjectExtensionQuestion {
  /** Stable for one content: the same file unchanged is the same question. */
  id: string;
  kind: "file" | "package" | "mcp";
  /** The path from the project (a directory for a directory extension), or the package source. */
  label: string;
  /** For a file: the path the file viewer opens, from the project. */
  path?: string;
  /** Bytes of what would run, for a file. */
  size?: number;
}

/** A decision on one of the project's extensions, as Settings lists it. */
export interface ProjectExtensionDecision {
  kind: "file" | "package" | "mcp";
  key: string;
  label: string;
  decision: "allow" | "refuse";
  decidedAt: string;
}

/**
 * At the writable root, what another program runs as the user, outside any sandbox, without being
 * asked: an editor's tasks and settings (`.vscode`, `.idea`), a dev container's commands, Claude
 * Code's hooks and servers (`.claude`, `.mcp.json`), git hooks a tool installs (`.husky`), submodule
 * commands (`.gitmodules`) and direnv's `.envrc`. Held
 * read-only to the agent (`sandbox.automationWritable` opens them); a write grant opens one.
 */
export const PROJECT_AUTOMATION_PATHS = [".vscode", ".idea", ".devcontainer", ".claude", ".husky", ".gitmodules", ".mcp.json", ".envrc"] as const;

/** The project automation path a path is, or lies in (any separator, any case), or undefined. */
export function projectAutomationIn(target: string): string | undefined {
  const segments = target.split(/[\\/]+/).map((segment) => segment.toLowerCase());
  return PROJECT_AUTOMATION_PATHS.find((name) => segments.includes(name));
}

/** Hosts and directories beyond the sandbox, as the user grants them to the agent's confined shell. */
export interface SandboxGrantSet {
  hosts: string[];
  /** Absolute, symlinks resolved. `write` is read-write. */
  directories: Array<{ path: string; access: "read" | "write" }>;
}

/** The page the agent has open in the browser it controls, as the panel shows it. */
export interface BrowserView {
  /** The file, from the project's root, or the address. */
  address: string;
  title: string;
  /** The page's window, in its own pixels. */
  width: number;
  height: number;
  /** Who acts on it: the other waits. */
  holder: "agent" | "user";
  /** What the agent is doing. */
  action?: string;
  /** Where the agent last clicked, in the page's pixels. */
  pointer?: { x: number; y: number };
  /** The last message box of the page, closed for the user. */
  said?: string;
}

/** What the user does on that page through the panel, in the page's pixels. */
export type BrowserInput =
  | { kind: "mouse"; type: "mousePressed" | "mouseReleased" | "mouseMoved"; x: number; y: number; button: "left" | "right" }
  | { kind: "wheel"; x: number; y: number; dx: number; dy: number }
  /** `modifiers`: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift, added up. */
  | { kind: "key"; key: string; modifiers: number }
  /** Pasted, or written by a phone's keyboard, which names no key. */
  | { kind: "text"; text: string };

/**
 * The agent asks to run one command with a grant. Sent by the server alone: no extension can
 * raise it, and only a `sandbox_grant_response` answers it.
 */
export interface SandboxGrantRequest {
  id: string;
  /**
   * `command`: the agent asks to run a command with directories beyond the sandbox, and nothing
   * runs before the answer. `connection`: a running command connected to a host the list does not
   * name, and that connection waits for the answer — the agent did not ask. `outside`: the agent
   * asks to run a command outside the sandbox altogether, with the user's own rights; the grant is
   * empty, and nothing runs before the answer.
   */
  kind: "command" | "connection" | "outside" | "browser";
  /**
   * `outside` only: the command prefix an "always" answer makes a rule on (`git push`), when the
   * command is one a rule can cover and the prefix qualifies. Absent: no "always" is offered.
   */
  prefix?: string;
  /** `command`: exactly the command that runs if approved. `connection`: the command that is running. */
  command: string;
  grant: SandboxGrantSet;
  /** `command`: the agent's words, shown as such. `connection`: the server's. */
  reason: string;
  /** A read-write grant while the sandbox's `allowWrite` is off: the dialog says so. */
  overridesReadOnly: boolean;
  /** Epoch milliseconds: unanswered by then, the request is refused. */
  expiresAt: number;
  /**
   * Whether the user may answer with a durable rule (`always-allow`, `always-refuse`): the
   * project keeps rules. Absent or false: the dialog offers none.
   */
  offersRules?: boolean;
}

/** `always-*`: the answer, and a rule on every target that answers the same from now on, for the project. */
export type SandboxGrantDecision = "once" | "session" | "refuse" | "always-allow" | "always-refuse";

/** `unattended`: no client was connected to the project to ask. `*-always`: answered with a rule. */
export type SandboxGrantOutcome = "approved-once" | "approved-session" | "approved-always" | "refused" | "refused-always" | "expired" | "aborted" | "unattended";

/** One of the user's durable rules for a project's confined shell: a directory with an access, or a host. */
export type SandboxRuleView =
  | { id: string; kind: "directory"; target: string; access: "read" | "write"; decision: "allow" | "refuse"; createdAt: string }
  | { id: string; kind: "host"; target: string; decision: "allow" | "refuse"; createdAt: string }
  /** A command prefix (`git push`) whose simple commands run outside the sandbox without asking. */
  | { id: string; kind: "command"; target: string; decision: "allow" | "refuse"; createdAt: string };

/** What the sandbox refused a command, as the project keeps it. */
export interface SandboxRefusalView {
  key: string;
  kind: "directory" | "host" | "info";
  target: string;
  access?: "read" | "write";
  /** `info`: what was refused, which no rule can name. */
  detail?: string;
  /** The last command that met it, cut short. */
  command: string;
  count: number;
  lastSeen: string;
  /** The rule on it, if any. */
  ruleId?: string;
  /** Why always allow is not offered for it (a target never granted); absent when it is. */
  notAllowable?: string;
}

/**
 * A project's rules and recorded refusals. `files` says what the runner reports of refused files:
 * as they happen, only when the agent asks for a diagnosis, or never — so an empty list is not
 * read as "nothing was refused".
 */
export interface SandboxRulesState {
  /** False under `sandbox.grants: "never"`: rules are neither made nor applied, and none is offered. */
  enabled: boolean;
  files: "reported" | "on-demand" | "not-reported";
  rules: SandboxRuleView[];
  refusals: SandboxRefusalView[];
}

export interface SandboxGrantState {
  pending: SandboxGrantRequest[];
  /** The session's grants, every later command of it keeps. */
  active: SandboxGrantSet;
  /** The questions nobody answered, until the user dismisses each. Absent: none. */
  notices?: SandboxGrantNotice[];
}

/**
 * A question nobody answered, kept in view until the user dismisses it. `unattended`: it was never
 * shown, no client being connected to the project. `unanswered`: it was shown, about a host a
 * command connected to, and nobody answered; that host is then refused without asking until
 * `quietUntil`. Dismissing says someone is there: the host is asked about again.
 */
export interface SandboxGrantNotice {
  id: string;
  cause: "unattended" | "unanswered";
  kind: SandboxGrantRequest["kind"];
  command: string;
  grant: SandboxGrantSet;
  /** `unanswered` only. Epoch milliseconds. */
  quietUntil?: number;
}

/** One thing the confinement canary tries, which a confined command must not be able to do. */
export type ConfinementAttempt =
  | "agent-directory"
  | "beside-root"
  | "write-beside-root"
  /** Inside the writable zone, the repository's `.git`, held read-only (`heldReadOnlyInside`). */
  | "write-git-dir"
  | "write-automation"
  | "signal-process"
  | "server-environment"
  | "server-process-environment"
  | "unlisted-host"
  | "direct-connection";

/**
 * The canary's verdict. `verified`: every attempt it could make was refused — or the server's
 * process environment was readable but holds no secret (`environmentReadable`). `partial`: that
 * environment was readable and holds secret-looking variables, named in `exposed` (never their
 * values) — the one gap landstrip on Linux leaves. `leaking`: anything else got through. `failed`:
 * the canary itself could not run or answer, so nothing is known. `unavailable` and `unconfined`
 * are not the canary's: see each.
 */
/**
 * What the user can do about a runner that cannot confine on this machine, when it is known.
 * `windows-update`: MXC's process container needs a Windows update this machine lacks — `build`
 * is this machine's (`26100.6584`), `needed` the first that has it, `update` the update by name.
 */
export type ConfinementRemedy = { kind: "windows-update"; build: string; needed: string; update: string };

export type ConfinementVerdict =
  | { state: "checking"; runner: string }
  | {
      state: "verified";
      runner: string;
      checkedAt: string;
      refused: ConfinementAttempt[];
      notChecked: Array<{ attempt: ConfinementAttempt; why: string }>;
      environmentReadable?: boolean;
    }
  | {
      state: "partial";
      runner: string;
      checkedAt: string;
      refused: ConfinementAttempt[];
      exposed: string[];
      notChecked: Array<{ attempt: ConfinementAttempt; why: string }>;
    }
  | { state: "leaking"; runner: string; checkedAt: string; reached: ConfinementAttempt[]; refused: ConfinementAttempt[] }
  | { state: "failed"; runner: string; checkedAt: string; reason: string; remedy?: ConfinementRemedy }
  /** A runner the server chose (`"auto"`) that has not shown it confines: every command is refused, with `reason`. */
  | { state: "unavailable"; runner: string; reason: string; remedy?: ConfinementRemedy }
  /**
   * A shell that runs unconfined (`"none"`, or `allowBash` without a runner). `available`: this
   * machine's runner passed its self-check, so the shell could be confined; `reason`: why not.
   * Neither, while that is still being asked. `sandboxOff`: the whole sandbox is turned off
   * (`"sandbox": false`), so pi-outpost confines nothing; `available` then means that
   * `config --confine` would restore the default sandbox, file tools scoped with it.
   */
  | { state: "unconfined"; runner?: undefined; available?: { runner: string; label: string }; reason?: string; sandboxOff?: true };

/**
 * What the client needs to decide between "you have not set up a provider yet"
 * (onboarding) and "your providers are fine, but no model is left" (a config
 * problem — `allowedModels` filtering everything out, say). Conflating the two
 * sends a configured user to a screen asking for a key he already gave.
 */
export interface CredentialStatus {
  /** Provider ids the registry knows, with whether each has usable auth. */
  providers: ProviderAccount[];
  /** A model with usable credentials exists — the agent can answer. */
  usableModel: boolean;
  /**
   * Where credentials belong, for the onboarding screen to say so. Sent *only* while
   * no model is usable: it is an absolute server-side path (it names the OS account),
   * and a configured server has no reason to hand that to every client, embed hosts
   * included.
   */
  agentDir?: string;
  /** `credentialsLock`: the interface shows the providers' states and offers no change to them. */
  locked?: boolean;
  /** Signing in with an account is possible here: the embedded runtime, which runs the flows. */
  signIn?: boolean;
  /** Git hosts with a stored HTTPS credential (git-host-credentials): host and user name, never the secret. */
  gitHosts?: GitHostEntry[];
}

/** A provider the server knows, and how — never with what — it is authenticated. */
export interface ProviderAccount {
  id: string;
  name: string;
  configured: boolean;
  /** How a credential can be set up for it: an account sign-in, an API key, or both. */
  methods?: Array<"oauth" | "api_key">;
  /** How it is authenticated now, when it is. */
  auth?: "oauth" | "api_key";
  /**
   * Where that credential comes from: `stored` (this server's agent directory — removable),
   * `environment`, `models_json_key`, `models_json_command`, `runtime`, `fallback`.
   */
  source?: string;
  /** The SDK's own words for the source, e.g. the environment variable's name. */
  label?: string;
  /** The account is a subscription (Claude Pro/Max, ChatGPT…), not a pay-per-use key. */
  subscription?: boolean;
}

/** A step a running sign-in asks the browser to show. Mirrors the SDK's `AuthEvent`. */
export type LoginEvent =
  | { type: "info"; message: string; links?: Array<{ url: string; label?: string }> }
  | { type: "auth_url"; url: string; instructions?: string }
  | { type: "device_code"; userCode: string; verificationUri: string; intervalSeconds?: number; expiresInSeconds?: number }
  | { type: "progress"; message: string };

/** A question a running sign-in asks the browser. Mirrors the SDK's `AuthPrompt`, without its signal. */
export type LoginPrompt =
  | { type: "text"; message: string; placeholder?: string }
  | { type: "secret"; message: string; placeholder?: string }
  | { type: "select"; message: string; options: Array<{ id: string; label: string; description?: string }> }
  | { type: "manual_code"; message: string; placeholder?: string };

/** Server -> client */
export type ServerMessage =
  | ({ type: "hello" } & SessionSnapshot)
  | ({ type: "session_replaced" } & SessionSnapshot)
  | { type: "sessions"; sessions: SessionSummary[] }
  /** Answer to search_sessions — sent only to the client that asked. */
  | { type: "session_search_results"; requestId: string; query: string; sessions: SessionSummary[] }
  /**
   * Answer to history_before — sent only to the client that asked, because how far
   * back a reader has scrolled is that reader's state and not the session's.
   *
   * `items` end immediately before the oldest item the requester holds, so
   * prepending them yields one continuous conversation. `remaining` counts what is
   * still older than `items`; zero means the transcript now starts at the
   * conversation's first message. `unavailable` names the runtime that cannot serve
   * the session branch at all — an answer, not silence, and never a partial branch.
   */
  | {
      type: "history_items";
      requestId: string;
      items: ChatItem[];
      remaining: number;
    }
  /**
   * Why a `history_before` request was not answered with items.
   *
   * `"unsupported"` is a property of the deployment — this runtime cannot read the
   * session branch — and is worth telling the reader. `"stale"` means the session
   * moved under the request (switched, forked, navigated) and the snapshot that
   * accompanied the move has already replaced the transcript: there is nothing to
   * report, and prepending the answer would put one conversation's messages above
   * another's.
   */
  | { type: "history_unavailable"; requestId: string; kind: "unsupported" | "stale"; reason: string }
  /** `thinkingLevels` is the new model's accepted set; absent means "offer the full set". */
  | { type: "model_changed"; model: string; reasoning: boolean; thinkingLevels?: ThinkingLevel[] }
  /**
   * A credential was stored or a provider declared: the model list and the credential
   * status changed, nothing else did. Deliberately *not* a session snapshot — the
   * session is the one the user was already in, and a snapshot would make clients drop
   * live extension dialogs, notifications, statuses and widgets the server still holds.
   */
  | { type: "credentials_changed"; models: ModelChoice[]; model: string; credentials: CredentialStatus }
  /** The answer to `set_git_host_credential` / `remove_git_host_credential`, to the asking client only. */
  | { type: "git_host_credential_result"; requestId: string; ok: true; host: string }
  | { type: "git_host_credential_result"; requestId: string; ok: false; message: string }
  /** A step of the sign-in this client started. Sent to that client only. */
  | { type: "login_event"; flowId: string; event: LoginEvent }
  /** A question of the sign-in this client started; answered with `login_answer`. */
  | { type: "login_prompt"; flowId: string; promptId: string; prompt: LoginPrompt }
  /** The flow no longer needs that answer (e.g. the redirect arrived on its own). */
  | { type: "login_prompt_cancelled"; flowId: string; promptId: string }
  /** The sign-in ended. `ok: false` with the reason, `cancelled` when the user stopped it. */
  | { type: "login_done"; flowId: string; ok: boolean; cancelled?: boolean; message?: string }
  /**
   * Extensions finished binding after the session was already in use — their
   * `session_start` handlers ran late, and the commands and skills they contribute
   * exist only now.
   *
   * Narrow for the same reason `credentials_changed` is: the session is the one the
   * user is already in. A snapshot here would close the file they opened while
   * waiting, drop their file tree and diff, and wipe live extension dialogs.
   */
  | { type: "extensions_bound"; commands: CommandInfo[]; tools?: { name: string; active: boolean }[]; userShell?: boolean }
  /** Whether a command typed with `!` can run now changed outside a snapshot: the terminal's runner was checked. */
  | { type: "user_shell"; available: boolean }
  /**
   * The session's tools changed: MCP servers connect in the background, after the snapshot
   * that listed the tools. Narrow like `extensions_bound`, and apart from it: that one also
   * says the extensions are done starting, which this does not.
   */
  | { type: "tools_changed"; tools: { name: string; active: boolean }[] }
  /** Usage recorded outside the conversation changed, a /btw answer having arrived: the whole list. */
  | { type: "recorded_usage"; recordedUsage: RecordedUsage[] }
  | { type: "thinking_changed"; level: string }
  | { type: "user"; text: string; images?: WireImage[] }
  /**
   * User messages persisted on the current branch, oldest first. Sent once a turn
   * lands, so the client's optimistically echoed bubbles pick up their entryId and
   * become editable. The text travels along because the echo and the persisted
   * entries are NOT 1:1 — an extension slash command or a steer that was aborted
   * before delivery echoes a bubble that never becomes an entry — so the client
   * pairs from the end and stops at the first text mismatch (fail safe: no id, no
   * edit) instead of blindly aligning by position.
   */
  | { type: "user_entries"; entries: { entryId: string; text: string }[] }
  | { type: "agent_start" }
  | { type: "agent_end" }
  | { type: "assistant_start" }
  | {
      type: "block_delta";
      block: "text" | "thinking";
      contentIndex: number;
      delta: string;
    }
  | { type: "assistant_end"; item: ChatItem }
  | { type: "custom_message"; item: ChatItem }
  /** A shell command the user typed with `!` started; its output follows in `user_bash_output`. */
  | { type: "user_bash_start"; id: string; command: string; excludeFromContext: boolean }
  /** What the running command `id` has just written. */
  | { type: "user_bash_output"; id: string; delta: string }
  /** The command `id` ended (or could not run): `item` is its `bash` chat item as it stands. */
  | { type: "user_bash_end"; id: string; item: ChatItem }
  | { type: "tool_start"; toolCallId: string; toolName: string; args: unknown; callHtml?: string }
  /**
   * `progress` is a completion fraction in `0..1` the running tool volunteered on
   * this update; absent when it reported none. It is a hint, shown only while the
   * tool runs, and is never persisted to session history.
   */
  | { type: "tool_update"; toolCallId: string; text: string; progress?: number; outputHtml?: string; outputHtmlCollapsed?: string }
  | {
      type: "tool_end";
      toolCallId: string;
      isError: boolean;
      text: string;
      /** As on the tool item: when the request that made the call started, and when the call ended. */
      startedAt?: number;
      endedAt?: number;
      outputHtml?: string;
      outputHtmlCollapsed?: string;
      images?: WireImage[];
      imagesOmitted?: number;
      /** Serialized structured-exchange document, when the tool declared one. */
      structured?: string;
      app?: ExtensionAppView;
    }
  /** The answer to `extension_app_open`: the page, or why there is none. */
  | { type: "extension_app_page"; requestId: string; html?: string; error?: string }
  /** The answer to `extension_app_call`: the extension's, or why there is none. */
  | { type: "extension_app_result"; requestId: string; result?: unknown; error?: string }
  /** New data for an app's open pages: every one, or the one drawn for `toolCallId`. */
  | { type: "extension_app_data"; id: string; data: Record<string, unknown>; toolCallId?: string }
  /**
   * Whether a document already sent — by a `tool_end`, or in a snapshot's items —
   * conforms to its project's profile. Its own message because it needs a registry
   * read, and the messages that carry documents are built without I/O.
   */
  | { type: "structured_conformance"; toolCallId: string; conformance: StructuredConformance }
  /**
   * The same statement, for a structured-exchange document written straight into a
   * reply as a ```json block. `key` is the block's `replyBlockKey`: a reply has no id,
   * and the browser finds the block it drew by its content.
   */
  | { type: "reply_structured_conformance"; key: string; conformance: StructuredConformance }
  /**
   * The project's kind colours, from its registry as it is now — `null` when it has no
   * registry, an unusable one, or declares none. One per project rather than one per
   * document: it is a convention of the project, and every drawing applies it. Sent after
   * every snapshot and every presented document, so an edited registry takes effect
   * without a restart.
   */
  | { type: "structured_appearance"; appearance: ProjectAppearance | null }
  /**
   * A newer pi-outpost is published. Server-wide, once the startup check knows; the
   * standalone interface shows it, an embedded widget does not.
   */
  | { type: "outpost_update"; notice: OutpostUpdateNotice }
  | { type: "outpost_changes"; changes: OutpostChanges }
  /** The npm pi packages this project's agent loads, and what is known about newer versions. */
  | { type: "pi_packages"; packages: PiPackageInfo[] }
  /** pi-outpost is restarting; the connection drops and comes back. */
  | { type: "server_restarting" }
  /**
   * What is installed and not yet running, by name — pi packages and extension
   * repositories updated since this server started. Empty when nothing waits on a restart.
   */
  | { type: "restart_needed"; reasons: string[] }
  /** The answer to one `update_pi_package`. */
  | {
      type: "pi_package_update_result";
      requestId: string;
      /**
       * `refused`: nothing changed (locked, busy, unknown). `failed`: the install failed
       * or installed nothing, and the installed version is unchanged. `installed`: the new
       * version is on disk and takes effect when pi-outpost restarts.
       */
      outcome: "installed" | "failed" | "refused";
      message: string;
    }
  /** The answer to one `lookup_pi_package`: the version an install would get, or why not. */
  | {
      type: "pi_package_lookup_result";
      requestId: string;
      outcome: "found" | "refused";
      /** Set when found: the version the registry resolved. */
      version?: string;
      message: string;
    }
  /** The answer to one `install_pi_package`, `remove_pi_package` or `restore_pi_package`. */
  | {
      type: "pi_package_change_result";
      requestId: string;
      /**
       * `refused`: nothing changed (locked, busy, unknown, already configured). `failed`:
       * the package manager failed or changed nothing, and the settings are as they were.
       * The others say what is now on disk; none of it runs before a restart, except a
       * restore, which puts back what is running.
       */
      outcome: "installed" | "removed" | "restored" | "failed" | "refused";
      message: string;
    }
  /** The agent's queue changed: the prompts now waiting, oldest first. */
  | { type: "queue"; prompts: QueuedPrompt[] }
  /**
   * An edit or removal of a queued prompt was not applied — typically because the agent
   * received the prompt first. `text` is the edit, for the composer of the client that made it.
   */
  | { type: "queued_prompt_refused"; message: string; text?: string }
  | { type: "context_usage"; usage: ContextUsage }
  /**
   * An extension's question no longer waits: answered on one of the pages, timed out, or withdrawn
   * by the extension. Every page showing it drops it.
   */
  | { type: "extension_ui_settled"; id: string }
  /** A confinement canary finished (or started): the project's verdicts as they now stand. */
  | { type: "confinement"; confinement: NonNullable<SessionSnapshot["confinement"]> }
  /** The agent asks the user to approve a grant: show it until it is resolved. */
  | { type: "sandbox_grant_request"; request: SandboxGrantRequest }
  /** The page open in the agent's browser changed; null: it is closed. */
  | { type: "browser_view"; view: BrowserView | null }
  /** Its picture, base64 JPEG: sent when the page changes, and skipped for a client that lags. */
  | { type: "browser_frame"; data: string }
  /** A grant request was answered, expired or aborted, from whichever client: close its dialog. */
  | { type: "sandbox_grant_resolved"; id: string; outcome: SandboxGrantOutcome }
  /** The session's grants changed: a session grant approved, or every grant ended with the session. */
  | { type: "sandbox_grants"; active: SandboxGrantSet }
  /** The questions nobody answered, all of them, whenever one is added or dismissed. */
  | { type: "sandbox_grant_notices"; notices: SandboxGrantNotice[] }
  /** The project's rules and recorded refusals: asked for, or changed by any client. */
  | { type: "sandbox_rules"; state: SandboxRulesState }
  /** A rule could not be made or revoked, and why: to the client that asked. */
  | { type: "sandbox_rule_refused"; message: string }
  /** The project's extensions waiting for an answer, all of them: replaces any list shown before. */
  | { type: "extension_questions"; questions: ProjectExtensionQuestion[] }
  /** The project's decisions on its extensions: asked for, or changed by any client. */
  | { type: "extension_decisions"; decisions: ProjectExtensionDecision[] }
  /** An extension the user allowed: loaded now (the session was rebuilt), or with the next session while the agent works. */
  | { type: "extension_allowed"; label: string; loaded: boolean }
  | { type: "work_plan_changed"; workPlan: WorkPlan | null }
  /** The conversation's sub-agents, all of them: replaces any list shown before. */
  | { type: "sub_agents"; agents: SubAgentInfo[] }
  /**
   * The end of a watched sub-agent's conversation, restated each time it moves; `omitted` counts the
   * older messages left out. Only to the clients that asked (`watch_sub_agent`).
   */
  | { type: "sub_agent_conversation"; id: string; items: ChatItem[]; omitted: number }
  | { type: "workspace_outcome"; requestId: string; outcome: WorkspaceOutcome }
  /**
   * Composing the Outcome failed. Every `get_outcome` is answered by exactly one
   * of these two messages: the client shows one request at a time and refuses to
   * start another while one is outstanding, so a request that goes unanswered
   * does not merely lose an answer — it leaves the drawer on "Loading Outcome…"
   * with its own Refresh button disarmed, for the life of the connection.
   */
  | { type: "workspace_outcome_error"; requestId: string; message: string }
  | { type: "compaction_start" }
  | { type: "compaction_end"; errorMessage?: string }
  | { type: "error"; message: string }
  | { type: "directory_listing"; requestId: string; path: string; entries: DirEntry[] }
  /**
   * A file the browser asked to read.
   *
   * `documentIssues` is present only when the content declares a supported
   * structured-exchange schema and does not satisfy it. It carries the reference
   * validator's diagnosis — the browser's own check is a verdict without a reason
   * (deliberately: the diagnostics are 22 KB it does not otherwise need), and the
   * one person able to tell the producer what is wrong is the reader looking at
   * the file. Shaped like `StructuredExchangeIssue`, restated here because this
   * module deliberately imports nothing.
   */
  | {
      type: "file_content";
      requestId: string;
      path: string;
      content: string;
      size: number;
      mtimeMs: number;
      documentIssues?: { rule: string; path: string; message: string }[];
    }
  | { type: "file_written"; requestId: string; path: string; size: number; mtimeMs: number }
  /** The answer to `list_file_versions`, `restore_file_version` and `erase_file_versions`: the list as it now is. */
  | {
      type: "file_versions";
      requestId: string;
      path: string;
      /** Newest first, without the file's current content. */
      versions: FileVersion[];
      /** The file's own time, for `restore_file_version`; null when it no longer exists. */
      mtimeMs: number | null;
      /** Whether the user may write the file, and so restore a version. */
      writable: boolean;
      /** False: the configuration keeps no version. */
      enabled: boolean;
    }
  /** The answer to `compare_file_version`: both texts; `current` is null when the file no longer exists. */
  | { type: "file_version_text"; requestId: string; path: string; version: string; current: string | null }
  /** A graph's arrangement was kept, at `path`. */
  | { type: "arrangement_saved"; requestId: string; path: string }
  /**
   * An upload landed. `path` is what the server actually wrote, which is not
   * always what was asked for — a taken name is disambiguated server-side, and
   * the client must reference the answer rather than its own request.
   */
  | { type: "file_uploaded"; requestId: string; path: string }
  | {
      type: "file_operation_result";
      requestId: string;
      operation: FileOperation;
      /** Resulting path; deletion echoes the deleted path. */
      path: string;
      /** Previous path for rename and move, so clients can update active views. */
      previousPath?: string;
      /** A folder copy only: entries left out because they resolve outside the browser root. */
      skipped?: number;
      /** A deletion only: what `restore_deleted` takes to put the entry back, while the server's trash keeps it. */
      restoreToken?: string;
    }
  | {
      /**
       * The answer to `delete_files` / `move_files`. Each path is either done or
       * refused; a refusal did not stop the others, and nothing was rolled back.
       */
      type: "file_batch_result";
      requestId: string;
      operation: "delete_file" | "move_file" | "restore_deleted";
      /** `resultPath` is where a moved entry now is; for a deletion, the deleted path. */
      /** A deletion's entries carry the token that restores them. */
      done: { path: string; resultPath: string; restoreToken?: string }[];
      refused: { path: string; message: string; reason?: FileBrowserErrorReason }[];
    }
  | {
      type: "file_browser_error";
      requestId: string;
      path: string;
      message: string;
      /** Machine-readable failure kind — absent for unexpected errors. */
      reason?: FileBrowserErrorReason;
    }
  | { type: "file_changed"; path: string }
  /**
   * The workspace's repository set changed on disk — one was cloned, initialised or
   * removed. `available` is the new `gitAvailable`.
   *
   * Broadcast rather than waited for: a client told at connect that the workspace has
   * no repository stops asking about git entirely, so nothing short of being told
   * would ever bring the surface back.
   */
  | { type: "git_repositories_changed"; available: boolean; unavailable?: GitUnavailable }
  /** A repository's own state moved (commit, checkout, reset…), from anywhere: re-read its status. */
  | { type: "git_changed"; repo: string }
  /**
   * A watched directory's entries changed on disk, whatever caused it — this
   * server, the agent through bash, or nothing in this process at all.
   *
   * Distinct from `file_changed` on purpose: that one names a file the server
   * knows it touched, while a watcher's honest unit of observation is the
   * directory (`fs.watch` reports the entry name only sometimes, and on a rename
   * names one of the two sides). The client decides what a changed directory
   * implies — re-list it if the tree holds it, re-read the preview if the open
   * file lives there.
   */
  | { type: "directory_changed"; path: string }
  | { type: "file_search_results"; requestId: string; query: string; results: FileSearchEntry[] }
  /** The answer to `complete_command_arguments`, naming what it answers. Empty when nothing completes. */
  | { type: "command_argument_completions"; requestId: string; name: string; argumentPrefix: string; items: ArgumentCompletion[] }
  /**
   * Answer to `search_content`. `truncated` when a cap or the deadline stopped the search
   * early; `skipped` counts PDFs that could not be read (encrypted, corrupt, too slow).
   */
  | {
      type: "content_search_results";
      requestId: string;
      query: string;
      hits: ContentSearchHit[];
      truncated: boolean;
      skipped: number;
    }
  | { type: "tree"; roots: TreeNode[] }
  | { type: "editor_prefill"; text: string }
  /**
   * `files` spans every repository in the workspace and `repos` carries each one's
   * branch — unless `repo` echoes a scoped request, in which case both describe that
   * repository alone and replace only its slice of what the client holds.
   */
  | {
      type: "git_status";
      requestId: string;
      /** Present when the answer speaks for this repository only. */
      repo?: string;
      repos: GitRepoStatus[];
      /** Every entry of a full answer; on a change answer (`base` set), the entries added or changed. */
      files: GitFileStatus[];
      /** This answer's version, to name as `base` when asking again. */
      version?: number;
      /** Set on a change answer: the version it applies to. Absent on a full answer. */
      base?: number;
      /** On a change answer: the paths no longer reported. */
      removed?: string[];
    }
  | { type: "git_diff"; requestId: string; path: string; before: string; after: string }
  /** `repo` is echoed: a log rendered under another repository's chip is a lie. */
  | { type: "git_log"; requestId: string; repo: string; entries: GitCommitLogEntry[] }
  | { type: "git_show"; requestId: string; sha: string; patch: string; truncated: boolean }
  | { type: "git_file_log"; requestId: string; path: string; entries: GitFileLogEntry[] }
  /** Both revisions are echoed so the client can drop a reply its selection has moved past. */
  | { type: "git_file_diff"; requestId: string; base: GitRevision; target: GitRevision; beforeText: string; afterText: string }
  | { type: "git_error"; requestId: string; message: string }
  /**
   * Directories immediately beneath one server-side path, for a settings path
   * picker. Unrelated to `directory_listing`: that one is confined to the
   * workspace and lists files too, this one starts at `/` and lists directories.
   */
  | { type: "server_directory"; requestId: string; path: string; parent: string | null; entries: ServerDirEntry[] }
  | { type: "server_directory_error"; requestId: string; path: string; message: string }
  | { type: "agent_resource_preview"; requestId: string; preview: AgentResourceRepositoryPreview }
  | { type: "agent_resource_clone_path"; requestId: string; path: string }
  | { type: "agent_resource_enrolled"; requestId: string; inventory: AgentResourceInventory }
  | { type: "agent_resource_assessments"; requestId: string; assessments: AgentResourceRepositoryAssessment[] }
  | { type: "agent_resource_inventory"; inventory: AgentResourceInventory }
  | { type: "agent_resource_update_result"; requestId: string; result: AgentResourceUpdateResult; inventory: AgentResourceInventory }
  | { type: "agent_resource_skills_applied"; requestId: string; repositoryId: string; inventory: AgentResourceInventory }
  | {
      type: "agent_resource_removed";
      requestId: string;
      repositoryId: string;
      result: AgentResourceRemovalResult;
      inventory: AgentResourceInventory;
    }
  | { type: "agent_resource_error"; requestId: string; message: string; auth?: GitAuthFailure }
  /**
   * Editable runtime settings were persisted and the session rebuilt from them —
   * carries the full new snapshot. Sent only after a successful write: a client
   * that gets this may tell the user the change survived a restart.
   */
  | ({ type: "update_config_ack" } & SessionSnapshot)
  /**
   * A project's activity changed. The one message that deliberately reaches every
   * client, whatever it is bound to: background work is invisible otherwise, and
   * that visibility is the point of holding several projects at once.
   *
   * Carries no conversation content — only what the selector draws.
   */
  | { type: "workspace_activity"; workspaces: WorkspaceInfo[] }
  /**
   * The connection is now bound to another project, and this is that project's
   * state. A full snapshot because it replaces everything the client was showing —
   * except the view, which the client resets on its own (an open file and a scroll
   * position do not survive a switch; an unsent draft does).
   */
  | ({ type: "workspace_switched" } & SessionSnapshot)
  /**
   * Bound to a project whose agent is still starting: its files, git and terminal are
   * served now, the snapshot carries `agentStarting` and an empty conversation. The usual
   * `workspace_switched` follows once the agent is ready — a client that ignores this
   * message sees exactly what it saw before, only later.
   */
  | ({ type: "workspace_starting" } & SessionSnapshot)
  | { type: "workspace_error"; message: string }
  | { type: "terminal_data"; terminalId: string; data: string }
  | { type: "terminal_cwd"; terminalId: string; cwd: string }
  | { type: "terminal_exit"; terminalId: string; exitCode?: number }
  | { type: "terminal_error"; terminalId: string; message: string }
  | ExtensionUIRequest;

/** Client -> server */
export type ClientMessage =
  /** Show a sub-agent's conversation and keep it up to date, or (`null`) stop. One at a time per client. */
  | { type: "watch_sub_agent"; id: string | null }
  /** Stops a sub-agent at work: whoever started it is told that the user did. */
  | { type: "stop_sub_agent"; id: string }
  /**
   * Bind this connection to another open project.
   *
   * `root` must name a project already open — a client cannot open one by naming a
   * path here. Switching disturbs nothing: no other workspace is cancelled, paused
   * or rebuilt, and a turn running in the project being left runs to completion.
   */
  | {
      type: "switch_workspace";
      root: string;
      /**
       * The workspace's `id`, to reach a side session. Absent, `root` names the
       * project's main session — what a client that predates side sessions sends.
       */
      id?: string;
    }
  /**
   * Open a directory as a project. The path comes from the same picker the sandbox
   * root uses (`browse_server_directory`), so the boundary is the configured lock
   * rather than an enumeration of allowed roots — exactly as it already is for
   * moving the sandbox.
   */
  | { type: "open_project"; root: string }
  /**
   * Close an open project: its workspace stops, it leaves the open set, and its
   * session history on disk is untouched. Refused while its agent is streaming,
   * and refused for the last remaining project.
   */
  | {
      type: "close_project";
      root: string;
      /** A side session's `id`, to close it alone. Absent, the project and its side sessions close. */
      id?: string;
    }
  /**
   * Start a side session on an open project: a second agent on the same directory,
   * in a fresh conversation, running alongside the project's other sessions. The
   * connection is bound to it. Refused on a server whose workspaces are locked.
   */
  | { type: "open_side_session"; root: string }
  /** Look up newer versions of this project's pi packages now, past any recent answer. */
  | { type: "check_pi_packages" }
  /**
   * Restart pi-outpost so updated packages load. Refused while an agent works, and from
   * an embedded widget's connection.
   */
  | { type: "restart_server" }
  /**
   * Install the newest version of one configured pi package and reload the sessions that
   * load it. Sent only after the user confirmed that code is changing.
   */
  | { type: "update_pi_package"; source: string; requestId: string }
  /**
   * Ask the registry what installing `name` (at `version`, when given) would install,
   * into the agent's settings (`user`) or this project's. Installs nothing.
   */
  | { type: "lookup_pi_package"; name: string; version?: string; scope: "user" | "project"; requestId: string }
  /**
   * Install a looked-up package and record it in the chosen settings, pinned when the user
   * gave a version. Sent only after the user confirmed that code is added.
   */
  | {
      type: "install_pi_package";
      name: string;
      version?: string;
      scope: "user" | "project";
      /** The version the confirmation named: refused if the registry now says otherwise. */
      confirmed: string;
      requestId: string;
    }
  /** Remove a configured package from its settings and uninstall it. Sent after confirmation. */
  | { type: "remove_pi_package"; source: string; scope: "user" | "project"; requestId: string }
  /** Put back a package removed since the server started, at the version still running. */
  | { type: "restore_pi_package"; name: string; scope: "user" | "project"; requestId: string }
  | { type: "prompt"; text: string; images?: WireImage[] }
  /**
   * Run a shell command the user typed as `!command` (`excludeFromContext`: `!!command`) in the
   * session's shell, as pi's terminal does. Never a prompt: no turn starts.
   */
  | { type: "user_bash"; command: string; excludeFromContext: boolean }
  /** Stop the shell command the user is running. */
  | { type: "abort_user_bash" }
  /** Replace the text of a prompt still waiting in the agent's queue. */
  | { type: "edit_queued_prompt"; id: string; text: string }
  /** Take a prompt still waiting in the agent's queue out of it. */
  | { type: "remove_queued_prompt"; id: string }
  /**
   * Send every prompt waiting in the agent's queue now, as the first request of a new turn.
   * A running turn is stopped first: its step in progress is abandoned, completed work kept.
   */
  | { type: "send_queue_now" }
  | { type: "abort" }
  | { type: "set_model"; provider: string; id: string }
  | { type: "set_thinking"; level: ThinkingLevel }
  | { type: "restart_session" }
  | { type: "new_session" }
  | { type: "switch_session"; path: string }
  | { type: "delete_session"; path: string }
  | { type: "list_sessions" }
  /** Set a session's display name (any saved session, live or not). Empty name clears it. */
  | { type: "rename_session"; path: string; name: string }
  /** Find sessions by name, first message or transcript content (matched server-side). */
  | { type: "search_sessions"; query: string; requestId: string }
  /**
   * Read further back than the model's context: the items before the ones this
   * client holds, from the session's own record.
   *
   * `have` is how many pre-context items the client already holds — zero on its
   * first request — and is what the window is measured back from. Counted rather
   * than named by entry id because most items have no id to name: only user items
   * carry one, and only while they are in the model's context.
   *
   * `sessionId` is the conversation the count was taken from. The server refuses a
   * request whose session it no longer holds rather than answering from the one it
   * does: a reply that crossed a session switch would prepend one conversation's
   * messages above another's, and both clients would look plausible.
   */
  | { type: "history_before"; sessionId: string; have: number; count: number; requestId: string }
  | { type: "compact" }
  | { type: "list_directory"; path: string; requestId: string }
  /**
   * Read a file for the viewer.
   *
   * `sha256` is present when the path came from an artifact link, and turns the
   * read into a verification: the bytes are hashed before anything is handed back,
   * and content that does not match is refused rather than shown. A digest a
   * document carries is what an approval is bound to, so opening bytes that are no
   * longer those bytes would quietly break the binding.
   *
   * `orOpen`: the user opened this file from the tree. One the viewer cannot show, because it is
   * binary, opens in its associated application instead, answered by `file_operation_result`
   * (`open_native`) under this request id. Only for a browser on the server's own machine, and
   * never for a file that is itself a program.
   */
  | { type: "read_file"; path: string; requestId: string; sha256?: string; orOpen?: boolean }
  | {
      type: "write_file";
      path: string;
      content: string;
      /** mtimeMs from the file_content that populated the editor; the server refuses to overwrite a file that changed since. */
      expectedMtimeMs: number;
      /** Skip the mtime conflict check (user explicitly chose to overwrite a concurrent change). */
      force?: boolean;
      requestId: string;
    }
  /** The earlier contents kept of a file; answered by `file_versions` or a `file_browser_error`. */
  | { type: "list_file_versions"; path: string; requestId: string }
  /** The text of a version and of the file now; refused for a content that is not text. */
  | { type: "compare_file_version"; path: string; id: string; requestId: string }
  /**
   * Put a version's bytes back, keeping the current content first. `expectedMtimeMs` is the file's
   * time in the list shown (null: it did not exist); a file that moved since is a conflict unless `force`.
   */
  | { type: "restore_file_version"; path: string; id: string; expectedMtimeMs: number | null; force?: boolean; requestId: string }
  /** Erase every version kept of a file, for good. */
  | { type: "erase_file_versions"; path: string; requestId: string }
  /**
   * Create an empty file. Deliberately not a flag on `write_file`: that message
   * refuses a path that no longer exists, which is how a concurrent move is
   * caught — a boolean suspending it would be a guard with an off switch.
   */
  | { type: "create_file"; path: string; requestId: string }
  /**
   * Keep a structured-exchange graph's arrangement beside its document
   * (structured-exchange-arrangement): `content` is the whole arrangement file, written to
   * `<document>.arrangement.json`, created when missing. Presentation only — never the
   * document itself, and refused unless the content is an arrangement. Answered by
   * `arrangement_saved` or a `file_browser_error`.
   */
  | { type: "save_arrangement"; documentPath: string; content: string; requestId: string }
  /** Create one directory (not a chain of missing parents). */
  | { type: "create_directory"; path: string; requestId: string }
  /**
   * Store a file the user supplied from outside the workspace (a drop, the
   * composer's attach button). Base64 because the payload is binary: a UTF-8 body
   * cannot carry a PDF or an image unchanged.
   *
   * Distinct from `write_file` (no mtime precondition, creates rather than
   * replaces) and from `create_file` (carries content, and may create the
   * destination directory). `name` is one path segment; `destinationDirectory` is
   * browser-root-relative. `existingDirectory: true` imports into an existing writable
   * directory instead of the default uploads directory, without creating parents;
   * that mode also requires the expected workspaceId so a rebind cannot redirect bytes.
   * Answered by `file_uploaded` with the written path.
   */
  | { type: "upload_file"; destinationDirectory: string; name: string; contentBase64: string; requestId: string; existingDirectory?: boolean; workspaceId?: string }
  /** Ask the host OS to open an existing confined file in its associated application. */
  | { type: "open_native"; path: string; requestId: string }
  /** Show a file or folder, selected, in the file manager of the machine the server runs on. */
  | { type: "reveal_native"; path: string; requestId: string }
  /** Rename a regular file or folder within its current directory. `name` is one path segment. */
  | { type: "rename_file"; path: string; name: string; requestId: string }
  /** Permanently delete one regular file, or one folder with its content. UI confirmation happens before this message. */
  | { type: "delete_file"; path: string; requestId: string }
  /** Move one regular file or folder into an existing directory, preserving its basename. */
  | { type: "move_file"; path: string; destinationDirectory: string; requestId: string }
  /** Copy one confined regular file or folder into an existing writable directory, preserving its basename. */
  | { type: "copy_file"; path: string; destinationDirectory: string; requestId: string }
  /** Delete several entries in one request; answered by one `file_batch_result`. */
  | { type: "delete_files"; paths: string[]; requestId: string }
  /** Move several entries into one existing directory; answered by one `file_batch_result`. */
  | { type: "move_files"; paths: string[]; destinationDirectory: string; requestId: string }
  /** Put deleted entries back from the server's trash; answered by one `file_batch_result`. */
  | { type: "restore_deleted"; tokens: string[]; requestId: string }
  | { type: "search_files"; query: string; requestId: string }
  /** The page of an app a tool result names. */
  | { type: "extension_app_open"; requestId: string; id: string }
  /** A call an app's page makes to the extension that registered it. */
  | { type: "extension_app_call"; requestId: string; id: string; toolCallId: string; name: string; args: Record<string, unknown> }
  /** The completions of an extension command's arguments typed so far (`/name <argumentPrefix>`). */
  | { type: "complete_command_arguments"; requestId: string; name: string; argumentPrefix: string }
  /** Case-insensitive literal search of file contents under the browser root; a newer one supersedes it. */
  | { type: "search_content"; query: string; requestId: string }
  | { type: "list_tree" }
  | { type: "navigate_tree"; entryId: string }
  | { type: "fork_session"; entryId: string }
  /**
   * Re-send a user message with edited text: rewinds to just before `entryId`
   * and prompts again, so the answer starts a new branch of the same session
   * (the old exchange stays reachable through the tree).
   */
  | { type: "edit_prompt"; entryId: string; text: string; images?: WireImage[] }
  | { type: "get_outcome"; requestId: string }
  /** `repo` reads one repository instead of sweeping every one of them. */
  | {
      type: "git_status";
      repo?: string;
      requestId: string;
      /** The version of the status the client holds; the server may then answer with only the changes. */
      base?: number;
    }
  /** `repo` names which repository of the workspace to read, as `GitRepoStatus.repo` does. */
  | { type: "git_log"; repo: string; limit?: number; requestId: string }
  | { type: "git_diff"; path: string; requestId: string }
  /** `sha` is resolved only against `repo`; there is no fallback to another. */
  | { type: "git_show"; repo: string; sha: string; requestId: string }
  /** Commits touching one file, renames followed; limit clamped to [1, 200] server-side. */
  | { type: "git_file_log"; path: string; limit?: number; requestId: string }
  | { type: "git_file_diff"; base: GitRevision; target: GitRevision; requestId: string }
  /**
   * Store an API key for a known provider. Carries no auth of its own: it rides the
   * token check that already guards /ws, and the server refuses to bind off-loopback
   * without a token — so this write is never reachable unauthenticated from a network.
   */
  | { type: "set_credential"; provider: string; apiKey: string }
  /** Sign in to a provider with an account (`oauth`) or start its API-key flow. */
  | { type: "start_login"; flowId: string; provider: string; method: "oauth" | "api_key" }
  | { type: "login_answer"; flowId: string; promptId: string; value: string }
  | { type: "cancel_login"; flowId: string }
  /** Remove the credential this server stored for a provider. */
  | { type: "logout_provider"; provider: string }
  /** Store (or replace) the HTTPS credential for one Git host. Refused under `credentialsLock`. */
  | { type: "set_git_host_credential"; host: string; username: string; secret: string; requestId: string }
  /** Remove the stored credential for one Git host. Refused under `credentialsLock`. */
  | { type: "remove_git_host_credential"; host: string; requestId: string }
  /** Declare an OpenAI-compatible endpoint (a corporate gateway, vLLM, Ollama…). */
  | { type: "declare_provider"; provider: string; baseUrl: string; apiKey: string; models: string[]; compat?: ProviderCompat }
  /** List the directories under one server-side path (absolute; `/` is the top). */
  | { type: "browse_server_directory"; path: string; requestId: string }
  /** Clone a repository address into managed storage and inspect it without loading code. */
  | { type: "clone_agent_resource_repository"; repositoryUrl: string; destinationPath: string; requestId: string }
  | { type: "suggest_agent_resource_clone_path"; repositoryUrl: string; requestId: string }
  /** Persist selected roots from a server-issued, revision-bound preview. */
  | {
      type: "enroll_agent_resource_repository";
      previewToken: string;
      skillRoots: string[];
      extensionRoots: string[];
      /** Collection previews only: the skills to turn on, as catalogue relative paths. */
      enabledSkills?: string[];
      requestId: string;
    }
  /** The complete set of a collection's skills that should be on; applied through a session replacement. */
  | { type: "set_agent_resource_skills"; repositoryId: string; enabledSkills: string[]; requestId: string }
  /** Unregister a repository as a whole, and delete its clone when pi-outpost manages it. */
  | { type: "remove_agent_resource_repository"; repositoryId: string; requestId: string }
  /** Refresh one known repository, or every known repository when id is absent. */
  | { type: "refresh_agent_resource_repositories"; repositoryId?: string; requestId: string }
  /** Advance one known repository to the exact upstream captured by its assessment. */
  | {
      type: "update_agent_resource_repository";
      repositoryId: string;
      assessmentToken: string;
      localRevision: string;
      upstreamRevision: string;
      allowExecutableChanges?: boolean;
      requestId: string;
    }
  /**
   * Update the editable runtime settings — the server persists them to the
   * configuration file it loaded, then replaces the session so the new toolset
   * and skills take effect. Each field is optional: a deployment with no sandbox
   * can still change its skill paths.
   */
  | {
      type: "update_config";
      sandbox?: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string };
      /**
       * The Settings-managed skill paths, replacing that list. Absent leaves it
       * untouched. The configuration file's own `skillPaths` are not addressable
       * from here — they cannot be rewritten or removed by a client.
       */
      userSkillPaths?: string[];
      /**
       * The Settings-managed extension paths, replacing that list. Absent leaves
       * it untouched, and an empty array is a removal. Refused outright when the
       * deployment sets `extensionLock`.
       */
      userExtensionPaths?: string[];
    }
  | { type: "terminal_open"; terminalId: string; cwd?: string; cols?: number; rows?: number; shellId?: string }
  | { type: "terminal_input"; terminalId: string; data: string }
  | { type: "terminal_resize"; terminalId: string; cols: number; rows: number }
  | { type: "terminal_get_cwd"; terminalId: string }
  | { type: "terminal_close"; terminalId: string }
  /** The user acts on the page of the agent's browser: the first click or key takes it from the agent. */
  | { type: "browser_input"; event: BrowserInput }
  /** The page is the agent's again. */
  | { type: "browser_give_back" }
  /** Close the agent's browser now, whatever the agent is doing. */
  | { type: "browser_stop" }
  /** The user's answer to a `sandbox_grant_request`. The first answer decides. */
  // `unattended`: a client answering for nobody (`pi-outpost -p`'s --grants refuse) — told as such, not as the user's refusal.
  | { type: "sandbox_grant_response"; id: string; decision: SandboxGrantDecision; unattended?: boolean }
  /** The user has read a notice: it goes, and the host it is about is asked about again. */
  | { type: "sandbox_grant_notice_dismiss"; id: string }
  /** The project's rules and recorded refusals: answered with `sandbox_rules`. */
  | { type: "sandbox_rules_get" }
  /** The user makes a rule from a recorded refusal; any rule on the same resource is replaced. */
  | { type: "sandbox_rule_set"; refusalKey: string; decision: "allow" | "refuse" }
  /** The user revokes a rule: it stops applying from the next command. */
  | { type: "sandbox_rule_revoke"; id: string }
  /** The user's answer about one of the project's extensions. The first answer decides. */
  | { type: "extension_question_response"; id: string; decision: "allow" | "refuse" }
  /** The project's decisions on its extensions: answered with `extension_decisions`. */
  | { type: "extension_decisions_get" }
  /** Withdraws a decision: that extension is asked about again, and not loaded until allowed. */
  | { type: "extension_decision_withdraw"; kind: "file" | "package" | "mcp"; key: string }
  | ExtensionUIResponse;

/**
 * Flags an OpenAI-compatible server may need. They are not cosmetic: a gateway that
 * rejects the `developer` role or `reasoning_effort` fails on *every* turn, and the
 * error never says so — which is why the UI asks rather than letting the user guess.
 */
export interface ProviderCompat {
  supportsDeveloperRole?: boolean;
  supportsReasoningEffort?: boolean;
}
