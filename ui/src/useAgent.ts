import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { BrowserInput, BrowserView } from "@pi-outpost/shared";
import { BrowserFrames } from "./browserFrames";
import { randomId } from "./util/randomId";
import type { BuiltInExtensionInfo, ExtensionDisplay, LoginEvent, LoginPrompt, OutpostChanges, OutpostUpdateNotice, PiPackageInfo, ProjectExtensionDecision, ProjectExtensionQuestion, SandboxGrantDecision, SandboxGrantState, SandboxRulesState, RecordedUsage, SessionSnapshot, VoiceStatus } from "@pi-outpost/shared";
type PiPackageScope = PiPackageInfo["scope"];
import type { ProjectAppearance, StructuredConformance } from "@pi-outpost/shared/structured-exchange/profile";
import { workspaceKey } from "./util/workspaceKey";
import { bootstrapToken, storedToken, storeToken } from "./authToken";
import { capturePairingLink, exchangeCode, forgetPairingLink, looksLikeCode, settlePairingLink, tokenAccepted } from "./phoneAccess";
import { repoForPath } from "./util/gitRepos";
import type {
  AgentResourceInventory,
  AgentResourceRepositoryPreview,
  GitAuthFailure,
  AgentResourceRemovalResult,
  AgentResourceUpdateResult,
  Branding,
  ChatItem,
  ClientMessage,
  CommandInfo,
  ContentSearchHit,
  ContextUsage,
  CredentialStatus,
  DirEntry,
  EmbedWorkspaceControls,
  ExtensionUIRequest,
  FileOperation,
  FileSearchEntry,
  ArgumentCompletion,
  GitFileLogEntry,
  GitFileState,
  GitCommitLogEntry,
  GitRepoStatus,
  GitRevision,
  GitUnavailable,
  ModelChoice,
  ProviderCompat,
  QueuedPrompt,
  ServerDirEntry,
  ServerMessage,
  SessionSummary,
  ThinkingLevel,
  TreeNode,
  WorkspaceInfo,
  WorkspaceOutcome,
  WireImage,
  SubAgentInfo,
  WorkPlan,
} from "@pi-outpost/shared";
import { HISTORY_CHUNK } from "@pi-outpost/shared";
import { HistoryError, type HistoryWindow } from "./conversationHistory";
import { transcribe } from "./dictation";
import { UPLOADS_DIRECTORY, UploadError, UploadContextChangedError, describeBytes, readBlobAsBase64, uploadLimit } from "./uploads";
import { rawFileWorkspace } from "./util/workspacePath";
import type { FileBrowserErrorReason } from "@pi-outpost/shared";
import { FileIoError, type FileIo, type FileVersionsIo } from "./fileIo";
import { isImageFile, isPdfFile } from "./util/workspacePath";

type AssistantItem = Extract<ChatItem, { kind: "assistant" }>;
type ToolItem = Extract<ChatItem, { kind: "tool" }>;

/** Extension "Custom UI" dialog requests — need a client answer (select/confirm/input/editor). */
export type DialogRequest = Extract<ExtensionUIRequest, { method: "select" | "confirm" | "input" | "editor" }>;
export interface ExtensionNotification {
  id: string;
  message: string;
  notifyType?: "info" | "warning" | "error";
}
export interface ExtensionWidget {
  lines: string[];
  placement: "aboveEditor" | "belowEditor";
}

export type TerminalDataListener = (data: string) => void;
export type TerminalCwdListener = (cwd: string) => void;
export type TerminalExitListener = (exitCode?: number) => void;
export type TerminalErrorListener = (message: string) => void;

interface TerminalListeners {
  onData: Set<TerminalDataListener>;
  onCwd: Set<TerminalCwdListener>;
  onExit: Set<TerminalExitListener>;
  onError: Set<TerminalErrorListener>;
}

/** File-browser sidebar: one entry per directory path ("" = root), keyed flat (not nested). */
export type DirState = DirEntry[] | "loading" | { error: string };
/**
 * Where a file opened from a content-search hit should land: the query to find, and the
 * line or PDF page it was found on. Carried from the read to the loaded file, then
 * dropped by the next read of it — a reload or a change on disk does not jump again.
 */
export interface FileReveal {
  query: string;
  line?: number;
  page?: number;
  /** Not a search hit but a link to a part of the file, by its id: a step of a `.bpmn`. */
  element?: string;
}

export type OpenFile =
  | {
      status: "loading";
      path: string;
      requestId: string;
      reveal?: FileReveal;
      /** What was shown when a file was opened from the tree: shown again if that one opens in its own application. */
      openedOver?: OpenFile | null;
    }
  | {
      status: "loaded";
      path: string;
      content: string;
      size: number;
      /** Opened from a content-search hit: bring this match into view, once. */
      reveal?: FileReveal;
      /** Disk mtime of `content`; echoed back on save so the server can refuse to clobber concurrent changes. */
      mtimeMs: number;
      /** In-flight write_file request — its content becomes `content` on file_written. */
      pendingSave?: { requestId: string; content: string };
      saveError?: { message: string; conflict: boolean };
      /** Created from the tree just now: the viewer opens straight into edit mode. */
      justCreated?: boolean;
      /**
       * Why this file failed the structured-exchange schema it declares, from the
       * reference validator. Present only for a document that claims the contract
       * and does not meet it; the browser's own check answers yes or no and has no
       * reason to give.
       */
      documentIssues?: { rule: string; path: string; message: string }[];
      /**
       * In-flight background re-read (`file_changed` / `directory_changed`), if any.
       *
       * Kept on the "loaded" variant instead of flipping to "loading", the same
       * choice `dir_list_started`'s `preserveEntries` makes for the tree: the file
       * that changed underneath the viewer is still the best answer to "what does
       * this file contain" until the new read lands, and blanking it would unmount
       * the rendered markdown for no reason the user did anything to deserve.
       */
      refreshRequestId?: string;
    }
  | { status: "error"; path: string; message: string };

/** Composer `@` mention autocomplete: results for the most recently issued search. */
export type FileSearch = { status: "loading" | "loaded"; query: string; requestId: string; results: FileSearchEntry[] };
/** Completions of `/name <argumentPrefix>`, as the command gave them. */
export type ArgumentCompletions = {
  status: "loading" | "loaded";
  requestId: string;
  name: string;
  argumentPrefix: string;
  items: ArgumentCompletion[];
};

/**
 * Files → Search in files: the most recently issued content search and its answer.
 * Belongs to the project that asked; a switch of project drops it.
 */
export type ContentSearch = {
  status: "loading" | "loaded";
  query: string;
  requestId: string;
  hits: ContentSearchHit[];
  truncated: boolean;
  skipped: number;
};

/** What a batch did, path by path: kept on the operation's state so the tree can say it. */
export type FileBatchOutcome = {
  /** A deletion's entries carry the token that restores them from the server's trash. */
  done: { path: string; resultPath: string; restoreToken?: string }[];
  refused: { path: string; message: string }[];
};

/**
 * The last file operation the tree asked for. A batch (`delete_files` / `move_files`)
 * is one operation: `path` is its first path, `paths` all of them, and `batch` what
 * became of each — an `error` when anything was refused, with a message saying what.
 */
export type FileOperationState =
  | { status: "pending"; operation: FileOperation; path: string; requestId: string; paths?: string[] }
  | { status: "succeeded"; operation: FileOperation; path: string; resultPath: string; requestId: string; skipped?: number; restoreToken?: string; batch?: FileBatchOutcome }
  | { status: "error"; operation: FileOperation; path: string; message: string; requestId: string; batch?: FileBatchOutcome };

/**
 * Where `path` is after `from` became `to` (`null`: deleted). A path inside a moved
 * or deleted folder follows it: the file open in the viewer, the diff on screen.
 */
export function followPath(path: string, from: string, to: string | null): string | null | undefined {
  if (path !== from && !path.startsWith(`${from}/`)) return undefined;
  return to === null ? null : to + path.slice(from.length);
}

/** The sentence a batch's outcome reads as, for the tree's banner. */
export function describeBatch(operation: "delete_file" | "move_file" | "restore_deleted", outcome: FileBatchOutcome): string {
  const total = outcome.done.length + outcome.refused.length;
  const verb = operation === "delete_file" ? "deleted" : operation === "restore_deleted" ? "restored" : "moved";
  const refused = outcome.refused.map((entry) => `${entry.path}: ${entry.message}`).join("; ");
  return `${outcome.done.length} of ${total} ${verb}. Not ${verb}: ${refused}`;
}

/** Session menu search: results for the most recently issued query (matched server-side, transcripts included). */
export type SessionSearch = {
  status: "loading" | "loaded";
  query: string;
  requestId: string;
  results: SessionSummary[];
};

/**
 * The last commit log answered, and which repository answered it.
 *
 * A workspace holds several, so entries alone are not enough: rendered under
 * another repository's chip they read as that repository's history, and clicking one
 * would ask for a commit id the named repository has never heard of.
 */
export interface GitLogState {
  repo: string;
  /** null while the first answer for this repository is awaited, or after it failed. */
  entries: GitCommitLogEntry[] | null;
  /** Why the last request failed; shown in the menu, never in the conversation. */
  error: string | null;
  /** The request a failure is matched against. */
  requestId: string;
}

/** Latest git working-tree status; null until the first git_status answer. */
export interface GitStatusState {
  /** Every repository serving the workspace, each with its own branch. */
  repos: GitRepoStatus[];
  /** Browser-root-relative path → state, across all of them. */
  files: Record<string, GitFileState>;
  /**
   * Directories reported as one entry because they hold more untracked files than
   * the server lists one by one: path → how many they hold at least. Each is also
   * in `files`, as untracked.
   */
  atLeast?: Record<string, number>;
  /** The server's version of this status, named when asking again so it can answer with changes only. */
  version?: number;
}

export type OutcomeState =
  /** `previous`: the Outcome this request refreshes, still worth reading until the answer comes. */
  | { status: "loading"; requestId: string; workspaceRoot: string | null; sessionId: string; previous?: WorkspaceOutcome }
  | { status: "loaded"; requestId: string; workspaceRoot: string | null; sessionId: string; outcome: WorkspaceOutcome }
  | { status: "error"; requestId: string; workspaceRoot: string | null; sessionId: string; message: string };

export type GitDiffState =
  | { path: string; before: string; after: string }
  | { path: string; error: string };

/**
 * HEAD's text of the open file, for the editor's git gutter. Its own slot rather than
 * `gitDiff`'s: the gutter asks whenever the file's status moves, and the "± diff" pane
 * must not be overwritten by those answers, nor they by its. `text` is absent while
 * the answer is awaited.
 */
export interface GitBaselineState {
  path: string;
  requestId: string;
  text?: string;
}

export interface GitShowState {
  sha: string;
  patch: string;
  truncated: boolean;
}

/** The open file's commit history; null when the history pane is closed. */
export interface GitFileHistoryState {
  path: string;
  status: "loading" | "loaded" | "error";
  entries: GitFileLogEntry[];
  error?: string;
  requestId: string;
}

/**
 * The diff between the two selected revisions. `beforeText`/`afterText` survive a
 * reload so the pane can dim the previous diff instead of flashing empty.
 */
export interface GitFileDiffState {
  base: GitRevision;
  target: GitRevision;
  status: "loading" | "loaded" | "error";
  beforeText: string;
  afterText: string;
  error?: string;
  requestId: string;
}

/** The directory a browser-root-relative path sits in; "" for a path at the root. */
function parentDirectory(path: string): string {
  const lastSlash = path.lastIndexOf("/");
  return lastSlash < 0 ? "" : path.slice(0, lastSlash);
}

/** Two revision pairs are the same request when both sides match, side for side. */
function samePair(a: { base: GitRevision; target: GitRevision }, b: { base: GitRevision; target: GitRevision }): boolean {
  return a.base.rev === b.base.rev && a.base.path === b.base.path && a.target.rev === b.target.rev && a.target.path === b.target.path;
}

/**
 * The Settings path picker's current listing. One at a time: the picker is a
 * modal step inside the settings menu, so a second browse replaces the first
 * rather than accumulating (the requestId is what discards a stale answer).
 */
export interface ServerBrowseState {
  status: "loading" | "loaded" | "error";
  path: string;
  parent: string | null;
  entries: ServerDirEntry[];
  error?: string;
  requestId: string;
}

/**
 * The in-flight settings apply, so the menu can stay open on a refusal and show
 * why. Cleared by the acknowledgement, which only arrives after the server has
 * persisted the change — "applied" here means "on disk", not "sent".
 */
export type SettingsApplyState = { status: "applying" } | { status: "error"; message: string };

/**
 * The Git host credential being stored, so the panel that asked can retry once it lands
 * and say why when it does not (git-host-credentials).
 */
export type GitHostCredentialState =
  | { requestId: string; status: "saving" }
  | { requestId: string; status: "saved"; host: string }
  | { requestId: string; status: "error"; message: string };

export interface AgentResourceOperationState {
  clonePath: { requestId: string; status: "loading" | "ready" | "error"; path?: string; message?: string } | null;
  preview: { requestId: string; status: "loading" | "ready" | "error"; preview?: AgentResourceRepositoryPreview; message?: string; auth?: GitAuthFailure } | null;
  enrollment: { requestId: string; status: "loading" | "ready" | "error"; message?: string } | null;
  refresh: { requestId: string; repositoryId?: string; status: "loading" | "ready" | "error"; message?: string } | null;
  updates: Record<string, { requestId: string; status: "loading" | "ready" | "error"; result?: AgentResourceUpdateResult; message?: string }>;
  /** Collection selections being applied, keyed by repository. */
  skills: Record<string, { requestId: string; status: "loading" | "ready" | "error"; message?: string }>;
  /** Repository removals, keyed by repository: the result outlives the repository's entry. */
  removals: Record<string, { requestId: string; status: "loading" | "ready" | "error"; result?: AgentResourceRemovalResult; message?: string }>;
}

function emptyAgentResourceOperations(): AgentResourceOperationState {
  return { clonePath: null, preview: null, enrollment: null, refresh: null, updates: {}, skills: {}, removals: {} };
}

/** Reading a conversation back past compaction: what remains, and what is in flight. */
export interface OlderHistory {
  /** Items still older than the transcript, as the server last counted them. */
  remaining: number;
  /** Recovered items this client holds — the cursor the next request is measured from. */
  have: number;
  /** A request is in flight; a second activation must not issue another. */
  loading: boolean;
  /** Why the last attempt failed. Cleared when another starts, so the reader can retry. */
  error: string | null;
}

export interface AgentState {
  connected: boolean;
  /**
   * This connection has said which project and conversation it is on. The socket opens first — by
   * as long as a cold project's agent takes to start — and until then there is no conversation to
   * write to: the composer is keyed by project, so text typed before was erased when it arrived.
   */
  conversationReady: boolean;
  /**
   * The project this connection is bound to; null on a single-project server,
   * where no selector is offered.
   */
  workspace: WorkspaceInfo | null;
  /** Every open project with its activity. Empty on a single-project server. */
  workspaces: WorkspaceInfo[];
  /** Opening, closing and switching are forbidden by the server's configuration. */
  workspaceLocked: boolean;
  /**
   * Which workspace affordances a mounted widget presents. `settings` when the
   * server says nothing, which is what every server said before the setting
   * existed. Read only by the embedded app; the standalone one ignores it.
   */
  embedWorkspaceControls: EmbedWorkspaceControls;
  /** A switch is in flight: the conversation fades rather than emptying. */
  switching: boolean;
  /**
   * A session change asked for here and not answered yet: the conversation it opens, by
   * title, or none for a new one. The server rebuilds the whole session for it — every
   * extension reloaded — so it can take seconds, and without this nothing said so: the
   * menu closed, the old conversation stayed, and a second click only queued an error.
   * Cleared by the snapshot that answers it, by an error, or by a lost connection.
   */
  sessionChange: { path: string | null; title: string | null } | null;
  /**
   * Bound to a project whose agent is still starting (`workspace_starting`): its files
   * are live, its conversation is not there yet. Cleared by the `workspace_switched` that
   * follows.
   */
  agentStarting: boolean;
  /** The server refused our token (WS close 4401): show the token screen, stop reconnecting. */
  authRequired: boolean;
  /** Why pairing with a code failed, for the token screen. */
  authMessage: string | null;
  /** The independent branding request has settled, so an embed may paint without a default-brand flash. */
  brandingReady: boolean;
  branding: Branding;
  sessionId: string;
  /** The session's display name, when the server reported one. */
  sessionName: string | null;
  model: string;
  thinkingLevel: string;
  modelSupportsReasoning: boolean;
  /** The levels the current model accepts; undefined means offer the full set. */
  thinkingLevels?: ThinkingLevel[];
  models: ModelChoice[];
  commands: CommandInfo[];
  /** The session's extensions are still starting: a prompt sent now waits for them. */
  extensionsBinding: boolean;
  /** The session can run a command typed with `!`: its agent has a shell that runs one. */
  userShell: boolean;
  sessions: SessionSummary[] | null;
  /** Active session search; null when the menu shows the plain list. */
  sessionSearch: SessionSearch | null;
  /** Conversation tree (fork/branch navigation); null until list_tree is answered. */
  tree: TreeNode[] | null;
  isStreaming: boolean;
  /** When the running turn started, by this page's clock; null between turns, or when not known. */
  turnStartedAt: number | null;
  items: ChatItem[];
  /**
   * What is still readable above the transcript, when compaction cut it.
   *
   * `null` means the conversation starts where the transcript starts — a session that
   * was never compacted, or a runtime that cannot read its own branch — and no control
   * to load more is offered. Never inferred from an empty reply: only the server knows
   * what the session file holds.
   */
  olderHistory: OlderHistory | null;
  /**
   * A prompt this client has sent and the server has not echoed back yet.
   *
   * The authoritative bubble arrives on `user`, which the server broadcasts only
   * once the runtime *accepts* the prompt — after session creation, runtime
   * start-up and, on a loaded provider, the wait for the request to be taken.
   * Those seconds used to show nothing at all: the composer emptied and the
   * transcript did not move, which reads as a lost message.
   *
   * Kept out of `items` deliberately. `user_entries` pairs bubbles to persisted
   * entry ids counting from the end, so an unsent bubble sitting in that list
   * would take the previous message's id — and editing it would rewind the wrong
   * turn.
   */
  pendingPrompt: { text: string; images?: WireImage[]; rewinding?: true } | null;
  workPlan: WorkPlan | null;
  /** The sub-agents extensions started for this conversation, oldest first. */
  subAgents: SubAgentInfo[];
  /** The one being read, as the server last said it. */
  subAgentConversation: { id: string; items: ChatItem[]; omitted: number } | null;
  /**
   * What the server established about structured-exchange documents written straight
   * into replies, by `replyBlockKey`. Emptied by every snapshot — the server restates
   * each one after it, against the registry as it is then.
   */
  replyConformance: Record<string, StructuredConformance>;
  /** The project's kind colours, as the server last said; `null` for none. */
  structuredAppearance: ProjectAppearance | null;
  /** A newer pi-outpost, when the server's startup check found one. */
  outpostUpdate: OutpostUpdateNotice | null;
  /** What the update the server now runs changed, from its bundled changelog. */
  outpostChanges: OutpostChanges | null;
  /** The npm pi packages this project's agent loads. Null until the server lists them. */
  piPackages: PiPackageInfo[] | null;
  /** The extensions compiled into the program, for this project; empty when it has none. */
  builtInExtensions: BuiltInExtensionInfo[];
  /** The one package update in flight, or the last one's answer. */
  piPackageUpdate:
    | { requestId: string; source: string; status: "pending" }
    | { requestId: string; source: string; status: "installed" | "failed" | "refused"; message: string }
    | null;
  /** The add form's registry lookup in flight, or its answer. */
  piPackageLookup:
    | { requestId: string; name: string; version?: string; scope: PiPackageScope; status: "pending" }
    | { requestId: string; name: string; version?: string; scope: PiPackageScope; status: "found"; resolved: string; message: string }
    | { requestId: string; name: string; version?: string; scope: PiPackageScope; status: "refused"; message: string }
    | null;
  /** The one install, removal or restore in flight, or the last one's answer; `key` is `scope:name`. */
  piPackageChange:
    | { requestId: string; key: string; action: "install" | "remove" | "restore"; status: "pending" }
    | { requestId: string; key: string; action: "install" | "remove" | "restore"; status: "installed" | "removed" | "restored" | "failed" | "refused"; message: string }
    | null;
  /** The server said it is restarting; cleared by the next snapshot. */
  serverRestarting: boolean;
  /** What is installed and waits on a restart to run, by name. */
  restartNeeded: string[];
  /** Latest workspace Outcome request/result; null until the drawer is opened. */
  outcome: OutcomeState | null;
  /** Prompts waiting in the agent's queue, oldest first: not in the conversation until the agent reads them. */
  queue: QueuedPrompt[];
  /**
   * The last edit of a queued prompt the server refused — the agent had read it first. Its
   * text belongs back in the composer; `nonce` tells one refusal from the next.
   */
  queuedEditRefused: { text: string; nonce: number } | null;
  errors: string[];
  contextUsage: ContextUsage | null;
  isCompacting: boolean;
  dialogQueue: DialogRequest[];
  notifications: ExtensionNotification[];
  statuses: Record<string, string>;
  widgets: Record<string, ExtensionWidget>;
  extensionTitle?: string;
  editorPrefill: { text: string; nonce: number } | null;
  fileTree: Record<string, DirState>;
  /** Latest list request per directory; older replies must not restore stale entries. */
  directoryRequests: Record<string, string>;
  openFile: OpenFile | null;
  /**
   * Files open as tabs, in tab order. `openFile` is the shown one; the others keep
   * the content they last had in `tabFiles`. Moves and deletions carry them along like
   * `openFile`; a switch of project or session closes them.
   */
  openTabs: string[];
  tabFiles: Record<string, OpenFile>;
  /** Cache-buster for raw image/PDF previews whose workspace path did not change. */
  previewRevision: number;
  /** Writable zone in the file browser; see SessionSnapshot.writableRoot. */
  writableRoot?: string | null;
  /** The file browser's absolute root on the server; see SessionSnapshot.browserRoot. */
  browserRoot?: string;
  /** The Word template the export can write into; see SessionSnapshot.docxTemplate. */
  docxTemplate?: string;
  /** The upload route's ceiling; absent from a server without it. See SessionSnapshot.uploadMaxBytes. */
  uploadMaxBytes?: number;
  /** Dictation, as the server offers it. See SessionSnapshot.voice. */
  voice?: VoiceStatus;
  /** Which providers can answer; drives the onboarding screen. Never carries a key. */
  credentials: CredentialStatus | null;
  /** The provider sign-in this browser is running, if any: what it showed, what it asks, how it ended. */
  login: LoginFlowState | null;
  fileSearch: FileSearch | null;
  /** The completions of the command arguments the composer last asked for, and what they answer. */
  argumentCompletions: ArgumentCompletions | null;
  contentSearch: ContentSearch | null;
  /** Refusal of the last creation request, for the tree row that asked for it. */
  createError: { path: string; message: string } | null;
  /**
   * Path the last creation actually produced. The tree needs a definite answer:
   * "the name is in the listing" is also true when the name was already taken,
   * which is the refusal it must not mistake for success.
   */
  created: string | null;
  /** Latest tree lifecycle request, so controls close only on a real acknowledgement and retain errors. */
  fileOperation: FileOperationState | null;
  /**
   * Extension files the runtime reported loading, or null when it cannot report an
   * inventory at all. Null is not the empty list: an RPC child builds its own
   * extensions, and drawing "none loaded" there states a fact nobody supplied.
   */
  extensionPaths: string[] | null;
  /** Extension paths from the configuration file — shown, never editable here. */
  configuredExtensionPaths: string[];
  /** Extension paths added through Settings — the list the user may edit. */
  userExtensionPaths: string[];
  /** Whether the deployment forbids editing extension paths from the interface. */
  extensionLock: boolean;
  tools: { name: string; active: boolean }[];
  /** Usage recorded outside the conversation's messages, such as /btw's. */
  recordedUsage: RecordedUsage[];
  sandbox: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string; projectRoot?: string; rootEditable?: boolean } | null;
  /** Whether the server lets a phone be connected. */
  connectPhone: boolean;
  /** Terminal configuration — whether the terminal is enabled and locked. */
  terminal?: { enabled: boolean; locked?: boolean; confined?: boolean; unavailable?: string; shells?: Array<{ id: string; label: string }> } | null;
  /** Whether confinement was seen holding (the canary's verdicts), per surface. */
  confinement?: SessionSnapshot["confinement"] | null;
  /**
   * The agent shell's grant requests waiting for an answer, and the session's grants. A request
   * leaves only when the server says it is resolved: the first answer may come from another tab.
   */
  sandboxGrants: SandboxGrantState | null;
  /** The page open in the agent's browser. Its picture is apart (`browserFrames`). */
  browser: BrowserView | null;
  /**
   * The project's durable sandbox rules and recorded refusals, once asked for. Null again with
   * every new snapshot — another project or session — so a panel left open never shows the
   * rules of the project it was opened on under another one.
   */
  sandboxRules: SandboxRulesState | null;
  /** Why the last rule could not be made or revoked, from the server. */
  sandboxRuleError: string | null;
  /**
   * The project's extensions waiting for the user's say before they load: every one the server
   * lists, the list replaced whole each time, so an answer from another tab closes it here too.
   */
  extensionQuestions: ProjectExtensionQuestion[];
  /** The project's decisions on its extensions, once asked for (Settings). */
  extensionDecisions: ProjectExtensionDecision[] | null;
  /** The last extension allowed from here: loaded now, or with the next session. */
  extensionAllowed: { label: string; loaded: boolean } | null;
  /**
   * Skill paths added through Settings — the list the user may add to and remove
   * from. The configuration file's own `skillPaths` are not carried into the UI:
   * they load regardless, and nothing here may touch them.
   */
  userSkillPaths: string[];
  /** Open server-directory listing for a Settings path field; null when no picker is open. */
  serverBrowse: ServerBrowseState | null;
  /** Outcome of the settings apply the user is waiting on; null when none is in flight. */
  settingsApply: SettingsApplyState | null;
  agentResources: AgentResourceInventory | null;
  agentResourceOperations: AgentResourceOperationState;
  /** The last Git host credential this client asked to store or remove; null when none. */
  gitHostCredential: GitHostCredentialState | null;
  versions: { piOutpost: string; piSdk?: string; agent?: string } | null;
  gitAvailable: boolean;
  /** Why git is unavailable, when it is. Null whenever it is available. */
  gitUnavailable: GitUnavailable | null;
  gitStatus: GitStatusState | null;
  /**
   * Bumped when a change answer arrived for a version this client does not hold:
   * it was dropped, and the full status must be asked for again.
   */
  gitStatusResync: number;
  /** Worktree-vs-HEAD contents for the viewer's diff toggle. */
  gitDiff: GitDiffState | null;
  gitBaseline: GitBaselineState | null;
  /** The last commit log, with the repository it belongs to — see `GitLogState`. */
  gitLog: GitLogState | null;
  gitShow: GitShowState | null;
  /** The open file's history, and the diff between the two revisions picked in it. */
  gitFileHistory: GitFileHistoryState | null;
  gitFileDiff: GitFileDiffState | null;
}

