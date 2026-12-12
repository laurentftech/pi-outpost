import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PiPackageInfo, ProjectExtensionDecision, Theme } from "@pi-outpost/shared";
import type { AgentState } from "../useAgent";
import { MIN_SESSION_QUERY_LENGTH, type AgentResourceInventory, type GitUnavailable, type SessionSummary, type TreeNode, type WorkspaceInfo } from "@pi-outpost/shared";
import { ProjectMenu } from "./ProjectMenu";
import { WorkspaceRootControl, type WorkspaceRootSandbox } from "./WorkspaceRootControl";
import type { AgentResourceOperationState, GitHostCredentialState, GitLogState, GitStatusState, ServerBrowseState, SessionSearch, SettingsApplyState } from "../useAgent";
import { stripAnsi } from "../util/ansi";
import { AnsiText } from "./AnsiText";
import { useClickOutside } from "../util/clickOutside";
import {
  CONVERSATION_FILTER_KINDS,
  CONVERSATION_FILTER_LABELS,
  hiddenCount,
  type ConversationFilterKind,
  type ConversationFilters,
} from "../conversationFilters";
import { GitMenu } from "./GitMenu";
import { SettingsMenu } from "./SettingsMenu";
import type { PiPackageEdits } from "./PiPackages";
import { TreeMenu } from "./TreeMenu";
import { HEADER_CONTROL } from "./headerControl";
import { keepInViewport } from "../util/keepInViewport";

export interface HeaderProps {
  credentials?: AgentState["credentials"];
  login?: AgentState["login"];
  onStartLogin?: (provider: string, method: "oauth" | "api_key") => void;
  onAnswerLogin?: (value: string) => void;
  onCancelLogin?: () => void;
  onDismissLogin?: () => void;
  onLogoutProvider?: (provider: string) => void;
  gitHostCredential?: GitHostCredentialState | null;
  onSetGitHostCredential?: (host: string, username: string, secret: string) => string;
  onRemoveGitHostCredential?: (host: string) => string;
  title?: string;
  sessions: SessionSummary[] | null;
  /** Active session search (name / first message / transcript), null when the menu lists everything. */
  sessionSearch: SessionSearch | null;
  sessionId: string;
  tree: TreeNode[] | null;
  isStreaming: boolean;
  connected: boolean;
  workspace: WorkspaceInfo | null;
  workspaces: WorkspaceInfo[];
  workspaceLocked: boolean;
  /**
   * Which workspace affordance this header carries. `projects` is the selector
   * the standalone app has always shown; `root` is the single-root chooser an
   * embed gets under that policy; `none` is the embed that offers neither.
   */
  workspaceControl: "projects" | "root" | "none";
  /** Everything the `root` control needs; required only in that mode. */
  rootControl?: {
    sandbox: WorkspaceRootSandbox | null;
    browse: ServerBrowseState | null;
    applyState: SettingsApplyState | null;
    blocked: boolean;
    onBrowse: (path: string) => void;
    onCloseBrowser: () => void;
    onOpened: () => void;
    onSelect: (root: string) => void;
  };
  onSwitchWorkspace: (root: string, id?: string) => void;
  onOpenProject: () => void;
  onCloseProject: (root: string, id?: string) => void;
  /** Start a side session on an open project. Absent, the project menu offers none. */
  onOpenSideSession?: (root: string) => void;
  /** The npm pi packages the agent loads, and the update and restart they offer. */
  piPackages?: PiPackageInfo[] | null;
  piPackageUpdate?: AgentState["piPackageUpdate"];
  /** Adding and removing packages; absent, Settings offers updates only. */
  piPackageEdits?: PiPackageEdits;
  /** The standalone interface may restart the server; a widget may not. */
  canRestartServer?: boolean;
  /** The Settings section that pairs a phone; absent from an embedded widget. */
  connectPhone?: ReactNode;
  serverRestarting?: boolean;
  onCheckPiPackages?: () => void;
  onUpdatePiPackage?: (source: string) => void;
  /** This project's decisions on its extensions (`project-extension-approval`). */
  extensionDecisions?: ProjectExtensionDecision[] | null;
  onGetExtensionDecisions?: () => void;
  onWithdrawExtensionDecision?: (kind: "file" | "package" | "mcp", key: string) => void;
  onRestartServer?: () => void;
  /** What waits on a restart to run. */
  restartNeeded?: string[];
  theme: "light" | "dark";
  themePreference?: Theme;
  onSetTheme?: (theme: Theme) => void;
  showThemeToggle: boolean;
  /** Extension setStatus() key/text pairs — see extensions.md#custom-ui. */
  statuses: Record<string, string>;
  sidebarOpen: boolean;
  outcomeOpen: boolean;
  /** What the conversation shows; true means the kind is present. */
  filters: ConversationFilters;
  gitAvailable: boolean;
  gitStatus: GitStatusState | null;
  gitLog: GitLogState | null;
  extensionPaths: string[] | null;
  configuredExtensionPaths: string[];
  userExtensionPaths: string[];
  extensionLock: boolean;
  tools?: { name: string; active: boolean }[];
  commands?: { name: string; source: string }[];
  sandbox: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string; projectRoot?: string; rootEditable?: boolean } | null;
  /** Why git is unavailable, when it is — shown in Settings, where a user looks. */
  gitUnavailable: GitUnavailable | null;
  versions?: { piOutpost: string; piSdk?: string; agent?: string } | null;
  /** Skill paths added through Settings — editable there. */
  userSkillPaths: string[];
  /** Open server-directory listing behind the settings path picker. */
  serverBrowse: ServerBrowseState | null;
  /** In-flight settings apply, so a refusal can be shown where it was requested. */
  settingsApply: SettingsApplyState | null;
  agentResources: AgentResourceInventory | null;
  agentResourceOperations: AgentResourceOperationState;
  onBrowseServerPath: (path: string) => void;
  onCloseServerBrowser: () => void;
  /** Another header picker owns the server-browse listing: Settings closes its own. */
  settingsPickerBlocked?: boolean;
  /** Settings opened a picker, so the other header controls close theirs. */
  onSettingsPickerOpened?: () => void;
  onRestartSession?: () => void;
  onUpdateConfig: (update: {
    sandbox?: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string };
    userSkillPaths?: string[];
    userExtensionPaths?: string[];
  }) => void;
  onSuggestAgentResourceClonePath: (repositoryUrl: string) => void;
  onCloneAgentResourceRepository: (repositoryUrl: string, destinationPath: string) => void;
  onEnrollAgentResourceRepository: (previewToken: string, skillRoots: string[], extensionRoots: string[], enabledSkills?: string[]) => void;
  onSetAgentResourceSkills?: (repositoryId: string, enabledSkills: string[]) => void;
  onRemoveAgentResourceRepository?: (repositoryId: string) => void;
  onRefreshAgentResourceRepositories: (repositoryId?: string) => void;
  onUpdateAgentResourceRepository: (
    repositoryId: string,
    assessmentToken: string,
    localRevision: string,
    upstreamRevision: string,
    allowExecutableChanges?: boolean,
  ) => void;
  onToggleSidebar: () => void;
  onToggleOutcome: () => void;
  onFilterChange: (kind: ConversationFilterKind, shown: boolean) => void;
  /** Take the whole conversation away as one HTML file. Absent where there is nothing to export. */
  onExportConversation?: () => void;
  /** An export is being produced: several round trips and a diagram each, so it says so. */
  exportProgress?: string | null;
  onToggleTheme: () => void;
  onNewSession: () => void;
  /** `title` names the conversation in the wait that follows. */
  onSwitchSession: (path: string, title?: string) => void;
  onDeleteSession: (path: string) => void;
  onListSessions: () => void;
  onRenameSession: (path: string, name: string) => void;
  onSearchSessions: (query: string) => void;
  onClearSessionSearch: () => void;
  onListTree: () => void;
  onNavigateTree: (entryId: string) => void;
  onForkSession: (entryId: string) => void;
  onFetchGitLog: (repo: string) => void;
  onCloseGitLog: () => void;
  onShowCommit: (repo: string, sha: string) => void;
  /** What the viewer has open, so the branch chip can name that project's repository. */
  gitSelectedPath: string | null;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
}

const SESSION_SEARCH_DEBOUNCE_MS = 200;