/** A sign-in started from this browser (see the server's loginRelay). */
export interface LoginFlowState {
  flowId: string;
  provider: string;
  method: "oauth" | "api_key";
  /** What the flow showed, oldest first: a link, a device code, progress. */
  events: LoginEvent[];
  /** The question it is waiting on. */
  prompt: { promptId: string; prompt: LoginPrompt } | null;
  done: { ok: boolean; cancelled?: boolean; message?: string } | null;
}

const initialState: AgentState = {
  login: null,
  connected: false,
  conversationReady: false,
  workspace: null,
  workspaces: [],
  workspaceLocked: false,
  embedWorkspaceControls: "settings",
  switching: false,
  sessionChange: null,
  agentStarting: false,
  authRequired: false,
  authMessage: null,
  brandingReady: false,
  branding: {},
  sessionId: "",
  sessionName: null,
  model: "",
  thinkingLevel: "off",
  modelSupportsReasoning: false,
  models: [],
  commands: [],
  extensionsBinding: false,
  userShell: false,
  sessions: null,
  sessionSearch: null,
  tree: null,
  isStreaming: false,
  turnStartedAt: null,
  items: [],
  olderHistory: null,
  pendingPrompt: null,
  workPlan: null,
  subAgents: [],
  subAgentConversation: null,
  replyConformance: {},
  structuredAppearance: null,
  outpostUpdate: null,
  outpostChanges: null,
  piPackages: null,
  builtInExtensions: [],
  piPackageUpdate: null,
  piPackageLookup: null,
  piPackageChange: null,
  serverRestarting: false,
  restartNeeded: [],
  outcome: null,
  queue: [],
  queuedEditRefused: null,
  errors: [],
  contextUsage: null,
  isCompacting: false,
  dialogQueue: [],
  sandboxGrants: null,
  browser: null,
  sandboxRules: null,
  sandboxRuleError: null,
  extensionQuestions: [],
  extensionDecisions: null,
  extensionAllowed: null,
  notifications: [],
  statuses: {},
  widgets: {},
  editorPrefill: null,
  fileTree: {},
  directoryRequests: {},
  openFile: null,
  openTabs: [],
  tabFiles: {},
  previewRevision: 0,
  fileSearch: null,
  argumentCompletions: null,
  contentSearch: null,
  createError: null,
  created: null,
  fileOperation: null,
  extensionPaths: null,
  configuredExtensionPaths: [],
  userExtensionPaths: [],
  extensionLock: false,
  tools: [],
  recordedUsage: [],
  sandbox: null,
  connectPhone: true,
  terminal: null,
  userSkillPaths: [],
  serverBrowse: null,
  settingsApply: null,
  agentResources: null,
  agentResourceOperations: emptyAgentResourceOperations(),
  gitHostCredential: null,
  versions: null,
  gitAvailable: false,
  gitUnavailable: null,
  credentials: null,
  gitStatus: null,
  gitStatusResync: 0,
  gitDiff: null,
  gitBaseline: null,
  gitLog: null,
  gitShow: null,
  gitFileHistory: null,
  gitFileDiff: null,
};

type Action =
  | { type: "connected" }
  | { type: "workspace_switching" }
  | { type: "session_changing"; path: string | null; title: string | null }
  | { type: "pi_package_update_started"; requestId: string; source: string }
  | { type: "pi_package_lookup_started"; requestId: string; name: string; version?: string; scope: PiPackageScope }
  | { type: "pi_package_lookup_closed" }
  | { type: "pi_package_change_started"; requestId: string; key: string; action: "install" | "remove" | "restore" }
  | { type: "disconnected" }
  | { type: "auth_required" }
  | { type: "pairing_failed"; message: string }
  | { type: "auth_retrying" }
  | { type: "server"; message: ServerMessage }
  | { type: "login_started"; flowId: string; provider: string; method: "oauth" | "api_key" }
  | { type: "login_answered" }
  | { type: "login_dismissed" }
  | { type: "prompt_sent"; text: string; images?: WireImage[]; rewinding?: true }
  | { type: "pending_prompt_cancelled"; restoreText: boolean }
  | { type: "composer_prefilled"; text: string; notice?: string }
  | { type: "dismiss_notification"; id: string }
  | { type: "extension_allowed_seen" }
  | { type: "dialog_answered"; id: string }
  | { type: "dir_list_started"; path: string; requestId: string; preserveEntries?: boolean }
  | { type: "raw_preview_changed"; path: string }
  | { type: "file_read_started"; path: string; requestId: string; preserveContent?: boolean; reveal?: FileReveal; orOpen?: boolean }
  | { type: "file_save_started"; path: string; requestId: string; content: string }
  | { type: "close_file_preview" }
  | { type: "close_tab"; path: string }
  | { type: "file_create_started" }
  | { type: "file_operation_started"; operation: FileOperation; path: string; requestId: string; paths?: string[] }
  | { type: "file_search_started"; query: string; requestId: string }
  | { type: "argument_completions_started"; name: string; argumentPrefix: string; requestId: string }
  | { type: "argument_completions_cleared" }
  | { type: "file_search_cleared" }
  | { type: "content_search_started"; query: string; requestId: string }
  | { type: "content_search_cleared" }
  | { type: "session_search_started"; query: string; requestId: string }
  | { type: "history_load_started" }
  | { type: "history_loaded"; items: ChatItem[]; remaining: number }
  | { type: "history_load_failed"; message: string }
  | { type: "session_search_cleared" }
  | { type: "git_diff_started"; path: string; requestId: string }
  | { type: "git_diff_cleared" }
  | { type: "git_baseline_started"; path: string; requestId: string }
  | { type: "git_baseline_cleared" }
  | { type: "git_show_cleared" }
  | { type: "git_log_started"; repo: string; requestId: string }
  | { type: "git_log_closed" }
  | { type: "git_file_history_started"; path: string; requestId: string }
  | { type: "git_file_history_closed" }
  | { type: "git_file_diff_started"; base: GitRevision; target: GitRevision; requestId: string }
  | { type: "git_file_diff_cleared" }
  | { type: "server_browse_started"; path: string; requestId: string }
  | { type: "server_browse_closed" }
  | { type: "settings_apply_started" }
  | { type: "resource_clone_path_started"; requestId: string }
  | { type: "resource_preview_started"; requestId: string }
  | { type: "git_host_credential_started"; requestId: string }
  | { type: "resource_enrollment_started"; requestId: string }
  | { type: "resource_refresh_started"; requestId: string; repositoryId?: string }
  | { type: "resource_update_started"; requestId: string; repositoryId: string }
  | { type: "resource_skills_started"; requestId: string; repositoryId: string }
  | { type: "resource_removal_started"; requestId: string; repositoryId: string }
  | { type: "outcome_started"; requestId: string; workspaceRoot: string | null; sessionId: string }
  | { type: "outcome_failed"; requestId: string; message: string }
  | { type: "branding_settled" }
  | { type: "branding_loaded"; branding: Branding };

/** Update the in-flight assistant item; append a new one when none exists (upsert). */
/** Whether a prompt invokes an extension command — `/name args` — as Pi dispatches it: the name runs to the first space. */
function namesExtensionCommand(text: string, commands: readonly CommandInfo[]): boolean {
  if (!text.startsWith("/")) return false;
  const space = text.indexOf(" ");
  const name = space === -1 ? text.slice(1) : text.slice(1, space);
  return commands.some((command) => command.source === "extension" && command.name === name);
}

function upsertLastAssistant(items: ChatItem[], update: (item: AssistantItem) => ChatItem): ChatItem[] {
  // Scan the whole array for the streaming item: steering echoes and tool
  // cards can land after it without splitting the stream into two bubbles
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "assistant" && item.streaming) {
      const next = [...items];
      next[i] = update(item);
      return next;
    }
  }
  return [...items, update({ kind: "assistant", blocks: [], streaming: true })];
}

/** The finished message replaces the streamed one, whose times only this page knows. */
function withReceivedTimes(finished: ChatItem, streamed: AssistantItem): ChatItem {
  if (finished.kind !== "assistant") return finished;
  const blocks = finished.blocks.map((block) => {
    const seen = streamed.blocks.find((each) => each.contentIndex === block.contentIndex && each.type === block.type);
    if (seen?.receivedFrom === undefined) return block;
    return { ...block, receivedFrom: seen.receivedFrom, receivedTo: seen.receivedTo };
  });
  return { ...finished, blocks };
}

/** Update a tool card by id; append a running card when none exists (upsert). */
type BashItem = Extract<ChatItem, { kind: "bash" }>;

/** The most of a running command's output a page holds: its end, which says how it is going. */
const MAX_LIVE_BASH_OUTPUT = 20_000;

function keepTail(output: string): string {
  return output.length > MAX_LIVE_BASH_OUTPUT ? output.slice(output.length - MAX_LIVE_BASH_OUTPUT) : output;
}

/** Replace the card of command `id` with what `make` returns, or append it when there is none yet. */
function upsertUserBash(items: ChatItem[], id: string, make: (existing: BashItem | undefined) => BashItem | undefined): ChatItem[] {
  const index = items.findIndex((item) => item.kind === "bash" && item.id === id);
  const existing = index >= 0 ? (items[index] as BashItem) : undefined;
  const made = make(existing);
  if (!made) return items;
  const next: BashItem = { ...made, id };
  if (index < 0) return [...items, next];
  return items.map((item, i) => (i === index ? next : item));
}

/** Change the card of command `id`, if this page has one. */
function patchUserBash(items: ChatItem[], id: string, patch: (item: BashItem) => BashItem): ChatItem[] {
  return items.map((item) => (item.kind === "bash" && item.id === id ? patch(item) : item));
}

function upsertTool(items: ChatItem[], toolCallId: string, toolName: string, patch: Partial<ToolItem>): ChatItem[] {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "tool" && item.toolCallId === toolCallId) {
      const next = [...items];
      next[i] = { ...item, ...patch };
      return next;
    }
  }
  return [...items, { kind: "tool", toolCallId, toolName, args: {}, output: "", running: true, ...patch }];
}

/**
 * Patch a tool card that is already here, and only that.
 *
 * For facts that arrive about a card rather than with it. A message naming a call
 * this transcript does not hold — a replay still on its way, another session's —
 * is dropped: inventing an empty running card for it would show a tool call that
 * never happened.
 */
function patchExistingTool(items: ChatItem[], toolCallId: string, patch: Partial<ToolItem>): ChatItem[] {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === "tool" && item.toolCallId === toolCallId) {
      const next = [...items];
      next[i] = { ...item, ...patch };
      return next;
    }
  }
  return items;
}

/** Absent from a snapshot means the extensions show nothing. */
function extensionDisplayState(display: ExtensionDisplay | undefined): Pick<AgentState, "statuses" | "widgets" | "extensionTitle"> {
  return {
    statuses: Object.fromEntries((display?.statuses ?? []).map(({ key, text }) => [key, text])),
    widgets: Object.fromEntries((display?.widgets ?? []).map(({ key, lines, placement }) => [key, { lines, placement }])),
    extensionTitle: display?.title,
  };
}

/** The messages that say all that a session shows. */
const SNAPSHOTS = new Set<ServerMessage["type"]>(["hello", "session_replaced", "update_config_ack", "workspace_switched", "workspace_starting"]);

function applySnapshot(state: AgentState, message: ServerMessage & { sessionId: string }): AgentState {
  if (
    message.type !== "hello" &&
    message.type !== "session_replaced" &&
    message.type !== "update_config_ack" &&
    message.type !== "workspace_switched" &&
    message.type !== "workspace_starting"
  )
    return state;
  const current = message.models.find((m) => `${m.provider}/${m.id}` === message.model);
  return {
    ...state,
    replyConformance: {},
    // An answer still on its way was asked of the runtime this snapshot replaces — perhaps
    // another project's, whose `/mcp` lists other servers. The composer asks again.
    argumentCompletions: null,
    // Kept across a snapshot of the same project until the server says again, so a
    // drawing does not flash its automatic colours; another project's are dropped.
    structuredAppearance:
      message.type === "workspace_switched" || message.type === "workspace_starting" ? null : state.structuredAppearance,
    agentStarting: message.agentStarting === true,
    outpostUpdate: message.outpostUpdate ?? state.outpostUpdate,
    outpostChanges: message.outpostChanges ?? state.outpostChanges,
    // Absent from a snapshot the server built before listing: keep what is known — of
    // this project. Another project's list, form and answers are not this one's.
    builtInExtensions: message.builtInExtensions ?? [],
    piPackages: message.piPackages ?? (message.type === "workspace_switched" || message.type === "workspace_starting" ? null : state.piPackages),
    ...(message.type === "workspace_switched" || message.type === "workspace_starting"
      ? { piPackageLookup: null, piPackageChange: null, piPackageUpdate: null }
      : {}),
    serverRestarting: false,
    restartNeeded: message.restartNeeded ?? [],
    connected: true,
    conversationReady: true,
    brandingReady: true,
    workspace: message.workspace ?? null,
    workspaces: message.workspaces ?? [],
    // Absent means unlocked: the server sends the flag only when configuration
    // forbids opening, closing and switching. Defaulting to locked hid the
    // selector on every unconfigured server — the bench caught it, the unit
    // suites could not, since none of them had two projects on a real wire.
    workspaceLocked: message.workspaceLocked === true,
    // Absent means "settings" for the same reason: the policy narrows what an
    // embed offers, and saying nothing has to mean the interface it always had.
    embedWorkspaceControls: message.embedWorkspaceControls ?? "settings",
    switching: false,
    sessionChange: null,
    branding: message.branding,
    sessionId: message.sessionId,
    sessionName: message.sessionName ?? null,
    model: message.model,
    thinkingLevel: message.thinkingLevel,
    thinkingLevels: message.thinkingLevels,
    modelSupportsReasoning: current?.reasoning ?? false,
    models: message.models,
    commands: message.commands,
    extensionsBinding: message.extensionsBinding === true,
    userShell: message.userShell === true,
    isStreaming: message.isStreaming,
    turnStartedAt: message.isStreaming && message.turnElapsedMs !== undefined ? Date.now() - message.turnElapsedMs : null,
    items: message.items,
    // The snapshot is the only authority on what the session file still holds. A
    // switch, a reconnect or a compaction resets the cursor with it: what a client
    // had recovered belonged to the transcript this snapshot replaces.
    olderHistory: message.olderItems ? { remaining: message.olderItems, have: 0, loading: false, error: null } : null,
    // A snapshot is the authority on what this conversation contains. A prompt
    // still waiting for its echo when one arrives — a reconnect, a session
    // switch — either made it into these items or never landed at all.
    pendingPrompt: null,
    workPlan: message.workPlan ?? null,
    subAgents: message.subAgents ?? [],
    subAgentConversation: null,
    // An Outcome is a claim about one workspace and one session. Correlation
    // discards a late response; this discards one already on screen, which the
    // drawer would otherwise render under whichever session or workspace the
    // snapshot brings until a refresh lands.
    outcome: null,
    // The server's word on what is still queued: a reconnect or a new client finds the
    // prompts another client queued, and a new session has none.
    queue: message.queuedPrompts ?? [],
    errors: [],
    contextUsage: message.contextUsage ?? null,
    isCompacting: false,
    // Dialogs and toasts belong to the old session. Statuses, widgets and the title are
    // the server's word too: what the extensions of the session in this snapshot show.
    dialogQueue: [],
    notifications: [],
    ...extensionDisplayState(message.extensionDisplay),
    editorPrefill: null,
    // Stale after any snapshot: navigate_tree re-sends it, session switches invalidate it
    tree: null,
    // The file tree is cached per BROWSER_ROOT — a replaced session may have a different root.
    fileTree: {},
    directoryRequests: {},
    fileOperation: null,
    writableRoot: message.writableRoot,
    browserRoot: message.browserRoot,
    docxTemplate: message.docxTemplate,
    uploadMaxBytes: message.uploadMaxBytes,
    voice: message.voice,
    gitAvailable: message.gitAvailable === true,
    gitUnavailable: message.gitUnavailable ?? null,
    credentials: message.credentials ?? null,
    extensionPaths: message.extensionPaths ?? null,
    configuredExtensionPaths: message.configuredExtensionPaths ?? [],
    userExtensionPaths: message.userExtensionPaths ?? [],
    extensionLock: message.extensionLock === true,
    tools: message.tools ?? [],
    recordedUsage: message.recordedUsage ?? [],
    sandbox: message.sandbox ?? null,
    connectPhone: message.connectPhone ?? true,
    terminal: message.terminal ?? null,
    confinement: message.confinement ?? null,
    // The server's word on what is still waiting: a request answered while this client was away is gone.
    sandboxGrants: message.sandboxGrants ?? null,
    browser: message.browser?.view ?? null,
    sandboxRules: null,
    sandboxRuleError: null,
    extensionQuestions: message.extensionQuestions ?? [],
    extensionDecisions: null,
    userSkillPaths: message.userSkillPaths ?? [],
    serverBrowse: null,
    settingsApply: null,
    versions: message.versions ?? null,
    agentResources: message.agentResources ?? null,
    // A resource operation is what replaces the session: applying skills, enrolling,
    // removing a repository. Its result arrives after the replacement's snapshot, so
    // clearing here would drop the answer to the very request that caused it. Only a
    // reconnect or another project makes the pending requests meaningless.
    agentResourceOperations:
      message.type === "hello" || message.type === "workspace_switched" || message.type === "workspace_starting"
        ? emptyAgentResourceOperations()
        : state.agentResourceOperations,
  };
}