/** Inline rename field: Enter commits, Escape cancels, an empty value clears the name. */
function RenameField({ initial, onCommit, onCancel }: { initial: string; onCommit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  return (
    <input
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Enter") onCommit(value);
        else if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
      placeholder="Session name (empty to clear)"
      aria-label="Session name"
      className="w-full rounded-md border border-zinc-400 bg-transparent px-2 py-1 text-sm outline-none placeholder:text-zinc-400 dark:border-zinc-600 dark:placeholder:text-zinc-600"
    />
  );
}

function SessionRow({
  session,
  isCurrent,
  renaming,
  onSwitch,
  onDelete,
  onStartRename,
  onRename,
  onCancelRename,
}: {
  session: SessionSummary;
  isCurrent: boolean;
  renaming: boolean;
  onSwitch: () => void;
  onDelete: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onCancelRename: () => void;
}) {
  if (renaming) {
    return (
      <div className="px-3 py-2">
        <RenameField initial={session.name ?? ""} onCommit={onRename} onCancel={onCancelRename} />
      </div>
    );
  }
  return (
    <div
      className={`group flex items-start gap-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
        isCurrent ? "bg-zinc-100 dark:bg-zinc-800/60" : ""
      }`}
    >
      <button type="button" onClick={onSwitch} className="min-w-0 flex-1 px-3 py-2 text-left text-sm">
        <div className="truncate text-zinc-700 dark:text-zinc-300">
          {session.name || session.firstMessage || "(empty)"}
        </div>
        {/* Why this session matched: the excerpt is only sent for search results */}
        {session.snippet && (
          <div className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-500">{session.snippet}</div>
        )}
        <div className="mt-0.5 text-xs text-zinc-400 dark:text-zinc-600">
          {new Date(session.modified).toLocaleString()} · {session.messageCount} messages
          {isCurrent ? " · current" : ""}
          {/* Live in another session of this project: the server refuses to open it
              here, and says so, rather than let two agents append to one file. */}
          {!isCurrent && session.liveIn ? <span data-testid="session-live-in"> · open in {session.liveIn}</span> : null}
        </div>
      </button>
      <button
        type="button"
        onClick={onStartRename}
        title="rename session"
        aria-label="Rename session"
        className="mt-2 rounded px-1.5 py-0.5 text-xs text-zinc-400 [@media(hover:hover)]:opacity-0 hover:bg-zinc-200 hover:text-zinc-700 focus-visible:opacity-100 group-hover:opacity-100 dark:text-zinc-600 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
      >
        ✎
      </button>
      {!isCurrent && !session.liveIn && (
        <button
          type="button"
          onClick={onDelete}
          title="delete session"
          aria-label="Delete session"
          className="mr-2 mt-2 rounded px-1.5 py-0.5 text-xs text-zinc-400 [@media(hover:hover)]:opacity-0 hover:bg-red-100 hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 dark:text-zinc-600 dark:hover:bg-red-950/60 dark:hover:text-red-400"
        >
          ✕
        </button>
      )}
    </div>
  );
}

type SessionListProps = Pick<
  HeaderProps,
  | "sessions"
  | "sessionSearch"
  | "sessionId"
  | "onSwitchSession"
  | "onDeleteSession"
  | "onListSessions"
  | "onRenameSession"
  | "onSearchSessions"
  | "onClearSessionSearch"
>;

/**
 * Saved sessions: named (the agent titles a session after its first exchange, the
 * user renames with ✎) and searchable — the query is matched server-side against
 * the whole transcript, so a session is findable by anything ever said in it.
 *
 * The content alone, for the header's dropdown and the phone's Sessions surface: mounted
 * when shown, which is what asks for the list and starts the search afresh.
 */
export function SessionList({
  sessions,
  sessionSearch,
  sessionId,
  onSwitchSession,
  onDeleteSession,
  onListSessions,
  onRenameSession,
  onSearchSessions,
  onClearSessionSearch,
  onDone,
}: SessionListProps & { onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);

  const trimmed = query.trim();
  // A single letter would scan every transcript for nothing useful — the server
  // ignores it too (MIN_QUERY_LENGTH), so don't even ask
  const searching = trimmed.length >= MIN_SESSION_QUERY_LENGTH;

  // Debounced: every keystroke re-reads every session file on the server
  useEffect(() => {
    if (!searching) {
      onClearSessionSearch();
      return;
    }
    const timer = setTimeout(() => onSearchSessions(trimmed), SESSION_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, searching]);
  useEffect(() => {
    onListSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when shown
  }, []);

  // While an answer is in flight the results are empty but not *known* to be empty:
  // rendering "no matches" there would call every query a miss for a whole round trip.
  // Results for an older query are just as wrong — the user has typed on since.
  const pending = searching && !(sessionSearch?.status === "loaded" && sessionSearch.query === trimmed);
  const rows = searching ? (pending ? null : (sessionSearch?.results ?? null)) : sessions;

  return (
    <>
      <div className="border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search sessions"
          aria-label="Search sessions"
          className="w-full rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-sm outline-none placeholder:text-zinc-400 focus:border-zinc-500 dark:border-zinc-700 dark:placeholder:text-zinc-600 dark:focus:border-zinc-500"
        />
        <p className="mt-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
          Searches names and everything said in a session · ✎ to rename
        </p>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {rows === null && <div className="px-3 py-2 text-xs text-zinc-500">loading…</div>}
        {rows?.length === 0 && (
          <div className="px-3 py-2 text-xs text-zinc-500">{searching ? "no matches" : "no saved sessions"}</div>
        )}
        {rows?.map((session) => (
          <SessionRow
            key={session.path}
            session={session}
            isCurrent={session.id === sessionId}
            renaming={renamingPath === session.path}
            onSwitch={() => {
              // The conversation already open: opening it again would rebuild the
              // session, every extension reloaded, to land where the user stands.
              if (session.id !== sessionId) onSwitchSession(session.path, session.name || session.firstMessage || undefined);
              onDone();
            }}
            onDelete={() => {
              if (window.confirm("Delete this session?")) onDeleteSession(session.path);
            }}
            onStartRename={() => setRenamingPath(session.path)}
            onRename={(name) => {
              onRenameSession(session.path, name);
              setRenamingPath(null);
              // Search results are a server-side snapshot: the rename's `sessions`
              // broadcast doesn't refresh them, so ask again
              if (searching) onSearchSessions(query.trim());
            }}
            onCancelRename={() => setRenamingPath(null)}
          />
        ))}
      </div>
    </>
  );
}

function SessionMenu(props: SessionListProps) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  return (
    <div data-header-action="sessions" className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`${HEADER_CONTROL} border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`}
      >
        sessions
      </button>
      {open && (
        <div ref={keepInViewport} className="absolute right-0 top-full z-20 mt-1 flex max-h-96 w-[min(24rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] flex-col rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <SessionList {...props} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** One checkbox per kind of content, checked when it is shown. Inside an element with `role="menu"`. */
export function FilterChoices({ filters, onFilterChange }: { filters: ConversationFilters; onFilterChange: (kind: ConversationFilterKind, shown: boolean) => void }) {
  return (
    <>
      {CONVERSATION_FILTER_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="menuitemcheckbox"
          aria-checked={filters[kind]}
          onClick={() => onFilterChange(kind, !filters[kind])}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <span aria-hidden className="w-3">{filters[kind] ? "✓" : ""}</span>
          <span>{CONVERSATION_FILTER_LABELS[kind]}</span>
        </button>
      ))}
    </>
  );
}

/**
 * What the conversation shows, as one menu rather than a button per kind.
 *
 * Checked means shown. The control this replaced was pressed when it was
 * *hiding*, which is what nobody could read off it: a row of checkboxes meaning
 * "hide this" is a double negative on every glance.
 *
 * Stateless about filtering — it renders what it is given and reports intent —
 * so nothing here can disagree with the conversation it sits above.
 */
function ConversationFilterMenu({
  filters,
  onFilterChange,
}: {
  filters: ConversationFilters;
  onFilterChange: (kind: ConversationFilterKind, shown: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const hidden = hiddenCount(filters);
  // The count is the whole point of the closed state: "am I looking at all of
  // it?" has to be answerable without opening the menu.
  const label = hidden > 0 ? `Filter · ${hidden} hidden` : "Filter";

  return (
    <div
      data-header-action="filter"
      className="relative"
      ref={ref}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Choose what the conversation shows"
        className={`${HEADER_CONTROL} ${
          hidden > 0
            ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
            : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
        }`}
      >
        {label}
      </button>
      {open && (
        <div
          role="menu"
          ref={keepInViewport}
          className="absolute right-0 z-30 mt-1 w-[min(12rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] rounded-md border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          <FilterChoices filters={filters} onFilterChange={onFilterChange} />
        </div>
      )}
    </div>
  );
}

/**
 * The extensions' statuses: in the bar while they fit, behind one button when they do not.
 *
 * They are the one part of the bar nobody chose — any extension may set any number, of
 * any length — so they are what crowded it until the other controls wrapped. They stay
 * inline while none of them is cut and the bar does not overflow; otherwise they fold into
 * "N statuses", which lists them in full. Measured on the bar itself rather than the
 * window, since an embedded widget is narrower than the page it sits in. They unfold when
 * the bar has grown well past the width they folded at, so a bar on the edge does not
 * flicker between the two.
 */
/** Extension statuses that say something. Terminal styling is kept for display; emptiness is judged on plain text. */
export const shownStatuses = (statuses: Record<string, string>) => Object.entries(statuses).filter(([, text]) => stripAnsi(text).trim() !== "");

function ExtensionStatuses({ statuses, bar }: { statuses: Record<string, string>; bar: HTMLElement | null }) {
  const entries = shownStatuses(statuses);
  const signature = entries.map(([key, text]) => `${key}\u0000${text}`).join("\u0001");
  const keys = entries.map(([key]) => key).join("\u0001");
  const [folded, setFolded] = useState(false);
  const foldedAt = useRef<number | null>(null);
  const inline = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const menu = useClickOutside(() => setOpen(false));

  // Other statuses may fit where these did not: try them inline again. Only when the
  // set of statuses changes, not their text — an extension may update a counter or a
  // timer every second, and each update must not unfold, refold and close the list
  // the user just opened. Nor while that list is open: it shows the new set as it is.
  useLayoutEffect(() => {
    if (openRef.current && keys !== "") return;
    foldedAt.current = null;
    setFolded(false);
    setOpen(false);
  }, [keys]);

  useLayoutEffect(() => {
    const header = bar;
    if (header === null) return;
    const measure = () => {
      if (foldedAt.current !== null) {
        if (header.clientWidth > foldedAt.current + 64) {
          foldedAt.current = null;
          setFolded(false);
          // A list left open must not come back by itself at the next fold.
          setOpen(false);
        }
        return;
      }
      const cut = Array.from(inline.current?.querySelectorAll<HTMLElement>("[data-status-text]") ?? []).some((text) => text.scrollWidth > text.clientWidth + 1);
      // A narrow toolbar can wrap instead of overflowing. Fold statuses in that
      // case too, keeping the same compact affordance while controls stay reachable.
      const first = header.firstElementChild?.getBoundingClientRect();
      const wrapped = first && first.height > 0 && Array.from(header.children).some((child) => child.getBoundingClientRect().top >= first.bottom);
      if (cut || wrapped || header.scrollWidth > header.clientWidth + 1) {
        foldedAt.current = header.clientWidth;
        setFolded(true);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [bar, folded, signature]);

  if (entries.length === 0) return null;
  if (!folded) {
    return (
      // They never shrink: a status cut short is what folds them, so each keeps its width.
      <div ref={inline} data-header-action="statuses" className="flex shrink-0 items-center gap-1.5">
        {entries.map(([key, text]) => (
          <span
            key={key}
            title={stripAnsi(text)}
            className={`${HEADER_CONTROL} max-w-[16rem] border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400`}
          >
            <span data-status-text className="truncate">
              <AnsiText text={text} />
            </span>
          </span>
        ))}
      </div>
    );
  }
  const label = `${entries.length} ${entries.length === 1 ? "status" : "statuses"}`;
  return (
    <div
      ref={menu}
      data-header-action="statuses"
      className="relative shrink-0"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={entries.map(([, text]) => stripAnsi(text)).join("\n")}
        className={`${HEADER_CONTROL} border-zinc-200 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`}
      >
        {label} ▾
      </button>
      {open && (
        <ul
          aria-label="Extension statuses"
          ref={keepInViewport}
          className="absolute left-0 top-full z-20 mt-1 w-max max-w-[min(24rem,calc(100vw-1rem))] rounded-md border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {entries.map(([key, text]) => (
            <li key={key} className="break-words px-3 py-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              <AnsiText text={text} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Light, dark or the system's choice. Inside an element with `role="menu"`. */
export function ThemeChoices({ theme, preference = theme, onToggle, onSetTheme, onDone }: { theme: "light" | "dark"; preference?: Theme; onToggle: () => void; onSetTheme?: (theme: Theme) => void; onDone: () => void }) {
  return (
    <>
      {(["light", "dark", "system"] as const).map((value) => (
        <button
          key={value}
          role="menuitemradio"
          aria-checked={preference === value}
          type="button"
          className="block w-full rounded px-3 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 focus:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
          onClick={() => {
            if (onSetTheme) onSetTheme(value);
            else if (value !== theme) onToggle();
            onDone();
          }}
        >
          {value === "light" ? "Light" : value === "dark" ? "Dark" : "System"}
        </button>
      ))}
    </>
  );
}

function ThemeToggle({ theme, preference = theme, onToggle, onSetTheme }: { theme: "light" | "dark"; preference?: Theme; onToggle: () => void; onSetTheme?: (theme: Theme) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const ref = useClickOutside(() => setOpen(false));
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [open]);
  const label = { light: "Light", dark: "Dark", system: "System" }[preference];
  return (
    <div ref={ref} data-header-action="theme" className="relative" onKeyDown={event => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
      if (open && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
        const current = items.findIndex(item => item.matches(":focus"));
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
    }}>
    <button
      ref={trigger}
      type="button"
      onClick={() => setOpen(value => !value)}
      title={`Theme: ${label}`}
      aria-label={`Theme: ${label}`}
      aria-haspopup="menu"
      aria-expanded={open}
      className={`${HEADER_CONTROL} border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`}
    >
      {preference === "system" ? "◐" : theme === "dark" ? "☾" : "☀"}
    </button>
    {open && <div role="menu" aria-label="Theme" ref={keepInViewport} className="absolute right-0 top-full z-40 mt-2 min-w-32 max-w-[calc(100vw-1rem)] rounded-lg border border-zinc-300 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
      <ThemeChoices theme={theme} preference={preference} onToggle={onToggle} onSetTheme={onSetTheme} onDone={() => { setOpen(false); trigger.current?.focus(); }} />
    </div>}
    </div>
  );
}

/** Settings, given what the header knows: behind its button, or as a phone's page. */
export function HeaderSettings({ page, ...props }: HeaderProps & { page?: { open: boolean; onClose: () => void } }) {
  return (
    <SettingsMenu
      {...(page ? { page } : {})}
      credentials={props.credentials}
      login={props.login}
      onStartLogin={props.onStartLogin}
      onAnswerLogin={props.onAnswerLogin}
      onCancelLogin={props.onCancelLogin}
      onDismissLogin={props.onDismissLogin}
      onLogoutProvider={props.onLogoutProvider}
      gitHostCredential={props.gitHostCredential ?? null}
      {...(props.onSetGitHostCredential ? { onSetGitHostCredential: props.onSetGitHostCredential } : {})}
      {...(props.onRemoveGitHostCredential ? { onRemoveGitHostCredential: props.onRemoveGitHostCredential } : {})}
      extensionPaths={props.extensionPaths}
      configuredExtensionPaths={props.configuredExtensionPaths}
      userExtensionPaths={props.userExtensionPaths}
      extensionLock={props.extensionLock}
      piPackages={props.piPackages ?? null}
      piPackageUpdate={props.piPackageUpdate ?? null}
      {...(props.piPackageEdits ? { piPackageEdits: props.piPackageEdits } : {})}
      canRestartServer={props.canRestartServer ?? false}
      connectPhone={props.connectPhone}
      serverRestarting={props.serverRestarting ?? false}
      {...(props.onCheckPiPackages ? { onCheckPiPackages: props.onCheckPiPackages } : {})}
      {...(props.onGetExtensionDecisions ? { onGetExtensionDecisions: props.onGetExtensionDecisions } : {})}
      {...(props.onWithdrawExtensionDecision ? { onWithdrawExtensionDecision: props.onWithdrawExtensionDecision } : {})}
      {...(props.extensionDecisions !== undefined ? { extensionDecisions: props.extensionDecisions } : {})}
      {...(props.onUpdatePiPackage ? { onUpdatePiPackage: props.onUpdatePiPackage } : {})}
      {...(props.onRestartServer ? { onRestartServer: props.onRestartServer } : {})}
      restartNeeded={props.restartNeeded ?? []}
      tools={props.tools ?? []}
      commands={props.commands ?? []}
      sandbox={props.sandbox}
      // The roots are shown where the interface is about one project; with several
      // offered and open, Settings is about the agent's permissions.
      showRoots={!(props.workspaceControl === "projects" && props.workspaces.filter((w) => !w.sideOf).length > 1)}
      gitUnavailable={props.gitUnavailable}
      userSkillPaths={props.userSkillPaths}
      serverBrowse={props.serverBrowse}
      applyState={props.settingsApply}
      agentResources={props.agentResources}
      agentResourceOperations={props.agentResourceOperations}
      versions={props.versions}
      onBrowseServerPath={props.onBrowseServerPath}
      onCloseServerBrowser={props.onCloseServerBrowser}
      pickerBlocked={props.settingsPickerBlocked}
      onPickerOpened={props.onSettingsPickerOpened}
      onRestartSession={props.onRestartSession}
      onUpdateConfig={props.onUpdateConfig}
      onSuggestAgentResourceClonePath={props.onSuggestAgentResourceClonePath}
      onCloneAgentResourceRepository={props.onCloneAgentResourceRepository}
      onEnrollAgentResourceRepository={props.onEnrollAgentResourceRepository}
      onSetAgentResourceSkills={props.onSetAgentResourceSkills}
      onRemoveAgentResourceRepository={props.onRemoveAgentResourceRepository}
      onRefreshAgentResourceRepositories={props.onRefreshAgentResourceRepositories}
      onUpdateAgentResourceRepository={props.onUpdateAgentResourceRepository}
    />
  );
}

/**
 * Each control says which action it carries (`data-header-action`). The phone layout offers the same
 * ones elsewhere, and a test holds the two against each other: a control added here needs its place
 * there.
 */
export function Header(props: HeaderProps) {
  // Below lg the secondary controls wait behind ⋯, so the bar keeps to one row; opened,
  // they take the rows after it, as themselves — their menus are never clipped.
  const [moreOpen, setMoreOpen] = useState(false);
  const tray = moreOpen ? "contents" : "contents max-lg:hidden";
  const { isStreaming, connected } = props;
  // State rather than a ref: the statuses measure the bar from their own layout effect,
  // which runs before a parent's ref is attached — a ref would still be empty then.
  const [bar, setBar] = useState<HTMLElement | null>(null);

  return (
    // `relative z-30`: the dropdowns below (sessions, tree, git) are absolutely
    // positioned and spill over the content area. Without a stacking context of its
    // own, the header competes there on DOM order alone — and the open FileViewer,
    // declared after it, wins. The menus would open *behind* the file preview.
    <header ref={setBar} className="relative z-30 flex min-w-0 flex-wrap items-center gap-1.5 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
      {/* The workspace affordance comes first: it scopes everything else in this
          bar. Which one appears is the deployment's choice; the project selector
          still renders nothing while a single project is open or on a pinned
          server, and `none` is an embed that offers neither. */}
      {props.workspaceControl === "projects" && (
        <ProjectMenu
          workspace={props.workspace}
          workspaces={props.workspaces}
          locked={props.workspaceLocked}
          onSwitch={props.onSwitchWorkspace}
          onOpen={props.onOpenProject}
          onClose={props.onCloseProject}
          onOpenSide={props.onOpenSideSession}
        />
      )}
      {props.workspaceControl === "root" && props.rootControl && (
        <WorkspaceRootControl
          sandbox={props.rootControl.sandbox}
          browse={props.rootControl.browse}
          applyState={props.rootControl.applyState}
          blocked={props.rootControl.blocked}
          onBrowse={props.rootControl.onBrowse}
          onCloseBrowser={props.rootControl.onCloseBrowser}
          onOpened={props.rootControl.onOpened}
          onSelect={props.rootControl.onSelect}
        />
      )}
      {/* File/repo controls live on the left, the side their panel opens on */}
      <button
        type="button"
        data-header-action="files"
        onClick={props.onToggleSidebar}
        title={props.sidebarOpen ? "Hide files (panel opens on the left)" : "Show files"}
        aria-pressed={props.sidebarOpen}
        className={`${HEADER_CONTROL} ${
          props.sidebarOpen
            ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
            : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
        }`}
      >
        {props.sidebarOpen ? "◧" : "◨"} files
      </button>
      <span className={tray}>
      <button
        type="button"
        data-header-action="outcome"
        onClick={props.onToggleOutcome}
        aria-pressed={props.outcomeOpen}
        title="Review structured workspace Outcome"
        className={`${HEADER_CONTROL} ${
          props.outcomeOpen
            ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
            : props.workspace?.activity === "ready-for-review"
              ? "border-amber-400 text-amber-700 dark:text-amber-300"
              : "border-zinc-300 text-zinc-500 hover:border-zinc-400 dark:border-zinc-800 dark:text-zinc-400"
        }`}
      >
        Outcome{props.workspace?.activity === "ready-for-review" ? " •" : ""}
      </button>
      {props.gitAvailable && (
        <GitMenu
          status={props.gitStatus}
          selected={props.gitSelectedPath}
          log={props.gitLog}
          onFetchLog={props.onFetchGitLog}
          onCloseLog={props.onCloseGitLog}
          onShowCommit={props.onShowCommit}
        />
      )}
      </span>

      {/* The title gives way first: it names the deployment, which the reader knows,
          while the project and the branch beside it say where the agent works. */}
      <span
        title={props.title ?? undefined}
        className="hidden min-w-[2.25rem] shrink-[4] truncate whitespace-nowrap text-lg font-semibold leading-tight tracking-tight sm:block"
        style={{ color: "var(--accent, inherit)" }}
      >
        {props.title ?? "π"}
      </span>

      <ExtensionStatuses statuses={props.statuses} bar={bar} />

      <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-1 sm:gap-1.5">
        <span className={tray}>
        <ConversationFilterMenu filters={props.filters} onFilterChange={props.onFilterChange} />
        {props.onExportConversation && (
          <button
            type="button"
            data-header-action="export"
            onClick={props.onExportConversation}
            disabled={Boolean(props.exportProgress)}
            aria-busy={Boolean(props.exportProgress)}
            title="Save the whole conversation as one HTML file"
            aria-label="Export the conversation as HTML"
            className={`${HEADER_CONTROL} border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 disabled:cursor-progress disabled:opacity-60 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`}
          >
            {props.exportProgress ?? "↓ html"}
          </button>
        )}
        {props.onToggleTerminal && (
          <button
            type="button"
            data-header-action="terminal"
            onClick={props.onToggleTerminal}
            title={props.terminalOpen ? "Close Terminal (Ctrl+`)" : "Open Terminal (Ctrl+`)"}
            aria-pressed={props.terminalOpen}
            className={`${HEADER_CONTROL} ${
              props.terminalOpen
                ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
            }`}
          >
            &gt;_ terminal
          </button>
        )}
        {props.showThemeToggle && <ThemeToggle theme={props.theme} preference={props.themePreference} onSetTheme={props.onSetTheme} onToggle={props.onToggleTheme} />}
        </span>
        <button
          type="button"
          data-header-action="new-session"
          onClick={props.onNewSession}
          title="new session"
          className={`${HEADER_CONTROL} border-emerald-300 text-emerald-700 hover:border-emerald-500 hover:text-emerald-600 dark:border-emerald-900 dark:text-emerald-400 dark:hover:border-emerald-600 dark:hover:text-emerald-300`}
        >
          + new
        </button>
        <span className={tray}>
        <TreeMenu
          tree={props.tree}
          isStreaming={isStreaming}
          onListTree={props.onListTree}
          onNavigate={props.onNavigateTree}
          onFork={props.onForkSession}
        />
        </span>
        <button
          type="button"
          data-header-action="more"
          onClick={() => setMoreOpen((open) => !open)}
          aria-expanded={moreOpen}
          aria-label={moreOpen ? "Fewer controls" : "More controls"}
          title={moreOpen ? "Fewer controls" : "More controls"}
          className={`${HEADER_CONTROL} border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 lg:hidden dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200 ${moreOpen ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
        >
          ⋯
        </button>
        {/* On a phone the session list waits behind ⋯ too: one row has room for no more. */}
        <span className={moreOpen ? "contents" : "contents max-sm:hidden"}>
        <SessionMenu
          sessions={props.sessions}
          sessionSearch={props.sessionSearch}
          sessionId={props.sessionId}
          onSwitchSession={props.onSwitchSession}
          onDeleteSession={props.onDeleteSession}
          onListSessions={props.onListSessions}
          onRenameSession={props.onRenameSession}
          onSearchSessions={props.onSearchSessions}
          onClearSessionSearch={props.onClearSessionSearch}
        />
        </span>
        <span className="contents" data-header-action="settings">
          <HeaderSettings {...props} />
        </span>
        <span
          className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-red-500"}`}
          title={connected ? "connected" : "disconnected"}
        />
      </div>
    </header>
  );
}