/**
 * The views that name a path, carried along after entries were renamed, moved or
 * deleted (`to: null`). A file open in the viewer follows its folder; a git view
 * of a path that moved is dropped, as it was for a single file; and the listings
 * cached under a moved or deleted folder are forgotten, so a later folder of the
 * same name cannot show what the old one held.
 */
function followMoves(state: AgentState, moves: readonly [from: string, to: string | null][]): AgentState {
  if (moves.length === 0) return state;
  const follow = (path: string): string | null | undefined => {
    for (const [from, to] of moves) {
      const next = followPath(path, from, to);
      if (next !== undefined) return next;
    }
    return undefined;
  };
  const touched = (path: string | undefined) => path !== undefined && moves.some(([from, to]) => followPath(path, from, to) !== undefined || (to !== null && followPath(path, to, to) !== undefined));
  let openFile = state.openFile;
  if (openFile) {
    const next = follow(openFile.path);
    if (next === null) openFile = null;
    else if (next !== undefined) openFile = { ...openFile, path: next };
  }
  const openTabs: string[] = [];
  const tabFiles: Record<string, OpenFile> = {};
  for (const path of state.openTabs) {
    const next = follow(path);
    if (next === null) continue;
    const moved = next ?? path;
    if (openTabs.includes(moved)) continue;
    openTabs.push(moved);
    const cached = state.tabFiles[path];
    if (cached) tabFiles[moved] = { ...cached, path: moved };
  }
  const fileTree = Object.fromEntries(Object.entries(state.fileTree).filter(([path]) => follow(path) === undefined));
  const directoryRequests = Object.fromEntries(Object.entries(state.directoryRequests).filter(([path]) => follow(path) === undefined));
  const historyTouched = touched(state.gitFileHistory?.path);
  return {
    ...state,
    openFile,
    openTabs,
    tabFiles,
    fileTree,
    directoryRequests,
    gitFileHistory: historyTouched ? null : state.gitFileHistory,
    gitFileDiff: historyTouched ? null : state.gitFileDiff,
    gitDiff: touched(state.gitDiff?.path) ? null : state.gitDiff,
    gitBaseline: touched(state.gitBaseline?.path) ? null : state.gitBaseline,
  };
}

/**
 * The tabs follow the shown file: opening one adds its tab, its loaded content is
 * kept for when the tab is not shown, and a switch of project or session (the
 * snapshots that drop `openFile`) closes them all.
 */
function reduceWithTabs(state: AgentState, action: Action): AgentState {
  if (action.type === "close_tab") {
    if (!state.openTabs.includes(action.path)) return state;
    const tabFiles = { ...state.tabFiles };
    delete tabFiles[action.path];
    return {
      ...state,
      openTabs: state.openTabs.filter((path) => path !== action.path),
      tabFiles,
      openFile: state.openFile?.path === action.path ? null : state.openFile,
    };
  }
  // Closing the viewer closes every tab it held.
  if (action.type === "close_file_preview") return { ...state, openFile: null, openTabs: [], tabFiles: {} };
  const next = reduce(state, action);
  // A file that opened in its own application (see `orOpen`) leaves no tab behind, even when
  // the user has gone on to another file since.
  if (action.type === "server" && action.message.type === "file_operation_result" && action.message.requestId.startsWith("file:")) {
    const { path } = action.message;
    return next.tabFiles[path] || next.openFile?.path === path ? next : { ...next, openTabs: next.openTabs.filter((tab) => tab !== path) };
  }
  if (next === state) return state;
  // The snapshots that drop the shown file (another project or session, a config
  // change that may have moved the root) drop every tab with it. The same project
  // finishing its start keeps the shown file, and so its tabs.
  const snapshot =
    action.type === "server" &&
    ["workspace_switched", "hello", "session_replaced", "update_config_ack", "workspace_starting"].includes(action.message.type);
  if (snapshot && next.openFile === null) return { ...next, openTabs: [], tabFiles: {} };
  const file = next.openFile;
  if (!file) return next;
  const openTabs = next.openTabs.includes(file.path) ? next.openTabs : [...next.openTabs, file.path];
  const tabFiles = file.status === "loaded" && next.tabFiles[file.path] !== file ? { ...next.tabFiles, [file.path]: file } : next.tabFiles;
  return openTabs === next.openTabs && tabFiles === next.tabFiles ? next : { ...next, openTabs, tabFiles };
}

/** By its id, not its place: another page's answer may have removed the one before it. */
function withoutDialog(state: AgentState, id: string): AgentState {
  if (!state.dialogQueue.some((request) => request.id === id)) return state;
  return { ...state, dialogQueue: state.dialogQueue.filter((request) => request.id !== id) };
}

function reduce(state: AgentState, action: Action): AgentState {
  // Handled by reduceWithTabs, which owns the tab list.
  if (action.type === "close_tab") return state;
  if (action.type === "connected") return { ...state, connected: true, conversationReady: false, authRequired: false, authMessage: null };
  if (action.type === "workspace_switching") return { ...state, switching: true };
  if (action.type === "session_changing") return { ...state, sessionChange: { path: action.path, title: action.title } };
  if (action.type === "pi_package_update_started") {
    return { ...state, piPackageUpdate: { requestId: action.requestId, source: action.source, status: "pending" } };
  }
  if (action.type === "pi_package_lookup_started") {
    const { type: _type, ...lookup } = action;
    return { ...state, piPackageLookup: { ...lookup, status: "pending" } };
  }
  if (action.type === "pi_package_lookup_closed") return { ...state, piPackageLookup: null };
  if (action.type === "pi_package_change_started") {
    const { type: _type, ...change } = action;
    return { ...state, piPackageChange: { ...change, status: "pending" } };
  }
  if (action.type === "auth_required") return { ...state, connected: false, conversationReady: false, authRequired: true };
  if (action.type === "pairing_failed") return { ...state, connected: false, conversationReady: false, authRequired: true, authMessage: action.message };
  if (action.type === "auth_retrying") return { ...state, authRequired: false, authMessage: null };
  if (action.type === "login_started") {
    return { ...state, login: { flowId: action.flowId, provider: action.provider, method: action.method, events: [], prompt: null, done: null } };
  }
  if (action.type === "login_answered") return state.login ? { ...state, login: { ...state.login, prompt: null } } : state;
  if (action.type === "login_dismissed") return { ...state, login: null };
  if (action.type === "disconnected" && state.login && !state.login.done) {
    // The server aborts a flow whose page went away: say so rather than wait on a prompt forever.
    state = { ...state, login: { ...state.login, prompt: null, done: { ok: false, message: "Connection lost — the sign-in was stopped. Start it again." } } };
  }
  if (action.type === "disconnected") {
    // An in-flight save will never be answered on this socket — surface a retryable
    // error instead of leaving the editor stuck on "saving…"
    const file = state.openFile;
    const openFile =
      file?.status === "loaded" && file.pendingSave !== undefined
        ? { ...file, pendingSave: undefined, saveError: { message: "Connection lost while saving — try again", conflict: false } }
        : state.openFile;
    const outcome = state.outcome?.status === "loading" ? { ...state.outcome, status: "error" as const, message: "Connection lost while loading Outcome." } : state.outcome;
    // The answer to a session change in flight will not come on this socket.
    return { ...state, connected: false, conversationReady: false, openFile, outcome, sessionChange: null };
  }
  // Fetched independently of the WS "hello" so it renders before the session is ready
  // (see the /branding fetch below); "hello" still wins if it arrives with a different value.
  if (action.type === "branding_settled") return { ...state, brandingReady: true };
  if (action.type === "branding_loaded") return { ...state, brandingReady: true, branding: action.branding };
  if (action.type === "composer_prefilled") {
    return {
      ...state,
      editorPrefill: { text: action.text, nonce: state.editorPrefill ? state.editorPrefill.nonce + 1 : 1 },
      ...(action.notice ? { errors: [...state.errors, action.notice] } : {}),
    };
  }
  if (action.type === "prompt_sent") {
    // An extension command is handled, not added to the conversation, and the server echoes
    // nothing for it: a placeholder would stand there until some unrelated event cleared it.
    if (namesExtensionCommand(action.text, state.commands)) return state;
    return {
      ...state,
      pendingPrompt: {
        text: action.text,
        ...(action.images?.length ? { images: action.images } : {}),
        ...(action.rewinding ? { rewinding: true as const } : {}),
      },
    };
  }
  // The server answers the abort with an error that clears the placeholder; its text goes
  // back to the composer first, unless the user has typed something else since.
  if (action.type === "pending_prompt_cancelled") {
    if (!action.restoreText || !state.pendingPrompt) return state;
    return { ...state, editorPrefill: { text: state.pendingPrompt.text, nonce: state.editorPrefill ? state.editorPrefill.nonce + 1 : 1 } };
  }
  if (action.type === "extension_allowed_seen") return { ...state, extensionAllowed: null };
  if (action.type === "dismiss_notification") {
    return { ...state, notifications: state.notifications.filter((n) => n.id !== action.id) };
  }
  if (action.type === "dialog_answered") return withoutDialog(state, action.id);
  if (action.type === "dir_list_started") {
    const current = state.fileTree[action.path];
    return {
      ...state,
      fileTree: {
        ...state.fileTree,
        [action.path]: action.preserveEntries && Array.isArray(current) ? current : "loading",
      },
      directoryRequests: { ...state.directoryRequests, [action.path]: action.requestId },
    };
  }
  if (action.type === "raw_preview_changed") {
    if (state.openFile?.path !== action.path) return state;
    return { ...state, previewRevision: state.previewRevision + 1 };
  }
  if (action.type === "file_read_started") {
    const current = state.openFile;
    // A background refresh of the file already on screen: keep showing it — see
    // `refreshRequestId` on the "loaded" variant.
    if (action.preserveContent && current?.status === "loaded" && current.path === action.path) {
      return { ...state, openFile: { ...current, refreshRequestId: action.requestId } };
    }
    return {
      ...state,
      openFile: {
        status: "loading",
        path: action.path,
        requestId: action.requestId,
        ...(action.reveal ? { reveal: action.reveal } : {}),
        ...(action.orOpen ? { openedOver: current?.status === "loading" ? (current.openedOver ?? null) : current } : {}),
      },
    };
  }
  if (action.type === "file_save_started") {
    const file = state.openFile;
    // A save while disconnected would never be answered (sendMessage drops the frame)
    if (!state.connected || file?.status !== "loaded" || file.path !== action.path) return state;
    return {
      ...state,
      openFile: { ...file, pendingSave: { requestId: action.requestId, content: action.content }, saveError: undefined },
    };
  }
  if (action.type === "close_file_preview") return { ...state, openFile: null };
  if (action.type === "file_search_started") {
    return { ...state, fileSearch: { status: "loading", query: action.query, requestId: action.requestId, results: [] } };
  }
  if (action.type === "file_search_cleared") return { ...state, fileSearch: null };
  if (action.type === "argument_completions_started") {
    return { ...state, argumentCompletions: { requestId: action.requestId, name: action.name, argumentPrefix: action.argumentPrefix, items: [], status: "loading" } };
  }
  if (action.type === "argument_completions_cleared") return { ...state, argumentCompletions: null };
  if (action.type === "content_search_started") {
    return {
      ...state,
      contentSearch: { status: "loading", query: action.query, requestId: action.requestId, hits: [], truncated: false, skipped: 0 },
    };
  }
  if (action.type === "content_search_cleared") return { ...state, contentSearch: null };
  if (action.type === "file_create_started") return { ...state, createError: null, created: null };
  if (action.type === "file_operation_started") {
    return {
      ...state,
      fileOperation: {
        status: "pending",
        operation: action.operation,
        path: action.path,
        requestId: action.requestId,
        ...(action.paths ? { paths: action.paths } : {}),
      },
    };
  }
  if (action.type === "session_search_started") {
    return {
      ...state,
      sessionSearch: { status: "loading", query: action.query, requestId: action.requestId, results: [] },
    };
  }
  if (action.type === "session_search_cleared") return { ...state, sessionSearch: null };
  if (action.type === "history_load_started") {
    // Nothing older to ask for: a control that is not offered cannot have been
    // activated, and answering anyway would invent a loading state.
    if (!state.olderHistory) return state;
    return { ...state, olderHistory: { ...state.olderHistory, loading: true, error: null } };
  }
  if (action.type === "history_loaded") {
    if (!state.olderHistory) return state;
    return {
      ...state,
      // Above what is already there, in the order they were exchanged. The server
      // served the items that end where this client's oldest one begins, so a
      // concatenation is the whole of it — no merge, no de-duplication.
      items: [...action.items, ...state.items],
      olderHistory: {
        remaining: action.remaining,
        have: state.olderHistory.have + action.items.length,
        loading: false,
        error: null,
      },
    };
  }
  if (action.type === "history_load_failed") {
    if (!state.olderHistory) return state;
    // The transcript is left exactly as it was. A reader who is told nothing would
    // conclude the conversation starts here, which is the misunderstanding this whole
    // change exists to end.
    return { ...state, olderHistory: { ...state.olderHistory, loading: false, error: action.message } };
  }
  if (action.type === "git_diff_started") return { ...state, gitDiff: null };
  if (action.type === "git_diff_cleared") return { ...state, gitDiff: null };
  if (action.type === "git_baseline_started") {
    // Asking again for the same file keeps what it had, so the gutter does not blink.
    const text = state.gitBaseline?.path === action.path ? state.gitBaseline.text : undefined;
    return { ...state, gitBaseline: { path: action.path, requestId: action.requestId, ...(text !== undefined ? { text } : {}) } };
  }
  if (action.type === "git_baseline_cleared") return { ...state, gitBaseline: null };
  if (action.type === "git_show_cleared") return { ...state, gitShow: null, gitLog: state.gitLog };
  if (action.type === "git_log_started") {
    // Asking again for the same repository keeps its map on screen until the answer lands.
    const entries = state.gitLog?.repo === action.repo ? state.gitLog.entries : null;
    return { ...state, gitLog: { repo: action.repo, entries, error: null, requestId: action.requestId } };
  }
  if (action.type === "git_log_closed") return state.gitLog === null ? state : { ...state, gitLog: null };
  if (action.type === "git_file_history_started") {
    return {
      ...state,
      gitFileHistory: { path: action.path, status: "loading", entries: [], requestId: action.requestId },
      gitFileDiff: null,
    };
  }
  if (action.type === "git_file_history_closed") return { ...state, gitFileHistory: null, gitFileDiff: null };
  if (action.type === "git_file_diff_started") {
    return {
      ...state,
      gitFileDiff: {
        base: action.base,
        target: action.target,
        status: "loading",
        // Keep the previous texts so the pane dims the old diff instead of flashing empty
        beforeText: state.gitFileDiff?.beforeText ?? "",
        afterText: state.gitFileDiff?.afterText ?? "",
        requestId: action.requestId,
      },
    };
  }
  if (action.type === "git_file_diff_cleared") return { ...state, gitFileDiff: null };
  if (action.type === "server_browse_started") {
    return {
      ...state,
      serverBrowse: {
        status: "loading",
        // The directory *on screen*, which is still the previous one until the
        // answer lands — path, parent and entries move together or not at all.
        // Moving the path early would put one directory's name over another's
        // contents, and leave a refused path selectable when the answer is an error.
        path: state.serverBrowse?.path ?? action.path,
        parent: state.serverBrowse?.parent ?? null,
        entries: state.serverBrowse?.entries ?? [],
        requestId: action.requestId,
      },
    };
  }
  if (action.type === "server_browse_closed") return { ...state, serverBrowse: null };
  if (action.type === "settings_apply_started") return { ...state, settingsApply: { status: "applying" } };
  if (action.type === "resource_clone_path_started") {
    return { ...state, agentResourceOperations: { ...state.agentResourceOperations, clonePath: { requestId: action.requestId, status: "loading" } } };
  }
  if (action.type === "git_host_credential_started") {
    return { ...state, gitHostCredential: { requestId: action.requestId, status: "saving" } };
  }
  if (action.type === "resource_preview_started") {
    return { ...state, agentResourceOperations: { ...state.agentResourceOperations, preview: { requestId: action.requestId, status: "loading" } } };
  }
  if (action.type === "resource_enrollment_started") {
    return { ...state, agentResourceOperations: { ...state.agentResourceOperations, enrollment: { requestId: action.requestId, status: "loading" } } };
  }
  if (action.type === "resource_refresh_started") {
    return {
      ...state,
      agentResourceOperations: {
        ...state.agentResourceOperations,
        refresh: { requestId: action.requestId, status: "loading", ...(action.repositoryId ? { repositoryId: action.repositoryId } : {}) },
      },
    };
  }
  if (action.type === "resource_update_started") {
    return {
      ...state,
      agentResourceOperations: {
        ...state.agentResourceOperations,
        updates: {
          ...state.agentResourceOperations.updates,
          [action.repositoryId]: { requestId: action.requestId, status: "loading" },
        },
      },
    };
  }
  if (action.type === "resource_skills_started") {
    const operations = state.agentResourceOperations;
    return {
      ...state,
      agentResourceOperations: { ...operations, skills: { ...operations.skills, [action.repositoryId]: { requestId: action.requestId, status: "loading" } } },
    };
  }
  if (action.type === "resource_removal_started") {
    const operations = state.agentResourceOperations;
    return {
      ...state,
      agentResourceOperations: { ...operations, removals: { ...operations.removals, [action.repositoryId]: { requestId: action.requestId, status: "loading" } } },
    };
  }
  if (action.type === "outcome_started") {
    const shown = state.outcome;
    const known = shown?.status === "loaded" ? shown.outcome : shown?.status === "loading" ? shown.previous : undefined;
    // An agent at work changes files without pause, and each change asks again: dropping what
    // is on screen every time left the drawer loading for as long as the run lasted.
    const previous = known && shown?.sessionId === action.sessionId && shown.workspaceRoot === action.workspaceRoot ? known : undefined;
    return {
      ...state,
      outcome: {
        status: "loading",
        requestId: action.requestId,
        workspaceRoot: action.workspaceRoot,
        sessionId: action.sessionId,
        ...(previous ? { previous } : {}),
      },
    };
  }
  if (action.type === "outcome_failed") {
    const pending = state.outcome;
    // Same correlation as a successful answer: a failure for a request this
    // drawer is no longer waiting on says nothing about the one it is.
    if (pending === null || pending.status !== "loading" || pending.requestId !== action.requestId) return state;
    return { ...state, outcome: { ...pending, status: "error", message: action.message } };
  }

  const message = action.message;
  // The agent of the project already shown has finished starting: its conversation
  // arrives, and what the user did with its files meanwhile — the tree they opened, the
  // file they are reading — stays. It was the same project all along.
  if (
    message.type === "workspace_switched" &&
    state.agentStarting &&
    state.workspace &&
    message.workspace &&
    workspaceKey(message.workspace) === workspaceKey(state.workspace)
  ) {
    return {
      ...applySnapshot(state, message),
      openFile: state.openFile,
      gitDiff: state.gitDiff,
      gitBaseline: state.gitBaseline,
      fileTree: state.fileTree,
      directoryRequests: state.directoryRequests,
      contentSearch: state.contentSearch,
    };
  }
  switch (message.type) {
    case "workspace_switched":
    case "hello":
    case "session_replaced":
    case "update_config_ack":
    case "workspace_starting":
      // The view is deliberately not carried across a switch: coming back to a
      // project shows its conversation, not the screen it was left on. The
      // composer draft is the one exception and lives outside this reducer.
      return {
        ...applySnapshot(state, message),
        // An edited prompt is sent in one operation: the conversation is rewound, and the
        // snapshots say so, before the agent has accepted the new text. They cannot hold a
        // prompt that is only sent after them, so the bubble waits for its echo across every
        // one of the rewind — the server sends two (the runtime's, then its own once the
        // tools are reasserted): kept across only the first, the bubble was gone between
        // the second and the echo. It goes with its `user` echo, or with the error a refused
        // or vetoed edit is answered with.
        ...(message.type === "session_replaced" && state.pendingPrompt?.rewinding ? { pendingPrompt: state.pendingPrompt } : {}),
        openFile: null,
        gitDiff: null,
        gitBaseline: null,
        // The other project's tree, cached under paths that mean something else
        // there. Dropped rather than reused, the way a session replace already does.
        fileTree: {},
        directoryRequests: {},
        // Found under another project, or under a root a config change may have moved:
        // its paths would open files that are not the ones it found. A new session of
        // the same project leaves the files where they were.
        contentSearch: message.type === "session_replaced" ? state.contentSearch : null,
      };
    case "workspace_activity":
      // Activity only — no conversation content, and deliberately accepted while
      // bound elsewhere: that is what makes background work visible at all.
      return {
        ...state,
        workspaces: message.workspaces,
        workspace: (state.workspace && message.workspaces.find((w) => workspaceKey(w) === workspaceKey(state.workspace!))) ?? state.workspace,
      };
    case "agent_resource_clone_path": {
      const pending = state.agentResourceOperations.clonePath;
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResourceOperations: { ...state.agentResourceOperations, clonePath: { ...pending, status: "ready", path: message.path } },
      };
    }
    case "agent_resource_preview": {
      const pending = state.agentResourceOperations.preview;
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResourceOperations: { ...state.agentResourceOperations, preview: { ...pending, status: "ready", preview: message.preview } },
      };
    }
    case "agent_resource_enrolled": {
      const pending = state.agentResourceOperations.enrollment;
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResources: message.inventory,
        agentResourceOperations: {
          ...state.agentResourceOperations,
          preview: null,
          enrollment: { ...pending, status: "ready" },
        },
      };
    }
    case "agent_resource_assessments": {
      const pending = state.agentResourceOperations.refresh;
      if (pending?.requestId !== message.requestId || !state.agentResources) return state;
      const assessments = new Map(message.assessments.map((assessment) => [assessment.repositoryId, assessment]));
      return {
        ...state,
        agentResources: {
          ...state.agentResources,
          repositories: state.agentResources.repositories.map((repository) => ({
            ...repository,
            assessment: assessments.get(repository.id) ?? repository.assessment,
          })),
        },
        agentResourceOperations: { ...state.agentResourceOperations, refresh: { ...pending, status: "ready" } },
      };
    }
    case "agent_resource_inventory":
      return { ...state, agentResources: message.inventory };
    case "agent_resource_update_result": {
      const repositoryId = message.result.repositoryId;
      if (!repositoryId) return state;
      const pending = state.agentResourceOperations.updates[repositoryId];
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResources: message.inventory,
        agentResourceOperations: {
          ...state.agentResourceOperations,
          updates: {
            ...state.agentResourceOperations.updates,
            [repositoryId]: { ...pending, status: "ready", result: message.result },
          },
        },
      };
    }
    case "agent_resource_skills_applied": {
      const operations = state.agentResourceOperations;
      const pending = operations.skills[message.repositoryId];
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResources: message.inventory,
        agentResourceOperations: { ...operations, skills: { ...operations.skills, [message.repositoryId]: { ...pending, status: "ready" } } },
      };
    }
    case "agent_resource_removed": {
      const operations = state.agentResourceOperations;
      const pending = operations.removals[message.repositoryId];
      if (pending?.requestId !== message.requestId) return state;
      return {
        ...state,
        agentResources: message.inventory,
        agentResourceOperations: {
          ...operations,
          removals: { ...operations.removals, [message.repositoryId]: { ...pending, status: "ready", result: message.result } },
        },
      };
    }
    case "agent_resource_error": {
      const fail = <T extends { requestId: string }>(pending: T | null): (T & { status: "error"; message: string }) | null =>
        pending?.requestId === message.requestId ? { ...pending, status: "error", message: message.message } : null;
      const clonePath = fail(state.agentResourceOperations.clonePath);
      const failedPreview = fail(state.agentResourceOperations.preview);
      // A clone the host refused for want of credentials says which host, so the panel can ask.
      const preview = failedPreview && message.auth ? { ...failedPreview, auth: message.auth } : failedPreview;
      const enrollment = fail(state.agentResourceOperations.enrollment);
      const refresh = fail(state.agentResourceOperations.refresh);
      const failKeyed = <T extends { requestId: string }>(entries: Record<string, T>): Record<string, T> | null => {
        const hit = Object.entries(entries).find(([, value]) => value.requestId === message.requestId);
        return hit ? { ...entries, [hit[0]]: { ...hit[1], status: "error" as const, message: message.message } } : null;
      };
      const updates = failKeyed(state.agentResourceOperations.updates);
      const skills = failKeyed(state.agentResourceOperations.skills);
      const removals = failKeyed(state.agentResourceOperations.removals);
      if (!clonePath && !preview && !enrollment && !refresh && !updates && !skills && !removals) return state;
      return {
        ...state,
        agentResourceOperations: {
          ...state.agentResourceOperations,
          ...(clonePath ? { clonePath } : {}),
          ...(preview ? { preview } : {}),
          ...(enrollment ? { enrollment } : {}),
          ...(refresh ? { refresh } : {}),
          ...(updates ? { updates } : {}),
          ...(skills ? { skills } : {}),
          ...(removals ? { removals } : {}),
        },
      };
    }
    case "workspace_error":
      return { ...state, switching: false, errors: [...state.errors, message.message] };
    case "sessions":
      return { ...state, sessions: message.sessions };
    case "session_search_results":
      // Ignore stale answers: the user has typed on since this search was issued
      if (state.sessionSearch?.requestId !== message.requestId) return state;
      return { ...state, sessionSearch: { ...state.sessionSearch, status: "loaded", results: message.sessions } };
    case "tree":
      return { ...state, tree: message.roots };
    case "editor_prefill":
      return {
        ...state,
        editorPrefill: { text: message.text, nonce: state.editorPrefill ? state.editorPrefill.nonce + 1 : 1 },
      };
    case "model_changed":
      return {
        ...state,
        model: message.model,
        modelSupportsReasoning: message.reasoning,
        // Replace outright — a message with no set means "offer the full set".
        thinkingLevels: message.thinkingLevels,
      };
    case "login_event":
      if (state.login?.flowId !== message.flowId) return state;
      return { ...state, login: { ...state.login, events: [...state.login.events, message.event] } };
    case "login_prompt":
      if (state.login?.flowId !== message.flowId) return state;
      return { ...state, login: { ...state.login, prompt: { promptId: message.promptId, prompt: message.prompt } } };
    case "login_prompt_cancelled":
      if (state.login?.flowId !== message.flowId || state.login.prompt?.promptId !== message.promptId) return state;
      return { ...state, login: { ...state.login, prompt: null } };
    case "login_done":
      if (state.login?.flowId !== message.flowId) return state;
      return {
        ...state,
        login: { ...state.login, prompt: null, done: { ok: message.ok, ...(message.cancelled ? { cancelled: true } : {}), ...(message.message ? { message: message.message } : {}) } },
      };
    case "git_host_credential_result": {
      if (state.gitHostCredential?.requestId !== message.requestId) return state;
      return {
        ...state,
        gitHostCredential: message.ok
          ? { requestId: message.requestId, status: "saved", host: message.host }
          : { requestId: message.requestId, status: "error", message: message.message },
      };
    }
    case "credentials_changed": {
      // Onboarding landed: new models, new status, same session — so nothing else here
      // is touched (a snapshot would wipe live extension dialogs and widgets).
      const current = message.models.find((choice) => `${choice.provider}/${choice.id}` === message.model);
      return {
        ...state,
        models: message.models,
        model: message.model,
        modelSupportsReasoning: current?.reasoning ?? false,
        // The model may have changed here; the old model's accepted set no longer
        // applies. Fall back to the full set until a snapshot or model_changed says
        // otherwise — this message does not carry the new one.
        thinkingLevels: undefined,
        credentials: message.credentials,
        // errors stay: the "credentials stored, but allowedModels leaves no model"
        // case sends an error *and* this message — clearing them would eat it
      };
    }
    case "extensions_bound":
      // Extensions that bound after the session was already in use. Their commands
      // and tools exist now; everything else — the transcript, the open file, a
      // dialog one of them raised while binding — is untouched on purpose, which is
      // why this is not a snapshot.
      return {
        ...state,
        commands: message.commands,
        tools: message.tools ?? state.tools,
        extensionsBinding: false,
        userShell: message.userShell ?? state.userShell,
      };
    case "tools_changed":
      return { ...state, tools: message.tools };
    case "user_shell":
      return { ...state, userShell: message.available };
    case "recorded_usage":
      return { ...state, recordedUsage: message.recordedUsage };
    case "thinking_changed":
      return { ...state, thinkingLevel: message.level };
    case "sub_agents":
      return { ...state, subAgents: message.agents };
    case "sub_agent_conversation":
      return { ...state, subAgentConversation: { id: message.id, items: message.items, omitted: message.omitted } };
    case "work_plan_changed":
      return { ...state, workPlan: message.workPlan };
    case "workspace_outcome": {
      const pending = state.outcome;
      if (pending === null || pending.requestId !== message.requestId) return state;
      if (pending.sessionId !== state.sessionId || message.outcome.sessionId !== state.sessionId) return state;
      // The server names the project's root; a side session's own key is not that root.
      if (state.workspace && message.outcome.workspaceRoot !== state.workspace.root) return state;
      return { ...state, outcome: { ...pending, status: "loaded", outcome: message.outcome } };
    }
    case "workspace_outcome_error": {
      const pending = state.outcome;
      if (pending === null || pending.status !== "loading" || pending.requestId !== message.requestId) return state;
      return { ...state, outcome: { ...pending, status: "error", message: message.message } };
    }
    case "user":
      return {
        ...state,
        // Ours or another client's: either way the placeholder has served its
        // purpose, and leaving it would double the bubble.
        pendingPrompt: null,
        items: [
          ...state.items,
          { kind: "user", text: message.text, ...(message.images ? { images: message.images } : {}) },
        ],
      };
    case "user_entries": {
      // Pair from the end (compaction drops a prefix of the history) and STOP at the
      // first text mismatch: a bubble the server never persisted — an extension slash
      // command, a steer aborted before delivery — shifts the alignment, and pairing
      // past it would hand a bubble the previous message's id (editing it would then
      // silently rewind the wrong turn). Unpaired bubbles lose their id: no ✎, no harm.
      const { entries } = message;
      const userIndexes = state.items.flatMap((item, i) => (item.kind === "user" ? [i] : []));
      const paired = new Map<number, string>();
      for (let i = userIndexes.length - 1, k = entries.length - 1; i >= 0 && k >= 0; i--, k--) {
        const item = state.items[userIndexes[i]];
        if (item.kind !== "user" || item.text !== entries[k].text) break;
        paired.set(userIndexes[i], entries[k].entryId);
      }
      return {
        ...state,
        items: state.items.map((item, i) => {
          if (item.kind !== "user") return item;
          const entryId = paired.get(i);
          if (entryId === item.entryId) return item;
          if (entryId === undefined) {
            const { entryId: _dropped, ...rest } = item;
            return rest;
          }
          return { ...item, entryId };
        }),
      };
    }
    case "agent_start":
      return { ...state, isStreaming: true, turnStartedAt: state.turnStartedAt ?? Date.now(), errors: [] };
    case "agent_end":
      return {
        ...state,
        isStreaming: false,
        turnStartedAt: null,
        // Not emptied here: an abort leaves the agent's queue as it was, and the server
        // says when it changes.
        items: state.items.map((item) => {
          if (item.kind === "tool" && item.running) return { ...item, running: false };
          if (item.kind === "assistant" && item.streaming) return { ...item, streaming: false };
          return item;
        }),
      };
    case "assistant_start":
      return { ...state, items: [...state.items, { kind: "assistant", blocks: [], streaming: true }] };
    case "block_delta":
      return {
        ...state,
        items: upsertLastAssistant(state.items, (item) => {
          const blocks = [...item.blocks];
          // Route by contentIndex: same SDK content block → same UI block
          const index = blocks.findIndex((b) => b.contentIndex === message.contentIndex);
          const now = Date.now();
          if (index >= 0) {
            blocks[index] = { ...blocks[index], text: blocks[index].text + message.delta, ...(message.block === "thinking" ? { receivedTo: now } : {}) };
          } else {
            blocks.push({ type: message.block, text: message.delta, contentIndex: message.contentIndex, ...(message.block === "thinking" ? { receivedFrom: now, receivedTo: now } : {}) });
          }
          return { ...item, blocks, streaming: true };
        }),
      };
    case "assistant_end":
      return { ...state, items: upsertLastAssistant(state.items, (streamed) => withReceivedTimes(message.item, streamed)) };
    case "custom_message":
      return { ...state, items: [...state.items, message.item] };
    case "user_bash_start":
      return {
        ...state,
        items: upsertUserBash(state.items, message.id, () => ({
          kind: "bash",
          command: message.command,
          output: "",
          running: true,
          ...(message.excludeFromContext ? { excludeFromContext: true } : {}),
        })),
      };
    case "user_bash_output":
      return {
        ...state,
        items: patchUserBash(state.items, message.id, (item) => ({ ...item, output: keepTail(item.output + message.delta) })),
      };
    case "user_bash_end":
      // A page that connected mid-command, or was the only one told of a refusal, has no card yet.
      return {
        ...state,
        items: upsertUserBash(state.items, message.id, () => message.item.kind === "bash" ? message.item : undefined),
      };
    case "tool_start":
      return {
        ...state,
        items: upsertTool(state.items, message.toolCallId, message.toolName, {
          toolName: message.toolName,
          args: message.args,
          running: true,
          callHtml: message.callHtml,
        }),
      };
    case "tool_update":
      return {
        ...state,
        items: upsertTool(state.items, message.toolCallId, "tool", {
          output: message.text,
          ...(message.outputHtml !== undefined ? { outputHtml: message.outputHtml, outputHtmlCollapsed: message.outputHtmlCollapsed } : {}),
          // Only when this update carried one — a text-only update leaves the
          // last reported fraction in place.
          ...(typeof message.progress === "number" ? { progress: message.progress } : {}),
        }),
      };
    case "tool_end":
      return {
        ...state,
        items: upsertTool(state.items, message.toolCallId, "tool", {
          output: message.text,
          isError: message.isError,
          running: false,
          startedAt: message.startedAt,
          endedAt: message.endedAt,
          images: message.images,
          imagesOmitted: message.imagesOmitted,
          outputHtml: message.outputHtml,
          outputHtmlCollapsed: message.outputHtmlCollapsed,
          structured: message.structured,
          app: message.app,
        }),
      };
    case "structured_conformance":
      return {
        ...state,
        items: patchExistingTool(state.items, message.toolCallId, { structuredConformance: message.conformance }),
      };
    case "structured_appearance":
      return { ...state, structuredAppearance: message.appearance };
    case "outpost_update":
      return { ...state, outpostUpdate: message.notice };
    case "outpost_changes":
      return { ...state, outpostChanges: message.changes };
    case "pi_packages":
      // A settled answer (a refusal, a failure) was about the list before this one; the
      // new list now says what is true, and an old "already being changed" would not be.
      return {
        ...state,
        piPackages: message.packages,
        ...(state.piPackageChange && state.piPackageChange.status !== "pending" ? { piPackageChange: null } : {}),
      };
    case "pi_package_update_result": {
      const pending = state.piPackageUpdate;
      if (pending?.requestId !== message.requestId) return state;
      return { ...state, piPackageUpdate: { requestId: message.requestId, source: pending.source, status: message.outcome, message: message.message } };
    }
    case "pi_package_lookup_result": {
      // Only the lookup still asked: one the user has since closed or replaced is stale.
      const pending = state.piPackageLookup;
      if (pending?.requestId !== message.requestId) return state;
      const { status: _status, ...asked } = pending;
      return message.outcome === "found" && message.version !== undefined
        ? { ...state, piPackageLookup: { ...asked, status: "found", resolved: message.version, message: message.message } }
        : { ...state, piPackageLookup: { ...asked, status: "refused", message: message.message } };
    }
    case "pi_package_change_result": {
      const pending = state.piPackageChange;
      if (pending?.requestId !== message.requestId) return state;
      const changed = { ...state, piPackageChange: { requestId: pending.requestId, key: pending.key, action: pending.action, status: message.outcome, message: message.message } };
      // Installed: the add form has done its job.
      return message.outcome === "installed" ? { ...changed, piPackageLookup: null } : changed;
    }
    case "restart_needed":
      return { ...state, restartNeeded: message.reasons };
    case "server_restarting":
      // The answer that asked for this restart has served its purpose.
      return { ...state, serverRestarting: true, piPackageUpdate: null };
    case "reply_structured_conformance":
      return { ...state, replyConformance: { ...state.replyConformance, [message.key]: message.conformance } };
    case "queue":
      return {
        ...state,
        queue: message.prompts,
        // A prompt sent during a turn is not echoed until the agent reads it: its placeholder
        // has served its purpose once the queue shows it (ours, or another client's — either
        // way leaving it would show the prompt twice).
        pendingPrompt: message.prompts.length > state.queue.length ? null : state.pendingPrompt,
      };
    case "queued_prompt_refused":
      return {
        ...state,
        errors: [...state.errors, message.message],
        queuedEditRefused:
          message.text !== undefined ? { text: message.text, nonce: (state.queuedEditRefused?.nonce ?? 0) + 1 } : state.queuedEditRefused,
      };
    case "context_usage":
      return { ...state, contextUsage: message.usage };
    case "confinement":
      return { ...state, confinement: message.confinement };
    case "browser_view":
      return { ...state, browser: message.view };
    case "sandbox_grant_request": {
      const grants = state.sandboxGrants ?? { pending: [], active: { hosts: [], directories: [] } };
      if (grants.pending.some((request) => request.id === message.request.id)) return state;
      return { ...state, sandboxGrants: { ...grants, pending: [...grants.pending, message.request] } };
    }
    case "sandbox_grant_resolved":
      if (!state.sandboxGrants) return state;
      return { ...state, sandboxGrants: { ...state.sandboxGrants, pending: state.sandboxGrants.pending.filter((request) => request.id !== message.id) } };
    case "sandbox_grants":
      return { ...state, sandboxGrants: { ...state.sandboxGrants, pending: state.sandboxGrants?.pending ?? [], active: message.active } };
    case "sandbox_grant_notices":
      return { ...state, sandboxGrants: { pending: [], active: { hosts: [], directories: [] }, ...state.sandboxGrants, notices: message.notices } };
    case "sandbox_rules":
      return { ...state, sandboxRules: message.state, sandboxRuleError: null };
    case "sandbox_rule_refused":
      return { ...state, sandboxRuleError: message.message };
    case "extension_questions":
      return { ...state, extensionQuestions: message.questions };
    case "extension_decisions":
      return { ...state, extensionDecisions: message.decisions };
    case "extension_allowed":
      return { ...state, extensionAllowed: { label: message.label, loaded: message.loaded } };
    case "compaction_start":
      return { ...state, isCompacting: true };
    case "compaction_end":
      return {
        ...state,
        isCompacting: false,
        errors: message.errorMessage ? [...state.errors, message.errorMessage] : state.errors,
      };
    case "error":
      return {
        ...state,
        errors: [...state.errors, message.message],
        // A refused or failed session change is answered with an error, never a snapshot.
        sessionChange: null,
        // A prompt the server refused — a session change in flight, attachments it
        // would not take — is answered with an error and never with a `user`. The
        // placeholder must go with it, or it stands there as a message that was
        // never sent. Nothing is lost by clearing it on an unrelated error either:
        // an accepted prompt has already been replaced by its real bubble.
        pendingPrompt: null,
        // An apply is a modal wait on one answer, and the server answers a refused
        // one with exactly this. Attributing the first error that lands during the
        // wait keeps the menu open on the message that explains the refusal.
        settingsApply: state.settingsApply?.status === "applying" ? { status: "error", message: message.message } : state.settingsApply,
      };
    case "server_directory":
      if (state.serverBrowse?.requestId !== message.requestId) return state;
      return {
        ...state,
        serverBrowse: {
          status: "loaded",
          path: message.path,
          parent: message.parent,
          entries: message.entries,
          requestId: message.requestId,
        },
      };
    case "server_directory_error":
      if (state.serverBrowse?.requestId !== message.requestId) return state;
      return {
        ...state,
        /**
         * The directory that was on screen stays *whole* — path and entries both.
         * Keeping the entries while moving `path` to the one that failed was worse
         * than either: the picker then showed one directory's contents under
         * another's name, and "Use this directory" would have selected the path the
         * server had just refused to read. The refusal is in `error`, which is
         * where it names the path.
         */
        serverBrowse: {
          ...state.serverBrowse,
          status: "error",
          error: message.message,
        },
      };
    case "directory_listing":
      if (message.requestId.startsWith("dir:") && state.directoryRequests[message.path] !== message.requestId) {
        return state;
      }
      return {
        ...state,
        fileTree: { ...state.fileTree, [message.path]: message.entries },
        // A listing answered under a creation request id *is* the creation's answer.
        ...(message.requestId.startsWith("create:") ? { created: message.path, createError: null } : {}),
      };
    case "file_content": {
      // Ignore stale responses from a since-superseded read (user opened another file
      // meanwhile) — either the initial-open "loading" request, or a background refresh
      // ("loaded" the whole time, correlated by `refreshRequestId` instead).
      const file = state.openFile;
      const answersLoad = file?.status === "loading" && file.requestId === message.requestId;
      const answersRefresh = file?.status === "loaded" && file.refreshRequestId === message.requestId;
      if (!answersLoad && !answersRefresh) return state;
      return {
        ...state,
        openFile: {
          status: "loaded",
          path: message.path,
          content: message.content,
          size: message.size,
          mtimeMs: message.mtimeMs,
          ...(message.documentIssues === undefined ? {} : { documentIssues: message.documentIssues }),
          // The first read of a file opened from a search hit lands on the hit; a refresh does not.
          ...(answersLoad && file.reveal ? { reveal: file.reveal } : {}),
        },
      };
    }
    case "file_written": {
      if (message.requestId.startsWith("create:")) {
        // A file that did not exist a moment ago: open it, empty, in edit mode.
        // Its size and mtime come with the answer, so the editor can save without
        // reading it back first.
        return {
          ...state,
          createError: null,
          created: message.path,
          openFile: {
            status: "loaded",
            path: message.path,
            content: "",
            size: message.size,
            mtimeMs: message.mtimeMs,
            justCreated: true,
          },
        };
      }
      const file = state.openFile;
      if (file?.status !== "loaded" || file.pendingSave?.requestId !== message.requestId) return state;
      return {
        ...state,
        openFile: { status: "loaded", path: file.path, content: file.pendingSave.content, size: message.size, mtimeMs: message.mtimeMs },
      };
    }
    case "file_operation_result": {
      const reading = state.openFile;
      if (reading?.status === "loading" && reading.openedOver !== undefined && reading.requestId === message.requestId) {
        // Binary: it opened in its associated application, so there is nothing to show here.
        const before = reading.openedOver;
        return { ...state, openFile: before && state.openTabs.includes(before.path) ? (state.tabFiles[before.path] ?? before) : null };
      }
      if (state.fileOperation?.status !== "pending" || state.fileOperation.requestId !== message.requestId) return state;
      const previousPath = message.previousPath ?? message.path;
      const moves: [string, string | null][] =
        message.operation === "delete_file"
          ? [[message.path, null]]
          : message.operation === "rename_file" || message.operation === "move_file"
            ? [[previousPath, message.path]]
            : [];
      return {
        ...followMoves(state, moves),
        fileOperation: {
          status: "succeeded",
          operation: message.operation,
          path: state.fileOperation.path,
          resultPath: message.path,
          requestId: message.requestId,
          ...(message.skipped ? { skipped: message.skipped } : {}),
          ...(message.restoreToken ? { restoreToken: message.restoreToken } : {}),
        },
      };
    }
    case "file_batch_result": {
      if (state.fileOperation?.status !== "pending" || state.fileOperation.requestId !== message.requestId) return state;
      const moves: [string, string | null][] =
        message.operation === "restore_deleted" ? [] : message.done.map((entry) => [entry.path, message.operation === "delete_file" ? null : entry.resultPath]);
      const batch = { done: message.done, refused: message.refused.map(({ path, message: reason }) => ({ path, message: reason })) };
      const operation = state.fileOperation;
      return {
        ...followMoves(state, moves),
        fileOperation:
          batch.refused.length === 0
            ? { status: "succeeded", operation: message.operation, path: operation.path, resultPath: message.done[0]?.resultPath ?? operation.path, requestId: message.requestId, batch }
            : { status: "error", operation: message.operation, path: operation.path, message: describeBatch(message.operation, batch), requestId: message.requestId, batch },
      };
    }
    case "file_browser_error": {
      if (message.requestId.startsWith("dir:")) {
        if (state.directoryRequests[message.path] !== message.requestId) {
          return state;
        }
        return { ...state, fileTree: { ...state.fileTree, [message.path]: { error: message.message } } };
      }
      if (message.requestId.startsWith("create:")) {
        return { ...state, createError: { path: message.path, message: message.message } };
      }
      if (message.requestId.startsWith("write:")) {
        const file = state.openFile;
        if (file?.status !== "loaded" || file.pendingSave?.requestId !== message.requestId) return state;
        return {
          ...state,
          openFile: {
            ...file,
            pendingSave: undefined,
            saveError: { message: message.message, conflict: message.reason === "conflict" },
          },
        };
      }
      if (message.requestId.startsWith("fileop:")) {
        if (state.fileOperation?.status !== "pending" || state.fileOperation.requestId !== message.requestId) return state;
        return {
          ...state,
          fileOperation: {
            status: "error",
            operation: state.fileOperation.operation,
            path: state.fileOperation.path,
            message: message.message,
            requestId: message.requestId,
          },
        };
      }
      if (state.openFile?.status === "loading" && state.openFile.requestId === message.requestId) {
        return { ...state, openFile: { status: "error", path: message.path, message: message.message } };
      }
      if (state.openFile?.status === "loaded" && state.openFile.refreshRequestId === message.requestId) {
        // A background refresh failed — e.g. the read raced a write mid-way through.
        // What is on screen is still the last good read; keep it rather than replace
        // a shown file with an error banner over something the user did not do.
        return { ...state, openFile: { ...state.openFile, refreshRequestId: undefined } };
      }
      return state;
    }
    case "command_argument_completions":
      // Only the request still pending: an answer to text typed over since is not shown.
      if (state.argumentCompletions?.requestId !== message.requestId) return state;
      return { ...state, argumentCompletions: { ...state.argumentCompletions, items: message.items, status: "loaded" } };
    case "file_search_results":
      // Ignore stale responses from a since-superseded (or since-cleared) search
      if (state.fileSearch?.requestId !== message.requestId) return state;
      return { ...state, fileSearch: { ...state.fileSearch, status: "loaded", results: message.results } };
    case "content_search_results":
      // Only the search still on screen: a superseded one, or one the project switch dropped, is not shown.
      if (state.contentSearch?.requestId !== message.requestId) return state;
      return {
        ...state,
        contentSearch: {
          ...state.contentSearch,
          status: "loaded",
          hits: message.hits,
          truncated: message.truncated,
          skipped: message.skipped,
        },
      };
    case "git_status": {
      const previous = state.gitStatus;
      if (message.base !== undefined) {
        // Changes only make sense against the version they were computed from. Any
        // other - the state was reset since, or never held - is dropped, and the
        // full status asked for again.
        if (previous === null || previous.version !== message.base) {
          return { ...state, gitStatusResync: state.gitStatusResync + 1 };
        }
        const files = { ...previous.files };
        const atLeast = { ...previous.atLeast };
        for (const path of message.removed ?? []) {
          delete files[path];
          delete atLeast[path];
        }
        for (const file of message.files) {
          files[file.path] = file.status;
          if (file.atLeast === undefined) delete atLeast[file.path];
          else atLeast[file.path] = file.atLeast;
        }
        const repos =
          message.repo === undefined
            ? message.repos
            : previous.repos.map((repo) => message.repos.find((one) => one.repo === repo.repo) ?? repo);
        return { ...state, gitStatus: { repos, files, atLeast, version: message.version } };
      }
      const files: Record<string, GitFileState> = {};
      const atLeast: Record<string, number> = {};
      for (const file of message.files) {
        files[file.path] = file.status;
        if (file.atLeast !== undefined) atLeast[file.path] = file.atLeast;
      }
      // A full sweep is authoritative: it is also how a repository that appeared or
      // vanished enters and leaves the list
      if (message.repo === undefined || previous === null) {
        return { ...state, gitStatus: { repos: message.repos, files, atLeast, version: message.version } };
      }
      // A scoped answer speaks for one repository only — drop that repository's old
      // files, keep everyone else's, and refresh its branch in place
      const kept: Record<string, GitFileState> = {};
      const keptAtLeast: Record<string, number> = {};
      for (const [path, status] of Object.entries(previous.files)) {
        if (repoForPath(previous.repos, path)?.repo !== message.repo) {
          kept[path] = status;
          const count = previous.atLeast?.[path];
          if (count !== undefined) keptAtLeast[path] = count;
        }
      }
      const repos = previous.repos.map((repo) => message.repos.find((one) => one.repo === repo.repo) ?? repo);
      return {
        ...state,
        gitStatus: { repos, files: { ...kept, ...files }, atLeast: { ...keptAtLeast, ...atLeast }, version: message.version },
      };
    }
    case "git_repositories_changed":
      // A workspace that has lost its last repository keeps no status to show: the
      // badges and the branch chip would otherwise go on describing what is gone
      return {
        ...state,
        gitAvailable: message.available,
        gitUnavailable: message.available ? null : (message.unavailable ?? null),
        gitStatus: message.available ? state.gitStatus : null,
      };
    case "git_diff":
      // The gutter's answers are told apart by their request, and only the latest counts
      if (message.requestId.startsWith("gitbase:")) {
        if (state.gitBaseline?.requestId !== message.requestId) return state;
        return { ...state, gitBaseline: { ...state.gitBaseline, text: message.before } };
      }
      return { ...state, gitDiff: { path: message.path, before: message.before, after: message.after } };
    case "git_log":
      // The menu closed since we asked: nobody is waiting for this map.
      if (state.gitLog === null) return state;
      return { ...state, gitLog: { ...state.gitLog, repo: message.repo, entries: message.entries, error: null } };
    case "git_show":
      return { ...state, gitShow: { sha: message.sha, patch: message.patch, truncated: message.truncated } };
    case "git_file_log":
      // The pane may have closed, or moved to another file, since we asked
      if (state.gitFileHistory?.requestId !== message.requestId) return state;
      return { ...state, gitFileHistory: { ...state.gitFileHistory, status: "loaded", entries: message.entries } };
    case "git_file_diff":
      // Drop a reply the selection has already moved past
      if (state.gitFileDiff === null || !samePair(state.gitFileDiff, message)) return state;
      return {
        ...state,
        gitFileDiff: { ...state.gitFileDiff, status: "loaded", beforeText: message.beforeText, afterText: message.afterText },
      };
    case "git_error":
      // A file HEAD cannot be compared with (binary, too large) simply has no gutter
      if (message.requestId.startsWith("gitbase:")) {
        return state.gitBaseline?.requestId === message.requestId ? { ...state, gitBaseline: null } : state;
      }
      // Diff failures belong in the viewer's diff pane (the error banner renders
      // under the full-pane overlay where nobody can see it)
      if (message.requestId.startsWith("gitdiff:")) {
        return { ...state, gitDiff: state.openFile ? { path: state.openFile.path, error: message.message } : null };
      }
      // Same reasoning for the history pane: its failures belong inside it
      if (message.requestId === state.gitFileHistory?.requestId) {
        return { ...state, gitFileHistory: { ...state.gitFileHistory, status: "error", error: message.message } };
      }
      if (message.requestId === state.gitFileDiff?.requestId) {
        return { ...state, gitFileDiff: { ...state.gitFileDiff, status: "error", error: message.message } };
      }
      // The commit map's failures belong in its menu. One for an older request, or for a
      // menu closed since, is nobody's: the conversation never asked for it.
      if (message.requestId.startsWith("gitlog:")) {
        if (message.requestId !== state.gitLog?.requestId) return state;
        return { ...state, gitLog: { ...state.gitLog, entries: null, error: message.message } };
      }
      return { ...state, errors: [...state.errors, `git: ${message.message}`] };
    // Answered on another page, timed out, or withdrawn: nothing here could answer it any more.
    case "extension_ui_settled":
      return withoutDialog(state, message.id);
    case "extension_ui_request":
      switch (message.method) {
        case "select":
        case "confirm":
        case "input":
        case "editor":
          return { ...state, dialogQueue: [...state.dialogQueue, message] };
        case "notify":
          return {
            ...state,
            notifications: [
              ...state.notifications,
              { id: message.id, message: message.message, notifyType: message.notifyType },
            ],
          };
        case "setStatus": {
          const statuses = { ...state.statuses };
          if (message.statusText === undefined) delete statuses[message.statusKey];
          else statuses[message.statusKey] = message.statusText;
          return { ...state, statuses };
        }
        case "setWidget": {
          const widgets = { ...state.widgets };
          if (message.widgetLines === undefined) delete widgets[message.widgetKey];
          else widgets[message.widgetKey] = { lines: message.widgetLines, placement: message.widgetPlacement ?? "aboveEditor" };
          return { ...state, widgets };
        }
        case "setTitle":
          return { ...state, extensionTitle: message.title };
        case "set_editor_text":
          return { ...state, editorPrefill: { text: message.text, nonce: state.editorPrefill ? state.editorPrefill.nonce + 1 : 1 } };
        default:
          return state;
      }
    default:
      return state;
  }
}

/** `serverUrl.replace(/^http/, "ws") + "/ws"`, or same-origin `/ws` when unset. */
function wsUrlFor(serverUrl: string, token: string | null, workspace?: string, resume?: string): string {
  const base = serverUrl
    ? `${serverUrl.replace(/^http/, "ws")}/ws`
    : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  // Browsers cannot set headers on WebSockets — the token rides a query parameter,
  // and so does the project an embedding host binds its widget to. A root the
  // server does not have open falls back to the default there rather than
  // failing: a project closed server-side should leave a working widget, not a
  // dead socket.
  const query = new URLSearchParams();
  if (token) query.set("token", token);
  if (workspace) query.set("workspace", workspace);
  if (resume) query.set("resume", resume);
  const search = query.toString();
  return search ? `${base}?${search}` : base;
}

/**
 * How long an upload may go unanswered before the composer gives up on it.
 * Generous: a 25 MB file over a slow link is a real case, and a false timeout
 * costs the user the attachment.
 */
const UPLOAD_TIMEOUT_MS = 120_000;
/** A read or write for `fileIo` that has had no answer by then has none coming. */
const FILE_IO_TIMEOUT_MS = 30_000;

/**
 * How long a request for older transcript may go unanswered.
 *
 * Shorter than an upload: the server reads a file it already has open and answers
 * without a model or a network hop. Past this the control offers a retry rather than
 * sitting on "loading…" for the rest of the session.
 */
const HISTORY_TIMEOUT_MS = 20_000;

/**
 * How long the Outcome drawer waits for an answer before saying so.
 *
 * Comfortably above what composing costs — a git status per repository, each
 * bounded at 10s server-side — because a false timeout on a large workspace
 * would replace a slow panel with a wrong one. It is a backstop for a backend
 * that has stopped answering, not a performance budget.
 */
const OUTCOME_TIMEOUT_MS = 45_000;

/** WS close code the server sends for a bad/missing token (see WS_CLOSE_UNAUTHORIZED server-side). */
const WS_CLOSE_UNAUTHORIZED = 4401;

/**
 * `serverUrl` is the pi-outpost backend's origin (e.g. "https://api.example.com"),
 * used by the embeddable widget (`embed/src/mount.tsx`) whose page isn't served by
 * that backend. Defaults to "" — same-origin, the standalone app's behavior.
 *
 * `explicitToken` (embed hosts) wins over the ?token=/localStorage flow.
 *
 * `embedded` disables URL capture: the host page's ?token= parameter and
 * history belong to the host app, the widget must not consume or rewrite them.
 */
/** A second reveal of the same path within this long is the tail of a double-click. */
const REVEAL_REPEAT_MS = 1000;

export function useAgent(serverUrl = "", explicitToken?: string, embedded = false, workspaceRoot?: string) {
  const [state, dispatch] = useReducer(reduceWithTabs, initialState);
  const socketRef = useRef<WebSocket | null>(null);
  // Bumped when the user submits a token on the TokenGate — re-runs the connect effect
  const [authNonce, setAuthNonce] = useState(0);
  const tokenRef = useRef<string | null>(null);
  /** A typed pairing code is being exchanged: pressing Connect again must not spend another attempt. */
  const pairingRef = useRef(false);
  /** Keep a token and connect with it. */
  const adoptToken = useCallback((token: string) => {
    storeToken(token);
    tokenRef.current = token;
    dispatch({ type: "auth_retrying" });
    setAuthNonce((n) => n + 1);
  }, []);
  // A code scanned into a tab already open changes the fragment without loading the page again.
  useEffect(() => {
    if (embedded) return;
    const onHash = () => {
      if (capturePairingLink()) setAuthNonce((n) => n + 1);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [embedded]);
  /**
   * The last reveal asked for, and when. A double-click on the control is one intention,
   * but the round trip is fast enough that the second press lands after the first has
   * been answered — and Explorer opens a window per request.
   */
  const lastReveal = useRef<{ path: string; at: number } | null>(null);
  if (authNonce === 0 && tokenRef.current === null) {
    tokenRef.current = explicitToken ?? (embedded ? storedToken() : bootstrapToken());
  }
  // Mirrors of state read from inside the stable onmessage closure below (which
  // must not be recreated per-render, so it can't close over fresh `state`).
  const fileTreeRef = useRef(state.fileTree);
  const openFileRef = useRef(state.openFile);
  useEffect(() => {
    fileTreeRef.current = state.fileTree;
  }, [state.fileTree]);
  useEffect(() => {
    openFileRef.current = state.openFile;
  }, [state.openFile]);
  const gitDiffPathRef = useRef<string | null>(null);
  useEffect(() => {
    gitDiffPathRef.current = state.gitDiff?.path ?? null;
  }, [state.gitDiff]);
  // An upload is the one file-browser request whose caller needs an answer rather
  // than a state update: the composer cannot attach a path it has not been told.
  // Waiters live outside the reducer for that reason, keyed by the same requestId
  // correlation every other file-browser request uses.
  const uploadWaitersRef = useRef(new Map<string, { resolve: (path: string) => void; reject: (error: UploadError) => void }>());
  /** `fileIo` reads and writes awaiting their answer — see `fileIo.ts` for why not the reducer. */
  const fileIoWaitersRef = useRef(new Map<string, { resolve: (answer: unknown) => void; reject: (error: FileIoError) => void }>());
  /** What extension apps' pages asked for and are waiting on, and those listening for pushed data. */
  const appWaitersRef = useRef(new Map<string, { resolve: (answer: unknown) => void; reject: (error: Error) => void }>());
  const appListenersRef = useRef(new Set<{ id: string; toolCallId: string; listener: (data: Record<string, unknown>) => void }>());
  /** `fileIo.onChanged` listeners, by path. */
  const fileListenersRef = useRef(new Map<string, Set<() => void>>());
  /**
   * Requests for older transcript, awaiting their answer.
   *
   * Promises rather than reducer state because two callers want the same request: the
   * reader's control, which prepends what comes back, and the export, which walks the
   * whole history without putting any of it on screen.
   */
  const historyWaitersRef = useRef(
    new Map<string, { resolve: (window: { items: ChatItem[]; remaining: number }) => void; reject: (error: Error) => void }>(),
  );
  const sessionIdRef = useRef(state.sessionId);
  useEffect(() => {
    sessionIdRef.current = state.sessionId;
  }, [state.sessionId]);
  /**
   * A request for older transcript is in flight.
   *
   * Separate from the `loading` flag in state, and set before the request is sent: the
   * state mirror is written by an effect, so three activations in one tick would all
   * read `loading: false` and all ask. A latch closes in the same tick as the click.
   */
  const historyLoadingRef = useRef(false);
  const olderHistoryRef = useRef(state.olderHistory);
  useEffect(() => {
    olderHistoryRef.current = state.olderHistory;
  }, [state.olderHistory]);
  const writableRootRef = useRef(state.writableRoot);
  useEffect(() => {
    writableRootRef.current = state.writableRoot;
  }, [state.writableRoot]);
  // Set once the browser root has been asked for at all (the sidebar's first
  // open, or a manual refresh). From then on the connection-driven effect below
  // keeps the root listed across reconnects and snapshots — see its comment.
  const rootListingRequestedRef = useRef(false);
  const terminalListenersRef = useRef(new Map<string, TerminalListeners>());
  const browserFramesRef = useRef(new BrowserFrames());
  const terminalRequestsRef = useRef(new Map<string, {
    message: Extract<ClientMessage, { type: "terminal_open" }>;
    socket: WebSocket | null;
  }>());
  const boundKey = state.workspace ? workspaceKey(state.workspace) : null;
  // The workspace the server last bound this client to. A dropped connection goes back to it: the
  // default project's instead, and this one's questions would find nobody to ask (#628).
  const resumeRef = useRef<string | undefined>(undefined);
  const resumeTargetRef = useRef<string | undefined>(undefined);
  // A file read can finish after a workspace switch was requested or acknowledged.
  // Old tree callbacks must not send their bytes on the newly bound socket.
  const uploadScopeRef = useRef({
    key: boundKey,
    root: state.sandbox?.projectRoot ?? state.sandbox?.root,
    writableRoot: state.writableRoot,
  });
  const uploadGenerationRef = useRef(0);
  const uploadGeneration = uploadGenerationRef.current;

  const outcomeIdentityRef = useRef({ workspaceRoot: boundKey, sessionId: state.sessionId });
  useEffect(() => {
    outcomeIdentityRef.current = { workspaceRoot: boundKey, sessionId: state.sessionId };
  }, [boundKey, state.sessionId]);

  const sendMessage = useCallback((message: ClientMessage) => {
    if (["switch_workspace", "open_project", "close_project", "open_side_session"].includes(message.type)) uploadGenerationRef.current++;

    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }, []);

  /** Extension apps (`ExtensionAppFrame`): stable, so a re-render never reopens a page. */
  const extensionApps = useMemo(() => {
    const ask = (message: { type: "extension_app_open"; id: string } | { type: "extension_app_call"; id: string; toolCallId: string; name: string; args: Record<string, unknown> }) =>
      new Promise<unknown>((resolve, reject) => {
        if (socketRef.current?.readyState !== WebSocket.OPEN) return reject(new Error("Not connected"));
        const requestId = `app:${randomId()}`;
        appWaitersRef.current.set(requestId, { resolve, reject });
        sendMessage({ ...message, requestId });
      });
    return {
      open: (id: string) => ask({ type: "extension_app_open", id }) as Promise<string>,
      call: (id: string, toolCallId: string, name: string, args: Record<string, unknown>) => ask({ type: "extension_app_call", id, toolCallId, name, args }),
      onData: (id: string, toolCallId: string, listener: (data: Record<string, unknown>) => void) => {
        const entry = { id, toolCallId, listener };
        appListenersRef.current.add(entry);
        return () => void appListenersRef.current.delete(entry);
      },
    };
  }, [sendMessage]);

  const watchSubAgent = useCallback((id: string | null) => sendMessage({ type: "watch_sub_agent", id }), [sendMessage]);
  const stopSubAgent = useCallback((id: string) => sendMessage({ type: "stop_sub_agent", id }), [sendMessage]);

  const outcomeActiveRef = useRef(false);
  const outcomeInFlightRef = useRef<string | null>(null);
  const outcomeQueuedRef = useRef(false);
  const outcomeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestOutcomeRef = useRef<() => void>(() => {});
  /**
   * Nothing outstanding any more — whatever the reason. One request is allowed at
   * a time, so this is also what re-arms Refresh: while a request counts as
   * outstanding the button is a no-op.
   */
  const settleOutcome = useCallback(() => {
    outcomeInFlightRef.current = null;
    if (outcomeTimerRef.current !== null) {
      clearTimeout(outcomeTimerRef.current);
      outcomeTimerRef.current = null;
    }
  }, []);
  const requestOutcome = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (outcomeInFlightRef.current !== null) {
      outcomeQueuedRef.current = true;
      return;
    }
    const requestId = `outcome:${randomId()}`;
    outcomeInFlightRef.current = requestId;
    const identity = outcomeIdentityRef.current;
    dispatch({ type: "outcome_started", requestId, ...identity });
    sendMessage({ type: "get_outcome", requestId });
    // The server answers every request, success or failure — but it can only do
    // that while it is answering at all. A wedged or paused backend leaves a
    // socket that is still OPEN and silent, and without this the drawer would sit
    // on "Loading Outcome…" with Refresh disarmed until the connection dropped.
    // Say so instead, and let the button work.
    outcomeTimerRef.current = setTimeout(() => {
      if (outcomeInFlightRef.current !== requestId) return;
      settleOutcome();
      outcomeQueuedRef.current = false;
      dispatch({ type: "outcome_failed", requestId, message: "The Outcome took too long to answer — try again." });
    }, OUTCOME_TIMEOUT_MS);
  }, [sendMessage, settleOutcome]);
  requestOutcomeRef.current = requestOutcome;
  const invalidateOutcome = useCallback(() => {
    if (outcomeActiveRef.current) requestOutcomeRef.current();
  }, []);
  const setOutcomeActive = useCallback((active: boolean) => {
    outcomeActiveRef.current = active;
    if (active) requestOutcome();
    else outcomeQueuedRef.current = false;
  }, [requestOutcome]);

  const requestDirectory = useCallback(
    (path: string, preserveEntries = false) => {
      if (path === "") rootListingRequestedRef.current = true;
      const requestId = `dir:${randomId()}`;
      dispatch({ type: "dir_list_started", path, requestId, preserveEntries });
      sendMessage({ type: "list_directory", path, requestId });
    },
    [sendMessage],
  );

  // Git status refetches are event-driven (connect, file_changed, agent_end) and can
  // burst — coalesce to one in flight with a single trailing rerun. Coalescing is per
  // scope: a workspace holding thirty repositories would otherwise let one project's
  // refresh swallow another's, and they are answers to different questions.
  const gitAvailableRef = useRef(false);
  /**
   * The log of the open history menu, so a commit made elsewhere redraws it; null once
   * the menu closes. Kept past its closing, it had a closed menu asking again on every
   * change to the repository's git directory, and a failure of that request nobody was
   * waiting for reached the conversation as a red line.
   */
  const gitLogAskedRef = useRef<{ repo: string; limit?: number } | null>(null);
  const askGitLog = useCallback(
    (repo: string, limit?: number) => {
      const requestId = `gitlog:${randomId()}`;
      dispatch({ type: "git_log_started", repo, requestId });
      sendMessage({ type: "git_log", repo, ...(limit ? { limit } : {}), requestId });
    },
    [sendMessage],
  );
  /** The repository list as of the last status, for attributing a changed path. */
  const gitReposRef = useRef<GitRepoStatus[]>([]);
  /**
   * The version of the status held, named when asking again. Read through an effect,
   * so it can lag the state by a render: a lagging version is one the server did not
   * last send, which it answers in full - slower, never wrong.
   */
  const gitVersionRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    gitReposRef.current = state.gitStatus?.repos ?? [];
    gitVersionRef.current = state.gitStatus?.version;
  }, [state.gitStatus]);
  const gitStatusInFlight = useRef(new Set<string>());
  const gitStatusQueued = useRef(new Set<string>());
  /** requestId → scope, so an error (which carries no repo) settles the right one. */
  const gitStatusScopes = useRef(new Map<string, string>());
  const refreshGitStatus = useCallback(
    (repo?: string) => {
      if (!gitAvailableRef.current) return;
      const scope = repo ?? "";
      if (gitStatusInFlight.current.has(scope)) {
        gitStatusQueued.current.add(scope);
        return;
      }
      gitStatusInFlight.current.add(scope);
      const requestId = `git:${randomId()}`;
      gitStatusScopes.current.set(requestId, scope);
      const base = gitVersionRef.current;
      sendMessage({ type: "git_status", ...(repo === undefined ? {} : { repo }), ...(base === undefined ? {} : { base }), requestId });
    },
    [sendMessage],
  );
  // A change answer was dropped for want of its base: what is held can no longer be
  // brought up to date by differences, so ask for everything.
  useEffect(() => {
    if (state.gitStatusResync === 0) return;
    gitVersionRef.current = undefined;
    refreshGitStatus();
  }, [state.gitStatusResync, refreshGitStatus]);
  const gitStatusSettled = useCallback(
    (requestId: string) => {
      const scope = gitStatusScopes.current.get(requestId) ?? "";
      gitStatusScopes.current.delete(requestId);
      gitStatusInFlight.current.delete(scope);
      if (gitStatusQueued.current.delete(scope)) refreshGitStatus(scope === "" ? undefined : scope);
    },
    [refreshGitStatus],
  );

  /**
   * Re-list a directory — but only one the tree is actually holding.
   *
   * The server watches every directory that was ever listed, including ones the
   * user has since collapsed. A directory nothing displays has nothing to
   * refresh, so this is where that is decided rather than on the wire.
   */
  const relistDirectory = useCallback(
    (path: string) => {
      const held = fileTreeRef.current[path];
      if (held === undefined) return;
      // Only announce loading when there is nothing to keep showing. Blanking a
      // directory that already has entries unmounts its rows, and a row's
      // expanded state is the row's own — so re-listing the root would silently
      // collapse every branch under it and throw away where the user was. The
      // old entries stay on screen until the new ones land; the listing replaces
      // them wholesale either way.
      requestDirectory(path, true);
    },
    [requestDirectory],
  );

  /**
   * Re-list everything the tree is holding, in one action.
   *
   * The manual counterpart to directory watching, and deliberately not
   * conditional on it: `fs.watch` is best-effort by contract, and a filesystem
   * that emits no events — a network mount, a spent inotify budget, watching
   * turned off — is indistinguishable from a workspace that did not change.
   *
   * The browser root is re-listed unconditionally, not through `relistDirectory`:
   * a tree that came up empty — a reconnect delivered a fresh `hello`, which
   * clears `fileTree`, before the sidebar could re-request the root — holds no
   * keys to iterate, and this button is exactly where someone reaches for a way
   * out of an empty tree. Everything else still goes through `relistDirectory`,
   * which skips directories nothing is showing.
   */
  const refreshFileTree = useCallback(() => {
    requestDirectory("", true);
    for (const path of Object.keys(fileTreeRef.current)) {
      if (path !== "") relistDirectory(path);
    }
  }, [relistDirectory, requestDirectory]);

  /**
   * Keep the file-browser root listed for as long as a connection needs it.
   *
   * The root used to be requested once, from the sidebar's mount effect. But
   * every WebSocket (re)connect answers with a `hello`, and `applySnapshot`
   * clears `fileTree` — so a drop while the sidebar was open left the tree
   * permanently empty, and the refresh button (which only re-lists what the tree
   * already holds) could not bring it back. A browser reload was the only way
   * out.
   *
   * Once the root has been asked for even once (`rootListingRequestedRef`), this
   * re-requests it on every (re)connect that comes back without it — first
   * connect, reconnect, `hello`, `workspace_switched`, `update_config_ack`, all
   * in one place. Kept lazy: a session whose Files panel is never opened still
   * lists nothing. `dir_list_started` then sets the entry to `"loading"`, so this
   * fires at most once per gap.
   */
  useEffect(() => {
    if (!state.connected || !rootListingRequestedRef.current) return;
    if (fileTreeRef.current[""] !== undefined) return;
    requestDirectory("");
  }, [state.connected, state.fileTree, requestDirectory]);

  /**
   * The same gap, for an Outcome drawer left open across a dropped connection:
   * the socket that owed it an answer is gone, the close handler cleared what was
   * in flight, and the snapshot that follows the reconnect clears the result. With
   * nobody asking again the panel sits on "Loading Outcome…" for as long as it
   * stays open. Asking on every (re)connect also refreshes what the gap may have
   * changed, which is the truthful thing to render anyway.
   */
  useEffect(() => {
    if (!state.connected || !outcomeActiveRef.current) return;
    if (outcomeInFlightRef.current !== null) return;
    requestOutcomeRef.current();
  }, [state.connected]);

  /**
   * HEAD's text of the open file, for the editor's git gutter: asked when a file whose
   * status says it differs from HEAD is open, and again each time the status is
   * re-read, since a commit moves HEAD. A clean or untracked file has no gutter.
   */
  const openFilePath = state.openFile?.path ?? null;
  const openFileGitState = openFilePath === null ? undefined : state.gitStatus?.files[openFilePath];
  const hasBaseline = state.gitBaseline !== null;
  useEffect(() => {
    const compared = openFileGitState === "modified" || openFileGitState === "added" || openFileGitState === "conflicted";
    if (!state.connected || openFilePath === null || !compared) {
      if (hasBaseline) dispatch({ type: "git_baseline_cleared" });
      return;
    }
    const requestId = `gitbase:${randomId()}`;
    dispatch({ type: "git_baseline_started", path: openFilePath, requestId });
    sendMessage({ type: "git_diff", path: openFilePath, requestId });
    // `hasBaseline` only decides whether there is anything to clear.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.connected, openFilePath, openFileGitState, state.gitStatus, sendMessage]);

  // Branding is pure config (no session dependency) and served as soon as the process
  // starts — fetch it directly instead of waiting on the WS "hello", which only arrives
  // once the (slower) AgentSession runtime is ready.
  useEffect(() => {
    let cancelled = false;
    fetch(`${serverUrl}/branding`, {
      headers: tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}` } : {},
    })
      .then((res) => (res.ok ? (res.json() as Promise<Branding>) : null))
      .then((branding) => {
        if (!cancelled) dispatch(branding ? { type: "branding_loaded", branding } : { type: "branding_settled" });
      })
      .catch(() => {
        if (!cancelled) dispatch({ type: "branding_settled" });
      });
    return () => {
      cancelled = true;
    };
  }, [serverUrl, authNonce]);

  useEffect(() => {
    let retryTimer: number | undefined;
    let disposed = false;
    // Another server, or another project asked for by the embedding page: not the one to go back to.
    const target = JSON.stringify([serverUrl, workspaceRoot]);
    if (resumeTargetRef.current !== target) resumeRef.current = undefined;
    resumeTargetRef.current = target;

    function connect() {
      const socket = new WebSocket(wsUrlFor(serverUrl, tokenRef.current, workspaceRoot, resumeRef.current));
      socketRef.current = socket;

      socket.onopen = () => {
        if (socketRef.current !== socket) return;
        dispatch({ type: "connected" });
      };
      socket.onmessage = (event) => {
        if (socketRef.current !== socket) return;
        let message: ServerMessage;
        try {
          message = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return; // ignore malformed frames
        }
        if (message.type === "hello") {
          for (const request of terminalRequestsRef.current.values()) {
            if (request.socket === socket) continue;
            for (const listener of terminalListenersRef.current.get(request.message.terminalId)?.onData ?? []) {
              listener("\r\n[Connection restored; starting a new terminal session.]\r\n");
            }
            request.socket = socket;
            socket.send(JSON.stringify(request.message));
          }
        }
        // Beside the state: a picture must not draw the conversation again.
        if (message.type === "browser_frame") {
          browserFramesRef.current.set(message.data);
          return;
        }
        if (message.type === "browser_view" && message.view === null) browserFramesRef.current.set(null);
        // A snapshot says what is open in the session it shows: nothing, when it names no page.
        if (SNAPSHOTS.has(message.type)) browserFramesRef.current.set((message as SessionSnapshot).browser?.frame ?? null);
        if (message.type === "terminal_data") {
          const listeners = terminalListenersRef.current.get(message.terminalId);
          if (listeners) {
            for (const listener of listeners.onData) listener(message.data);
          }
          return;
        }
        if (message.type === "terminal_cwd") {
          const request = terminalRequestsRef.current.get(message.terminalId);
          if (request) request.message.cwd = message.cwd;
          const listeners = terminalListenersRef.current.get(message.terminalId);
          if (listeners) {
            for (const listener of listeners.onCwd) listener(message.cwd);
          }
          return;
        }
        if (message.type === "terminal_exit") {
          terminalRequestsRef.current.delete(message.terminalId);
          const listeners = terminalListenersRef.current.get(message.terminalId);
          if (listeners) {
            for (const listener of listeners.onExit) listener(message.exitCode);
          }
          return;
        }
        if (message.type === "terminal_error") {
          terminalRequestsRef.current.delete(message.terminalId);
          const listeners = terminalListenersRef.current.get(message.terminalId);
          if (listeners) {
            for (const listener of listeners.onError) listener(message.message);
          }
          return;
        }
        if (message.type === "history_items") {
          const waiter = historyWaitersRef.current.get(message.requestId);
          if (waiter) {
            historyWaitersRef.current.delete(message.requestId);
            waiter.resolve({ items: message.items, remaining: message.remaining });
          }
          return;
        }
        if (message.type === "history_unavailable") {
          const waiter = historyWaitersRef.current.get(message.requestId);
          if (waiter) {
            historyWaitersRef.current.delete(message.requestId);
            waiter.reject(new HistoryError(message.reason, message.kind));
          }
          return;
        }
        if (message.type === "extension_app_page" || message.type === "extension_app_result") {
          const waiter = appWaitersRef.current.get(message.requestId);
          appWaitersRef.current.delete(message.requestId);
          if (message.error !== undefined) waiter?.reject(new Error(message.error));
          else waiter?.resolve(message.type === "extension_app_page" ? (message.html ?? "") : message.result);
          return;
        }
        if (message.type === "extension_app_data") {
          for (const entry of [...appListenersRef.current]) {
            if (entry.id === message.id && (message.toolCallId === undefined || message.toolCallId === entry.toolCallId)) entry.listener(message.data);
          }
          return;
        }
        // A fileIo request is answered to its caller and nowhere else: it is not the open file
        if ((message.type === "file_content" || message.type === "file_written" || message.type === "arrangement_saved" || message.type === "file_browser_error") && fileIoWaitersRef.current.has(message.requestId)) {
          const waiter = fileIoWaitersRef.current.get(message.requestId)!;
          fileIoWaitersRef.current.delete(message.requestId);
          if (message.type === "file_browser_error") waiter.reject(new FileIoError(message.message, message.reason));
          else if (message.type === "file_content") waiter.resolve({ content: message.content, mtimeMs: message.mtimeMs });
          else if (message.type === "arrangement_saved") waiter.resolve({ path: message.path });
          else waiter.resolve({ mtimeMs: message.mtimeMs });
          return;
        }
        if (message.type === "file_versions" || message.type === "file_version_text") {
          const waiter = fileIoWaitersRef.current.get(message.requestId);
          fileIoWaitersRef.current.delete(message.requestId);
          waiter?.resolve(message);
          return;
        }
        if (message.type === "file_search_results" && fileIoWaitersRef.current.has(message.requestId)) {
          const waiter = fileIoWaitersRef.current.get(message.requestId)!;
          fileIoWaitersRef.current.delete(message.requestId);
          waiter.resolve({ results: message.results });
          return;
        }
        if (message.type === "hello" || message.type === "workspace_switched" || message.type === "workspace_starting" || message.type === "session_replaced" || message.type === "update_config_ack") {
          const nextScope = {
            key: message.workspace ? workspaceKey(message.workspace) : null,
            root: message.sandbox?.projectRoot ?? message.sandbox?.root,
            writableRoot: message.writableRoot,
          };
          const previous = uploadScopeRef.current;
          if (message.type === "hello" || previous.key !== nextScope.key || previous.root !== nextScope.root || previous.writableRoot !== nextScope.writableRoot) uploadGenerationRef.current++;
          uploadScopeRef.current = nextScope;
          if (nextScope.key !== null) resumeRef.current = nextScope.key;
          writableRootRef.current = message.writableRoot;
        }
        if (message.type === "file_uploaded") {
          const waiter = uploadWaitersRef.current.get(message.requestId);
          if (waiter) {
            uploadWaitersRef.current.delete(message.requestId);
            waiter.resolve(message.path);
          }
          return;
        }
        if (message.type === "file_browser_error" && uploadWaitersRef.current.has(message.requestId)) {
          const waiter = uploadWaitersRef.current.get(message.requestId)!;
          uploadWaitersRef.current.delete(message.requestId);
          waiter.reject(new UploadError(message.message, message.reason));
          return;
        }
        if (message.type === "file_changed") {
          invalidateOutcome();
          for (const listener of fileListenersRef.current.get(message.path) ?? []) listener();
          relistDirectory(parentDirectory(message.path));
          const openFile = openFileRef.current;
          if (openFile?.status === "loaded" && openFile.path === message.path) {
            const requestId = `file:${randomId()}`;
            dispatch({ type: "file_read_started", path: message.path, requestId, preserveContent: true });
            sendMessage({ type: "read_file", path: message.path, requestId });
          }
          // An open "± diff" pane for this file would silently go stale otherwise
          if (gitDiffPathRef.current === message.path) {
            sendMessage({ type: "git_diff", path: message.path, requestId: `gitdiff:${randomId()}` });
          }
          // One file moved: only its repository has anything new to say. Re-reading
          // thirty of them to learn that is thirty processes for one fact.
          refreshGitStatus(repoForPath(gitReposRef.current, message.path)?.repo);
          return;
        }
        if (message.type === "directory_changed") {
          invalidateOutcome();
          // The watcher names the directory: a file in it may be what was removed or replaced
          for (const [path, listeners] of fileListenersRef.current) {
            if (parentDirectory(path) === message.path) for (const listener of listeners) listener();
          }
          relistDirectory(message.path);
          // The watcher reports the directory, not the entry, so anything living
          // in it may be what moved. Re-reading the open file is one read and
          // cannot lose work: the editor's draft is its own state, and a file
          // that changed underneath an edit already surfaces as a save conflict.
          const openFile = openFileRef.current;
          if (openFile !== null && parentDirectory(openFile.path) === message.path) {
            if (isImageFile(openFile.path) || isPdfFile(openFile.path)) {
              dispatch({ type: "raw_preview_changed", path: openFile.path });
            } else if (openFile.status === "loaded") {
              const requestId = `file:${randomId()}`;
              dispatch({ type: "file_read_started", path: openFile.path, requestId, preserveContent: true });
              sendMessage({ type: "read_file", path: openFile.path, requestId });
            }
          }
          const gitDiffPath = gitDiffPathRef.current;
          if (gitDiffPath !== null && parentDirectory(gitDiffPath) === message.path) {
            sendMessage({ type: "git_diff", path: gitDiffPath, requestId: `gitdiff:${randomId()}` });
          }
          refreshGitStatus();
          return;
        }
        // A project switch rebinds this socket without a hello, so its snapshot is the
        // only word on whether the new project has a repository
        if (
          message.type === "hello" ||
          message.type === "session_replaced" ||
          message.type === "workspace_switched" ||
          message.type === "workspace_starting"
        ) {
          gitAvailableRef.current = message.gitAvailable === true;
          if (message.type !== "session_replaced") refreshGitStatus();
        }
        // Bash commands can change git state without any file_changed broadcast — the user's own
        // `!` commands as much as the agent's.
        if (message.type === "agent_end" || message.type === "user_bash_end") {
          refreshGitStatus();
          invalidateOutcome();
        }
        if (message.type === "git_repositories_changed") {
          invalidateOutcome();
          // The gate this ref holds is why the message exists: a client told at
          // connect that there was no repository here would otherwise never ask again
          gitAvailableRef.current = message.available;
          if (message.available) refreshGitStatus();
        }
        // A commit, checkout or reset made anywhere: only the git directory moved, which
        // no listed directory reports, so the server watches it and says which repository
        if (message.type === "git_changed") {
          invalidateOutcome();
          refreshGitStatus(message.repo === "" ? undefined : message.repo);
          // The history menu stays open while the user works, so its map must move too
          const asked = gitLogAskedRef.current;
          if (asked !== null && asked.repo === message.repo) askGitLog(asked.repo, asked.limit);
        }
        if (message.type === "git_status") {
          // The version the reducer is about to hold, known now: settling below may send
          // the queued request at once, before the state - and the effect copying its
          // version - catch up. A stale version there would cost a full sweep per burst.
          if (message.base === undefined || message.base === gitVersionRef.current) gitVersionRef.current = message.version;
        }
        if (message.type === "git_status" || (message.type === "git_error" && message.requestId.startsWith("git:"))) {
          gitStatusSettled(message.requestId);
        }
        if (message.type === "work_plan_changed") invalidateOutcome();
        if (
          (message.type === "workspace_outcome" || message.type === "workspace_outcome_error") &&
          outcomeInFlightRef.current === message.requestId
        ) {
          settleOutcome();
          if (outcomeQueuedRef.current) {
            outcomeQueuedRef.current = false;
            queueMicrotask(() => requestOutcomeRef.current());
          }
        }
        // A snapshot discards the Outcome on screen (it belongs to the session or
        // project being left), so a request outstanding for that one is owed to
        // nobody. Forgetting it is the point: held, it blocks every later request
        // — including the drawer's own Refresh — while the answer it waits for
        // would be discarded on arrival anyway.
        if (
          message.type === "hello" ||
          message.type === "session_replaced" ||
          message.type === "workspace_switched" ||
          message.type === "workspace_starting" ||
          message.type === "update_config_ack"
        ) {
          settleOutcome();
          outcomeQueuedRef.current = false;
          // Asking again is the drawer's own effect, which fires when the session
          // or project it shows changes. A snapshot that changes neither — a
          // settings save — leaves nobody to ask, and an open drawer would render
          // its loading state until the user hit Refresh. Cover exactly that gap:
          // the identity ref still holds what was on screen a moment ago.
          const identity = outcomeIdentityRef.current;
          const sameSession = message.sessionId === identity.sessionId;
          const sameWorkspace = (message.workspace ? workspaceKey(message.workspace) : null) === identity.workspaceRoot;
          if (outcomeActiveRef.current && sameSession && sameWorkspace) {
            queueMicrotask(() => requestOutcomeRef.current());
          }
        }
        if (message.type === "file_operation_result" || message.type === "file_batch_result") {
          // `file_changed` notifications follow the acknowledgement immediately.
          // Keep the event-handler ref in step before React's next effect so an
          // old-path notification cannot reread a file that was renamed/deleted —
          // or that sat in a folder that was.
          const moves: [string, string | null][] =
            message.type === "file_batch_result" && message.operation === "restore_deleted"
              ? []
              : message.type === "file_batch_result"
              ? message.done.map((entry) => [entry.path, message.operation === "delete_file" ? null : entry.resultPath])
              : message.operation === "delete_file"
                ? [[message.path, null]]
                : message.operation === "rename_file" || message.operation === "move_file"
                  ? [[message.previousPath ?? message.path, message.path]]
                  : [];
          const openFile = openFileRef.current;
          for (const [from, to] of openFile ? moves : []) {
            const next = followPath(openFile!.path, from, to);
            if (next === undefined) continue;
            openFileRef.current = next === null ? null : { ...openFile!, path: next };
            break;
          }
        }
        dispatch({ type: "server", message });
        // A replaced session may have a different sandbox root — reload the root listing
        if (message.type === "session_replaced") {
          requestDirectory("");
        }
      };
      socket.onclose = (event) => {
        // Superseded sockets must not flip the indicator (StrictMode remount, reconnect races)
        if (socketRef.current !== socket) return;
        uploadGenerationRef.current++;
        // An in-flight git_status will never be answered on this socket — clear the
        // coalescing flags or the branch chip/badges freeze until a page reload
        gitStatusInFlight.current.clear();
        gitStatusQueued.current.clear();
        gitStatusScopes.current.clear();
        settleOutcome();
        outcomeQueuedRef.current = false;
        // Same reasoning, but a stuck upload is worse than a stale badge: the
        // composer blocks submission while one is in flight, so an unanswered
        // promise would wedge the whole editor rather than one indicator.
        for (const waiter of uploadWaitersRef.current.values()) {
          waiter.reject(new UploadError("The connection dropped before the upload finished"));
        }
        uploadWaitersRef.current.clear();
        for (const waiter of appWaitersRef.current.values()) waiter.reject(new Error("The connection was lost"));
        appWaitersRef.current.clear();
        for (const waiter of fileIoWaitersRef.current.values()) {
          waiter.reject(new FileIoError("The connection dropped before the server answered"));
        }
        fileIoWaitersRef.current.clear();
        for (const waiter of historyWaitersRef.current.values()) {
          waiter.reject(new HistoryError("the connection dropped before the older messages arrived", "failed"));
        }
        historyWaitersRef.current.clear();
        if (event.code === WS_CLOSE_UNAUTHORIZED) {
          // Bad token: retrying is pointless — show the token screen instead
          dispatch({ type: "auth_required" });
          return;
        }
        dispatch({ type: "disconnected" });
        if (!disposed) retryTimer = window.setTimeout(connect, 1500);
      };
    }

    // Opened by scanning a pairing code: settle it first, then connect with what it gave.
    if (!embedded && capturePairingLink()) {
      void settlePairingLink(serverUrl, tokenRef.current).then((outcome) => {
        if (disposed) return;
        forgetPairingLink();
        if ("failed" in outcome) return dispatch({ type: "pairing_failed", message: outcome.failed });
        adoptToken(outcome.token);
      });
      return () => {
        disposed = true;
      };
    }

    connect();
    return () => {
      disposed = true;
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();
    };
  }, [sendMessage, serverUrl, refreshGitStatus, gitStatusSettled, relistDirectory, requestDirectory, invalidateOutcome, settleOutcome, authNonce, workspaceRoot, askGitLog]);

  /**
   * Ask the server for the items before the ones this client holds.
   *
   * A promise rather than reducer state because two callers want the same request: the
   * reader's control, which prepends what comes back, and the export, which walks the
   * whole history without putting any of it on screen.
   */
  const fetchOlderItems = useCallback(
    (have: number, count: number): Promise<HistoryWindow> => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        return Promise.reject(new HistoryError("not connected to the server", "failed"));
      }
      const requestId = `history:${randomId()}`;
      return new Promise<HistoryWindow>((resolve, reject) => {
        // A dropped socket rejects every waiter; this covers the answer that never
        // comes on a socket that stays up. Left unsettled, the control would sit on
        // "loading…" for the rest of the session — the shape of the git-menu defect
        // this project has already been bitten by.
        const timer = window.setTimeout(() => {
          if (!historyWaitersRef.current.delete(requestId)) return;
          reject(new HistoryError("the older messages did not arrive", "failed"));
        }, HISTORY_TIMEOUT_MS);
        const settle =
          <T,>(run: (value: T) => void) =>
          (value: T) => {
            clearTimeout(timer);
            run(value);
          };
        historyWaitersRef.current.set(requestId, { resolve: settle(resolve), reject: settle(reject) });
        sendMessage({ type: "history_before", sessionId: sessionIdRef.current, have, count, requestId });
      });
    },
    [sendMessage],
  );

  /** Load one chunk of older messages into the transcript, above what is there. */
  const loadOlderItems = useCallback(async (): Promise<void> => {
    const older = olderHistoryRef.current;
    // Not offered, already asking, or nothing left: all three are reasons to do nothing
    // rather than issue a request whose answer would be discarded.
    if (!older || older.loading || historyLoadingRef.current || older.remaining <= 0) return;
    historyLoadingRef.current = true;
    dispatch({ type: "history_load_started" });
    try {
      const window = await fetchOlderItems(older.have, HISTORY_CHUNK);
      dispatch({ type: "history_loaded", items: window.items, remaining: window.remaining });
    } catch (error) {
      // A session that moved under the request has already replaced the transcript:
      // there is nothing for the reader to retry, and nothing to tell them either.
      if (error instanceof HistoryError && error.kind === "stale") {
        dispatch({ type: "history_load_failed", message: "" });
        return;
      }
      dispatch({
        type: "history_load_failed",
        message: error instanceof Error ? error.message : "the older messages could not be loaded",
      });
    } finally {
      historyLoadingRef.current = false;
    }
  }, [fetchOlderItems]);

  // Stable: a diagram in a reply subscribes with it, and must not resubscribe per render
  const { fileIo, fileVersions } = useMemo<{ fileIo: FileIo; fileVersions: FileVersionsIo }>(() => {
    function ask<T>(prefix: string, message: (requestId: string) => ClientMessage): Promise<T> {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new FileIoError("not connected to the server"));
      const requestId = `${prefix}:${randomId()}`;
      return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (!fileIoWaitersRef.current.delete(requestId)) return;
          reject(new FileIoError("the server did not answer"));
        }, FILE_IO_TIMEOUT_MS);
        fileIoWaitersRef.current.set(requestId, {
          resolve: (answer) => { clearTimeout(timer); resolve(answer as T); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        sendMessage(message(requestId));
      });
    }
    const versions: FileVersionsIo = {
      list: (path) => ask("versions-list", (requestId) => ({ type: "list_file_versions", path, requestId })),
      compare: (path, id) => ask("versions-compare", (requestId) => ({ type: "compare_file_version", path, id, requestId })),
      restore: (path, id, expectedMtimeMs, force) =>
        ask("versions-restore", (requestId) => ({ type: "restore_file_version", path, id, expectedMtimeMs, ...(force ? { force } : {}), requestId })),
      erase: (path) => ask("versions-erase", (requestId) => ({ type: "erase_file_versions", path, requestId })),
    };
    const io: FileIo = {
      read: (path) => ask("fileio-read", (requestId) => ({ type: "read_file", path, requestId })),
      write: (path, content, expectedMtimeMs) => ask("fileio-write", (requestId) => ({ type: "write_file", path, content, expectedMtimeMs, requestId })),
      find: async (query) => (await ask<{ results: FileSearchEntry[] }>("fileio-find", (requestId) => ({ type: "search_files", query, requestId }))).results,
      keepArrangement: async (documentPath, content) =>
        (await ask<{ path: string }>("fileio-arrangement", (requestId) => ({ type: "save_arrangement", documentPath, content, requestId }))).path,
      onChanged: (path, listener) => {
        const listeners = fileListenersRef.current.get(path) ?? new Set<() => void>();
        listeners.add(listener);
        fileListenersRef.current.set(path, listeners);
        return () => {
          listeners.delete(listener);
          if (listeners.size === 0) fileListenersRef.current.delete(path);
        };
      },
    };
    return { fileIo: io, fileVersions: versions };
  }, [sendMessage]);

  /**
   * A copy over the websocket: the whole file as one base64 message. What a server
   * without `POST /files/upload` takes, up to 25 MB.
   */
  function uploadOverSocket(name: string, contentBase64: string, destinationDirectory: string, existingDirectory: boolean): Promise<string> {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new UploadError("not connected to the server"));
    }
    const requestId = `upload:${randomId()}`;
    return new Promise<string>((resolve, reject) => {
      // A dropped socket already rejects every waiter. This covers the other
      // shape: the socket stays up and the answer never comes. Without it the
      // promise never settles, the pending chip never clears, and submission
      // stays disabled — the composer is wedged until the page is reloaded,
      // which is a worse failure than the one the guard exists to prevent.
      const timer = window.setTimeout(() => {
        if (!uploadWaitersRef.current.delete(requestId)) return;
        reject(new UploadError("the upload timed out"));
      }, UPLOAD_TIMEOUT_MS);
      const settle = <T,>(run: (value: T) => void) => (value: T) => {
        clearTimeout(timer);
        run(value);
      };
      uploadWaitersRef.current.set(requestId, { resolve: settle(resolve), reject: settle(reject) });
      sendMessage({ type: "upload_file", destinationDirectory, name, contentBase64, requestId, ...(existingDirectory ? { existingDirectory: true, workspaceId: boundKey ?? undefined } : {}) });
    });
  }

  /**
   * A copy over HTTP: the file's own bytes, streamed by the browser and written to disk
   * by the server as they arrive — nothing held whole on either side, and the websocket
   * left free for the conversation meanwhile.
   *
   * The project is named, as for `/files/raw`: the file lands in the project this page
   * shows, whichever the server considers its default.
   */
  async function uploadOverHttp(name: string, file: Blob, destinationDirectory: string, existingDirectory: boolean): Promise<string> {
    const workspace = rawFileWorkspace(state.workspace);
    const query = new URLSearchParams({ name, directory: destinationDirectory, ...(workspace === undefined ? {} : { workspace }), ...(existingDirectory ? { existing: "1" } : {}) });
    const token = tokenRef.current;
    // No answer within the time a slow link needs for this size is a hung request, not a
    // slow one: the chip must clear. One minute per 64 MB, on top of the usual wait.
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS + Math.ceil(file.size / (64 * 1024 * 1024)) * 60_000);
    let response: Response;
    try {
      response = await fetch(`${serverUrl}/files/upload?${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: file,
        signal: controller.signal,
      });
    } catch {
      throw new UploadError(controller.signal.aborted ? "the upload timed out" : "not connected to the server");
    } finally {
      clearTimeout(timer);
    }
    const answer = (await response.json().catch(() => ({}))) as { path?: unknown; error?: unknown; message?: unknown };
    if (response.ok && typeof answer.path === "string") return answer.path;
    const reason = typeof answer.error === "string" ? (answer.error as FileBrowserErrorReason) : undefined;
    throw new UploadError(typeof answer.message === "string" ? answer.message : `the server answered ${response.status}`, reason);
  }

  return {
    state,
    /** Read, write and watch one file for a caller that is not the file viewer (a diagram in a reply). */
    fileIo,
    fileVersions,
    /** Keep the server-derived Outcome fresh only while its drawer is visible. */
    setOutcomeActive,
    refreshOutcome: requestOutcome,
    /** Have the server send a sub-agent's conversation and keep it up to date; `null` to stop. */
    watchSubAgent,
    stopSubAgent,
    /** Current auth token (null when none) — for building /files/raw image URLs. */
    authToken: tokenRef.current,
    /**
     * Bind this client to another open project.
     *
     * The conversation fades rather than emptying while the answer is in flight —
     * a blank pane makes a switch read as a page reload. The open file, scroll
     * position and diff pane are deliberately NOT preserved; the composer draft is,
     * because losing typed text destroys work rather than resetting a view.
     */
    switchWorkspace: (root: string, id?: string) => {
      // The project already shown needs no switch — unless one to another project is
      // still in flight: coming back must then be asked for, or the slow one, answering
      // later, takes the view to the project the user just left (the server binds the
      // latest ask only).
      if ((id ?? root) === boundKey && !state.switching) return;
      dispatch({ type: "workspace_switching" });
      sendMessage({ type: "switch_workspace", root, ...(id !== undefined && id !== root ? { id } : {}) });
    },
    /** Open a directory as a project, from the server-side directory picker. */
    openProject: (root: string) => {
      dispatch({ type: "workspace_switching" });
      sendMessage({ type: "open_project", root });
    },
    /**
     * Close an open project with its side sessions, or — given a side session's id —
     * that side session alone. Refused server-side while an agent it would stop is streaming.
     */
    closeProject: (root: string, id?: string) =>
      sendMessage({ type: "close_project", root, ...(id !== undefined && id !== root ? { id } : {}) }),
    /** Start a side session on an open project; the server moves this client to it. */
    /** Look up newer versions of this project's pi packages now. */
    checkPiPackages: () => sendMessage({ type: "check_pi_packages" }),
    /** Install the newest version of one pi package. The caller has had the user confirm. */
    updatePiPackage: (source: string) => {
      const requestId = `pkg:${randomId()}`;
      dispatch({ type: "pi_package_update_started", requestId, source });
      sendMessage({ type: "update_pi_package", source, requestId });
    },
    /** Ask what adding a package would install. Installs nothing. */
    lookupPiPackage: (name: string, version: string | undefined, scope: PiPackageScope) => {
      const requestId = `pkg:${randomId()}`;
      dispatch({ type: "pi_package_lookup_started", requestId, name, scope, ...(version !== undefined ? { version } : {}) });
      sendMessage({ type: "lookup_pi_package", name, scope, requestId, ...(version !== undefined ? { version } : {}) });
    },
    /** Close the add form's lookup: a late answer is then ignored. */
    closePiPackageLookup: () => dispatch({ type: "pi_package_lookup_closed" }),
    /** Install a looked-up package. The caller has had the user confirm. */
    installPiPackage: (name: string, version: string | undefined, scope: PiPackageScope, confirmed: string) => {
      const requestId = `pkg:${randomId()}`;
      dispatch({ type: "pi_package_change_started", requestId, key: `${scope}:${name}`, action: "install" });
      sendMessage({ type: "install_pi_package", name, scope, confirmed, requestId, ...(version !== undefined ? { version } : {}) });
    },
    /** Remove a configured package. The caller has had the user confirm. */
    removePiPackage: (entry: PiPackageInfo) => {
      const requestId = `pkg:${randomId()}`;
      dispatch({ type: "pi_package_change_started", requestId, key: `${entry.scope}:${entry.name}`, action: "remove" });
      sendMessage({ type: "remove_pi_package", source: entry.source, scope: entry.scope, requestId });
    },
    /** Put back a package removed since the server started. */
    restorePiPackage: (entry: PiPackageInfo) => {
      const requestId = `pkg:${randomId()}`;
      dispatch({ type: "pi_package_change_started", requestId, key: `${entry.scope}:${entry.name}`, action: "restore" });
      sendMessage({ type: "restore_pi_package", name: entry.name, scope: entry.scope, requestId });
    },
    /** Restart pi-outpost to load updated packages. The caller has had the user confirm. */
    restartServer: () => sendMessage({ type: "restart_server" }),
    restartSession: () => {
      dispatch({ type: "settings_apply_started" });
      sendMessage({ type: "restart_session" });
    },
    openSideSession: (root: string) => {
      dispatch({ type: "workspace_switching" });
      sendMessage({ type: "open_side_session", root });
    },
    /** TokenGate submission: persist the token and reconnect with it. */
    submitToken: (typed: string) => {
      if (!looksLikeCode(typed)) return adoptToken(typed);
      if (pairingRef.current) return;
      pairingRef.current = true;
      void exchangeCode(serverUrl, typed)
        .then(async (outcome) => {
          if ("token" in outcome) return adoptToken(outcome.token);
          // An operator may have configured a token of that very shape.
          if (await tokenAccepted(serverUrl, typed)) return adoptToken(typed);
          dispatch({ type: "pairing_failed", message: outcome.failed });
        })
        .finally(() => {
          pairingRef.current = false;
        });
    },
    prompt: (text: string, images?: WireImage[]) => {
      // Shown immediately, before the server has accepted anything: the round
      // trip is long enough at the start of a conversation to read as a failure.
      dispatch({ type: "prompt_sent", text, ...(images?.length ? { images } : {}) });
      sendMessage({ type: "prompt", text, ...(images?.length ? { images } : {}) });
    },
    abort: () => sendMessage({ type: "abort" }),
    /** Run a command typed as `!command` (`!!command`: `excludeFromContext`) in the session's shell. */
    runUserBash: (command: string, excludeFromContext: boolean) => sendMessage({ type: "user_bash", command, excludeFromContext }),
    abortUserBash: () => sendMessage({ type: "abort_user_bash" }),
    cancelPendingPrompt: (restoreText: boolean) => {
      dispatch({ type: "pending_prompt_cancelled", restoreText });
      sendMessage({ type: "abort" });
    },
    setModel: (provider: string, id: string) => sendMessage({ type: "set_model", provider, id }),
    setThinking: (level: ThinkingLevel) => sendMessage({ type: "set_thinking", level }),
    /**
     * A session change is one at a time on the server, which refuses a second with an
     * error: while one is in flight here, another click is dropped rather than sent.
     */
    newSession: () => {
      if (state.sessionChange) return;
      dispatch({ type: "session_changing", path: null, title: null });
      sendMessage({ type: "new_session" });
    },
    /** `title` is what the wait shows: the conversation's name or first message. */
    switchSession: (path: string, title?: string) => {
      if (state.sessionChange) return;
      dispatch({ type: "session_changing", path, title: title ?? null });
      sendMessage({ type: "switch_session", path });
    },
    deleteSession: (path: string) => sendMessage({ type: "delete_session", path }),
    listSessions: () => sendMessage({ type: "list_sessions" }),
    /** Set a session's display name; an empty name clears it (back to its first message). */
    renameSession: (path: string, name: string) => sendMessage({ type: "rename_session", path, name }),
    /** Find sessions by name, first message or transcript content. */
    searchSessions: (query: string) => {
      const requestId = `sessions:${randomId()}`;
      dispatch({ type: "session_search_started", query, requestId });
      sendMessage({ type: "search_sessions", query, requestId });
    },
    clearSessionSearch: () => dispatch({ type: "session_search_cleared" }),
    listTree: () => sendMessage({ type: "list_tree" }),
    navigateTree: (entryId: string) => sendMessage({ type: "navigate_tree", entryId }),
    forkSession: (entryId: string) => sendMessage({ type: "fork_session", entryId }),
    /** Put text in the composer, replacing what it holds. */
    extensionApps,
    prefillComposer: (text: string, notice?: string) => dispatch({ type: "composer_prefilled", text, ...(notice ? { notice } : {}) }),
    /** Replace the text of a prompt still waiting in the agent's queue. */
    editQueuedPrompt: (id: string, text: string) => sendMessage({ type: "edit_queued_prompt", id, text }),
    /** Take a prompt still waiting in the agent's queue out of it. */
    removeQueuedPrompt: (id: string) => sendMessage({ type: "remove_queued_prompt", id }),
    /** Send every queued prompt now; a running turn is stopped first. */
    sendQueueNow: () => sendMessage({ type: "send_queue_now" }),
    /** Re-send a past user message with edited text — the answer branches off, the original stays in the tree. */
    editPrompt: (entryId: string, text: string, images?: WireImage[]) => {
      // Shown immediately, like a prompt from the composer — and for longer: the rewind
      // empties the conversation from the edited message on, well before the agent has
      // accepted the new text. Without it the message vanished for those seconds.
      dispatch({ type: "prompt_sent", text, ...(images?.length ? { images } : {}), rewinding: true });
      sendMessage({ type: "edit_prompt", entryId, text, ...(images?.length ? { images } : {}) });
    },
    compact: () => sendMessage({ type: "compact" }),
    /** Ask for the items before the ones this client holds, without touching the transcript. */
    fetchOlderItems,
    /** Load one chunk of older messages into the transcript, above what is there. */
    loadOlderItems,
    /** Answer the dialog at the head of the queue and pop it locally. */
    respondToDialog: (response: { id: string; value: string } | { id: string; confirmed: boolean } | { id: string; cancelled: true }) => {
      sendMessage({ type: "extension_ui_response", ...response });
      dispatch({ type: "dialog_answered", id: response.id });
    },
    /** Answer a grant request. Its dialog stays until the server resolves it, whoever answered first. */
    dismissGrantNotice: (id: string) => sendMessage({ type: "sandbox_grant_notice_dismiss", id }),
    browserFrames: browserFramesRef.current,
    browserInput: (event: BrowserInput) => sendMessage({ type: "browser_input", event }),
    browserGiveBack: () => sendMessage({ type: "browser_give_back" }),
    browserStop: () => sendMessage({ type: "browser_stop" }),
    respondToGrant: (id: string, decision: SandboxGrantDecision) => sendMessage({ type: "sandbox_grant_response", id, decision }),
    /** Ask for the project's rules and recorded refusals: `sandboxRules` holds them once answered. */
    getSandboxRules: () => sendMessage({ type: "sandbox_rules_get" }),
    /** Make a rule from a recorded refusal. Kept, every client is sent the rules again. */
    setSandboxRule: (refusalKey: string, decision: "allow" | "refuse") => sendMessage({ type: "sandbox_rule_set", refusalKey, decision }),
    revokeSandboxRule: (id: string) => sendMessage({ type: "sandbox_rule_revoke", id }),
    /** Answer about one of the project's extensions. Its dialog closes when the server's list no longer holds it. */
    answerExtensionQuestion: (id: string, decision: "allow" | "refuse") => sendMessage({ type: "extension_question_response", id, decision }),
    /** Ask for the project's decisions on its extensions: `extensionDecisions` holds them once answered. */
    getExtensionDecisions: () => sendMessage({ type: "extension_decisions_get" }),
    /** Withdraw a decision: that extension is asked about again. */
    withdrawExtensionDecision: (kind: "file" | "package" | "mcp", key: string) => sendMessage({ type: "extension_decision_withdraw", kind, key }),
    dismissExtensionAllowed: () => dispatch({ type: "extension_allowed_seen" }),
    dismissNotification: (id: string) => dispatch({ type: "dismiss_notification", id }),
    /** List a directory's children (path is relative to the browser root; "" = root). */
    listDirectory: (path: string) => requestDirectory(path),
    /** Re-list every directory the tree is holding (the tree's manual refresh). */
    refreshFileTree,
    /**
     * Open a file's read-only preview.
     *
     * `sha256` is passed when the path came from an artifact link: the server hashes
     * the bytes where it reads them and refuses content that is not what the
     * document was approved against, rather than showing it.
     */
    readFile: (path: string, sha256?: string, reveal?: FileReveal, options: { orOpen?: boolean } = {}) => {
      // Opened from the tree: a binary one goes to its associated application, unless the viewer draws it.
      const orOpen = options.orOpen === true && !isImageFile(path) && !isPdfFile(path);
      const shown = openFileRef.current;
      if (orOpen && shown?.status === "loading" && shown.path === path && shown.openedOver !== undefined) return;
      const requestId = `file:${randomId()}`;
      dispatch({ type: "file_read_started", path, requestId, ...(reveal ? { reveal } : {}), ...(orOpen ? { orOpen } : {}) });
      sendMessage({ type: "read_file", path, requestId, ...(sha256 === undefined ? {} : { sha256 }), ...(orOpen ? { orOpen } : {}) });
    },
    closeFilePreview: () => dispatch({ type: "close_file_preview" }),
    /** Close one tab; the shown file closes with it when it was that tab's. */
    closeTab: (path: string) => dispatch({ type: "close_tab", path }),
    /** Save the editor buffer back to disk; answered by file_written or a "write:" file_browser_error. */
    writeFile: (path: string, content: string, expectedMtimeMs: number, force = false) => {
      const requestId = `write:${randomId()}`;
      dispatch({ type: "file_save_started", path, requestId, content });
      sendMessage({ type: "write_file", path, content, expectedMtimeMs, ...(force ? { force } : {}), requestId });
    },
    /**
     * Create an empty file and open it. Deliberately not writeFile: `write_file`
     * refuses a path that does not exist, and that refusal is the guard against
     * clobbering a file that moved.
     */
    createFile: (path: string) => {
      dispatch({ type: "file_create_started" });
      sendMessage({ type: "create_file", path, requestId: `create:${randomId()}` });
    },
    /**
     * Copy a file supplied from outside the workspace into the uploads directory,
     * or an explicitly selected existing tree directory, resolving with its saved path.
     * A read-only sandbox is refused
     * here rather than over the wire: the client already knows there is no
     * writable zone, and a round trip would only delay the same answer.
     */
    uploadFile: async (name: string, file: Blob, directory?: string): Promise<string> => {
      if (directory !== undefined && (state.switching || uploadGeneration !== uploadGenerationRef.current)) {
        throw new UploadContextChangedError();
      }
      const writableRoot = writableRootRef.current;
      if (writableRoot === null) {
        throw new UploadError("the workspace is read-only", "denied");
      }
      // Checked before anything is read or sent: a file over the ceiling is refused
      // without spending the transfer to be told the same thing.
      const maxBytes = uploadLimit(state.uploadMaxBytes);
      if (file.size > maxBytes) throw new UploadError(`Files are limited to ${describeBytes(maxBytes)}`, "too-large");
      const destinationDirectory = directory ?? (writableRoot ? `${writableRoot}/${UPLOADS_DIRECTORY}` : UPLOADS_DIRECTORY);
      const saved =
        state.uploadMaxBytes === undefined
          ? await uploadOverSocket(name, await readBlobAsBase64(file), destinationDirectory, directory !== undefined)
          : await uploadOverHttp(name, file, destinationDirectory, directory !== undefined);
      if (directory !== undefined) {
        if (uploadGeneration !== uploadGenerationRef.current) throw new UploadContextChangedError();
        // The returned path may be canonical while the tree shows a symlink alias.
        requestDirectory(directory, true);
      }
      return saved;
    },
    /** The text of a recording, from the server's own speech engine. */
    transcribe: (samples: Blob, signal: AbortSignal): Promise<string> => transcribe(serverUrl, tokenRef.current, samples, signal),
    /** Create one directory; answered with its (empty) listing. */
    createDirectory: (path: string) => {
      dispatch({ type: "file_create_started" });
      sendMessage({ type: "create_directory", path, requestId: `create:${randomId()}` });
    },
    openNative: (path: string) => {
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "open_native", path, requestId });
      sendMessage({ type: "open_native", path, requestId });
    },
    /** Show a file or folder, selected, in the file manager of the machine the server runs on. */
    revealNative: (path: string) => {
      const now = Date.now();
      if (lastReveal.current?.path === path && now - lastReveal.current.at < REVEAL_REPEAT_MS) return;
      lastReveal.current = { path, at: now };
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "reveal_native", path, requestId });
      sendMessage({ type: "reveal_native", path, requestId });
    },
    renameFile: (path: string, name: string) => {
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "rename_file", path, requestId });
      sendMessage({ type: "rename_file", path, name, requestId });
    },
    deleteFile: (path: string) => {
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "delete_file", path, requestId });
      sendMessage({ type: "delete_file", path, requestId });
    },
    moveFile: (path: string, destinationDirectory: string) => {
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "move_file", path, requestId });
      sendMessage({ type: "move_file", path, destinationDirectory, requestId });
    },
    copyFile: (path: string, destinationDirectory: string) => {
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "copy_file", path, requestId });
      sendMessage({ type: "copy_file", path, destinationDirectory, requestId });
    },
    /** Delete several entries in one request; the tree has already asked for confirmation. */
    deleteFiles: (paths: string[]) => {
      if (paths.length === 0) return;
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "delete_file", path: paths[0], paths, requestId });
      sendMessage({ type: "delete_files", paths, requestId });
    },
    /** Move several entries into one directory in one request. */
    /** Put deleted entries back from the server's trash, by the tokens their deletion answered. */
    restoreDeleted: (tokens: string[]) => {
      if (tokens.length === 0) return;
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "restore_deleted", path: "", requestId });
      sendMessage({ type: "restore_deleted", tokens, requestId });
    },
    moveFiles: (paths: string[], destinationDirectory: string) => {
      if (paths.length === 0) return;
      const requestId = `fileop:${randomId()}`;
      dispatch({ type: "file_operation_started", operation: "move_file", path: paths[0], paths, requestId });
      sendMessage({ type: "move_files", paths, destinationDirectory, requestId });
    },
    /** Search file/directory names for the composer's `@` mention autocomplete. */
    searchFiles: (query: string) => {
      const requestId = `search:${randomId()}`;
      dispatch({ type: "file_search_started", query, requestId });
      sendMessage({ type: "search_files", query, requestId });
    },
    clearFileSearch: () => dispatch({ type: "file_search_cleared" }),
    /** The composer's `/name <arguments>`: ask the command what completes them. */
    completeArguments: (name: string, argumentPrefix: string) => {
      const requestId = `complete:${randomId()}`;
      dispatch({ type: "argument_completions_started", name, argumentPrefix, requestId });
      sendMessage({ type: "complete_command_arguments", name, argumentPrefix, requestId });
    },
    clearArgumentCompletions: () => dispatch({ type: "argument_completions_cleared" }),
    /** Files → Search in files. An empty or whitespace query runs nothing and shows nothing. */
    searchContent: (query: string) => {
      if (query.trim() === "") {
        dispatch({ type: "content_search_cleared" });
        return;
      }
      const requestId = `content:${randomId()}`;
      dispatch({ type: "content_search_started", query, requestId });
      sendMessage({ type: "search_content", query, requestId });
    },
    clearContentSearch: () => dispatch({ type: "content_search_cleared" }),
    /** Manual git status refresh (event-driven refreshes are automatic). */
    fetchGitStatus: () => refreshGitStatus(),
    /** Worktree-vs-HEAD contents for one file (answers land in state.gitDiff). */
    fetchGitDiff: (path: string) => {
      const requestId = `gitdiff:${randomId()}`;
      dispatch({ type: "git_diff_started", path, requestId });
      sendMessage({ type: "git_diff", path, requestId });
    },
    clearGitDiff: () => dispatch({ type: "git_diff_cleared" }),
    fetchGitLog: (repo: string, limit?: number) => {
      gitLogAskedRef.current = { repo, limit };
      askGitLog(repo, limit);
    },
    /** The history menu closed: stop following its repository, and forget its map. */
    closeGitLog: () => {
      gitLogAskedRef.current = null;
      dispatch({ type: "git_log_closed" });
    },
    fetchGitShow: (repo: string, sha: string) => sendMessage({ type: "git_show", repo, sha, requestId: `gitshow:${randomId()}` }),
    clearGitShow: () => dispatch({ type: "git_show_cleared" }),
    /** Open the history pane for one file (answers land in state.gitFileHistory). */
    fetchGitFileHistory: (path: string, limit?: number) => {
      const requestId = `gitfilelog:${randomId()}`;
      dispatch({ type: "git_file_history_started", path, requestId });
      sendMessage({ type: "git_file_log", path, ...(limit ? { limit } : {}), requestId });
    },
    closeGitFileHistory: () => dispatch({ type: "git_file_history_closed" }),
    /** Contents of one file at two revisions (answers land in state.gitFileDiff). */
    fetchGitFileDiff: (base: GitRevision, target: GitRevision) => {
      const requestId = `gitfilediff:${randomId()}`;
      dispatch({ type: "git_file_diff_started", base, target, requestId });
      sendMessage({ type: "git_file_diff", base, target, requestId });
    },
    clearGitFileDiff: () => dispatch({ type: "git_file_diff_cleared" }),
    /** Onboarding: store an API key for a provider the server already knows. */
    setCredential: (provider: string, apiKey: string) => sendMessage({ type: "set_credential", provider, apiKey }),
    /** Start signing in to `provider`; its steps arrive in `state.login`. */
    startLogin: (provider: string, method: "oauth" | "api_key") => {
      const flowId = randomId();
      dispatch({ type: "login_started", flowId, provider, method });
      sendMessage({ type: "start_login", flowId, provider, method });
    },
    /** Answer the question the running sign-in waits on. */
    answerLogin: (value: string) => {
      const login = state.login;
      if (!login?.prompt) return;
      sendMessage({ type: "login_answer", flowId: login.flowId, promptId: login.prompt.promptId, value });
      dispatch({ type: "login_answered" });
    },
    cancelLogin: () => {
      const login = state.login;
      if (login && !login.done) sendMessage({ type: "cancel_login", flowId: login.flowId });
    },
    /** Forget a finished (or stuck) sign-in's dialog. */
    dismissLogin: () => dispatch({ type: "login_dismissed" }),
    logoutProvider: (provider: string) => sendMessage({ type: "logout_provider", provider }),
    /** Store the HTTPS credential for one Git host. Returns the request id the result will carry. */
    setGitHostCredential: (host: string, username: string, secret: string): string => {
      const requestId = `git-host:${randomId()}`;
      dispatch({ type: "git_host_credential_started", requestId });
      sendMessage({ type: "set_git_host_credential", host, username, secret, requestId });
      return requestId;
    },
    removeGitHostCredential: (host: string): string => {
      const requestId = `git-host:${randomId()}`;
      dispatch({ type: "git_host_credential_started", requestId });
      sendMessage({ type: "remove_git_host_credential", host, requestId });
      return requestId;
    },
    /** Onboarding: declare an OpenAI-compatible endpoint (corporate gateway, vLLM, Ollama…). */
    declareProvider: (declaration: { provider: string; baseUrl: string; apiKey: string; models: string[]; compat?: ProviderCompat }) =>
      sendMessage({ type: "declare_provider", ...declaration }),
    /** List the directories under one server-side path, for a Settings path field. */
    browseServerDirectory: (path: string) => {
      const requestId = `serverdir:${randomId()}`;
      dispatch({ type: "server_browse_started", path, requestId });
      sendMessage({ type: "browse_server_directory", path, requestId });
    },
    closeServerBrowser: () => dispatch({ type: "server_browse_closed" }),
    suggestAgentResourceClonePath: (repositoryUrl: string) => {
      const requestId = `resource-clone-path:${randomId()}`;
      dispatch({ type: "resource_clone_path_started", requestId });
      sendMessage({ type: "suggest_agent_resource_clone_path", repositoryUrl, requestId });
    },
    cloneAgentResourceRepository: (repositoryUrl: string, destinationPath: string) => {
      const requestId = `resource-preview:${randomId()}`;
      dispatch({ type: "resource_preview_started", requestId });
      sendMessage({ type: "clone_agent_resource_repository", repositoryUrl, destinationPath, requestId });
    },
    enrollAgentResourceRepository: (previewToken: string, skillRoots: string[], extensionRoots: string[], enabledSkills?: string[]) => {
      const requestId = `resource-enroll:${randomId()}`;
      dispatch({ type: "resource_enrollment_started", requestId });
      sendMessage({
        type: "enroll_agent_resource_repository",
        previewToken,
        skillRoots,
        extensionRoots,
        ...(enabledSkills ? { enabledSkills } : {}),
        requestId,
      });
    },
    /** Apply a collection's complete selection: every skill that should be on. */
    setAgentResourceSkills: (repositoryId: string, enabledSkills: string[]) => {
      const requestId = `resource-skills:${randomId()}`;
      dispatch({ type: "resource_skills_started", requestId, repositoryId });
      sendMessage({ type: "set_agent_resource_skills", repositoryId, enabledSkills, requestId });
    },
    removeAgentResourceRepository: (repositoryId: string) => {
      const requestId = `resource-remove:${randomId()}`;
      dispatch({ type: "resource_removal_started", requestId, repositoryId });
      sendMessage({ type: "remove_agent_resource_repository", repositoryId, requestId });
    },
    refreshAgentResourceRepositories: (repositoryId?: string) => {
      const requestId = `resource-refresh:${randomId()}`;
      dispatch({ type: "resource_refresh_started", requestId, ...(repositoryId ? { repositoryId } : {}) });
      sendMessage({ type: "refresh_agent_resource_repositories", ...(repositoryId ? { repositoryId } : {}), requestId });
    },
    updateAgentResourceRepository: (
      repositoryId: string,
      assessmentToken: string,
      localRevision: string,
      upstreamRevision: string,
      allowExecutableChanges = false,
    ) => {
      const requestId = `resource-update:${randomId()}`;
      dispatch({ type: "resource_update_started", requestId, repositoryId });
      sendMessage({
        type: "update_agent_resource_repository",
        repositoryId,
        assessmentToken,
        localRevision,
        upstreamRevision,
        ...(allowExecutableChanges ? { allowExecutableChanges: true } : {}),
        requestId,
      });
    },
    /**
     * Apply the editable runtime settings. The server persists them before it
     * acknowledges, so `settingsApply` clears only once they are on disk.
     */
    updateConfig: (update: {
      sandbox?: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string };
      userSkillPaths?: string[];
      userExtensionPaths?: string[];
    }) => {
      dispatch({ type: "settings_apply_started" });
      sendMessage({ type: "update_config", ...update });
    },
    openTerminal: (terminalId: string, cwd?: string, cols?: number, rows?: number, shellId?: string) => {
      const message: Extract<ClientMessage, { type: "terminal_open" }> = { type: "terminal_open", terminalId, cwd, cols, rows, ...(shellId ? { shellId } : {}) };
      terminalRequestsRef.current.set(terminalId, { message, socket: socketRef.current?.readyState === WebSocket.OPEN ? socketRef.current : null });
      sendMessage(message);
    },
    sendTerminalInput: (terminalId: string, data: string) =>
      sendMessage({ type: "terminal_input", terminalId, data }),
    getTerminalCwd: (terminalId: string) =>
      sendMessage({ type: "terminal_get_cwd", terminalId }),
    resizeTerminal: (terminalId: string, cols: number, rows: number) => {
      const request = terminalRequestsRef.current.get(terminalId);
      if (request) Object.assign(request.message, { cols, rows });
      sendMessage({ type: "terminal_resize", terminalId, cols, rows });
    },
    closeTerminal: (terminalId: string) => {
      terminalRequestsRef.current.delete(terminalId);
      sendMessage({ type: "terminal_close", terminalId });
      terminalListenersRef.current.delete(terminalId);
    },
    subscribeTerminal: (
      terminalId: string,
      callbacks: {
        onData?: TerminalDataListener;
        onCwd?: TerminalCwdListener;
        onExit?: TerminalExitListener;
        onError?: TerminalErrorListener;
      },
    ) => {
      let entry = terminalListenersRef.current.get(terminalId);
      if (!entry) {
        entry = { onData: new Set(), onCwd: new Set(), onExit: new Set(), onError: new Set() };
        terminalListenersRef.current.set(terminalId, entry);
      }
      if (callbacks.onData) entry.onData.add(callbacks.onData);
      if (callbacks.onCwd) entry.onCwd.add(callbacks.onCwd);
      if (callbacks.onExit) entry.onExit.add(callbacks.onExit);
      if (callbacks.onError) entry.onError.add(callbacks.onError);
      return () => {
        if (callbacks.onData) entry?.onData.delete(callbacks.onData);
        if (callbacks.onCwd) entry?.onCwd.delete(callbacks.onCwd);
        if (callbacks.onExit) entry?.onExit.delete(callbacks.onExit);
        if (callbacks.onError) entry?.onError.delete(callbacks.onError);
      };
    },
  };
}
