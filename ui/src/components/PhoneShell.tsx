/**
 * The phone layout's frame: the header, the bottom bar and the sheets of actions.
 *
 * The bottom bar, the full-screen surfaces and the grouped actions sheet come from hhaswan's
 * pi-outpost-redesign (MIT). Everything here is drawn from the props the desktop header takes, so an
 * action is offered, refused or absent for the same reasons in both.
 */
import { AnsiText } from "./AnsiText";
import { currentRepository, GitLogList } from "./GitMenu";
import { RowHeightContext } from "./graph/rowHeight";
import { FilterChoices, HeaderSettings, shownStatuses, ThemeChoices, type HeaderProps } from "./Header";
import { Icon, type IconName } from "./Icon";
import { ProjectList } from "./ProjectMenu";
import { BAR_BUTTON, Sheet } from "./Sheet";
import { TreeList } from "./TreeMenu";
import { hiddenCount } from "../conversationFilters";
import { formatTokens, type SessionUsage } from "../util/sessionUsage";
import { workspaceKey } from "../util/workspaceKey";

export type PhoneSurface = "chat" | "files" | "sessions" | "plan" | "terminal";
export type PhoneSheet = "actions" | "projects" | "tree" | "commits" | "filter" | "theme" | "settings" | "sandbox";
export type PhoneAgentState = "offline" | "waiting" | "working" | "ready";

/** What the header says and what marks Chat, from one function so the two cannot disagree. */
export function phoneAgentState({ connected, waiting, working }: { connected: boolean; waiting: boolean; working: boolean }): PhoneAgentState {
  if (!connected) return "offline";
  if (waiting) return "waiting";
  return working ? "working" : "ready";
}

const STATE: Record<PhoneAgentState, { label: string; dot: string; text: string }> = {
  offline: { label: "Not connected", dot: "bg-red-500", text: "font-medium text-red-700 dark:text-red-400" },
  waiting: { label: "Waiting for you", dot: "bg-amber-500", text: "font-medium text-amber-700 dark:text-amber-400" },
  working: { label: "Working…", dot: "bg-blue-600 animate-pulse motion-reduce:animate-none dark:bg-blue-400", text: "" },
  ready: { label: "Ready", dot: "bg-emerald-500", text: "" },
};

export function PhoneHeader({ header, session, state, onOpen }: { header: HeaderProps; session: string; state: PhoneAgentState; onOpen: (sheet: PhoneSheet) => void }) {
  const { workspace, workspaces } = header;
  const choosable = header.workspaceControl === "projects" && !header.workspaceLocked && workspace !== null;
  const elsewhere = workspace ? workspaces.filter((other) => other.needsAttention && workspaceKey(other) !== workspaceKey(workspace)).length : 0;
  const { label, dot, text } = STATE[state];
  const project = workspace ? (workspace.sideOf ? (workspace.label ?? workspace.name) : workspace.name) : null;

  const where = (
    <>
      <span aria-hidden="true" title={state === "offline" ? "disconnected" : "connected"} className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-tight">{session}</span>
        <span className="flex gap-1.5 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400">
          {project && (
            <>
              <span className="min-w-0 truncate">{project}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className={`shrink-0 ${text}`}>{label}</span>
        </span>
      </span>
      {elsewhere > 0 && (
        <span className="shrink-0 rounded-full bg-amber-700 px-1.5 text-xs font-semibold leading-5 text-white">
          {elsewhere}
          <span className="sr-only"> other {elsewhere === 1 ? "project needs" : "projects need"} you</span>
        </span>
      )}
    </>
  );

  return (
    <header className="flex shrink-0 items-center border-b border-zinc-200 py-1 pl-3 pr-1 dark:border-zinc-800">
      {choosable ? (
        <button type="button" data-header-action="project" aria-haspopup="dialog" onClick={() => onOpen("projects")} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 text-left">
          {where}
          <Icon name="down" className="h-4 w-4 text-zinc-500" />
        </button>
      ) : (
        <div className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5">{where}</div>
      )}
      <button type="button" aria-label="More actions" aria-haspopup="dialog" onClick={() => onOpen("actions")} className={BAR_BUTTON}>
        <Icon name="more" />
      </button>
    </header>
  );
}

/** The agent's state for assistive technology: outside the header, which leaves while a file is read. */
export function PhoneStateAnnouncer({ state }: { state: PhoneAgentState }) {
  return (
    <span role="status" aria-label="Agent" className="sr-only">
      {STATE[state].label}
    </span>
  );
}

export function PhoneNav({
  surface,
  onSelect,
  waitingElsewhere,
  plan,
  terminal,
}: {
  surface: PhoneSurface;
  onSelect: (surface: PhoneSurface) => void;
  /** A request waits for the user and something covers it. */
  waitingElsewhere: boolean;
  plan: { done: number; total: number } | null;
  terminal: boolean;
}) {
  const entries: { id: PhoneSurface; label: string; icon: IconName; action?: string }[] = [
    { id: "chat", label: "Chat", icon: "chat" },
    { id: "files", label: "Files", icon: "files", action: "files" },
    { id: "sessions", label: "Sessions", icon: "sessions", action: "sessions" },
    { id: "plan", label: "Plan", icon: "plan" },
    ...(terminal ? [{ id: "terminal" as const, label: "Terminal", icon: "terminal" as const, action: "terminal" }] : []),
  ];
  return (
    <nav aria-label="Primary" className="flex shrink-0 border-t border-zinc-200 px-1.5 py-1 dark:border-zinc-800">
      {entries.map(({ id, label, icon, action }) => {
        const asks = id === "chat" && waitingElsewhere;
        const progress = id === "plan" && plan ? `${plan.done}/${plan.total}` : null;
        return (
          <button
            key={id}
            type="button"
            data-header-action={action}
            aria-current={surface === id ? "page" : undefined}
            aria-label={asks ? "Chat, the agent is waiting for you" : progress ? `Plan, ${plan!.done} of ${plan!.total} done` : label}
            onClick={() => onSelect(id)}
            className={`flex min-h-[50px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-medium ${
              surface === id ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <span className="relative">
              <Icon name={icon} />
              {(asks || progress) && (
                <span data-testid={asks ? "chat-mark" : undefined} className={`absolute -top-1.5 left-4 rounded-full px-1.5 text-[11px] font-semibold leading-4 text-white ${asks ? "bg-amber-700" : "bg-emerald-700"}`}>
                  {asks ? "!" : progress}
                </span>
              )}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}

function Action({ name, icon, label, detail, onClick, disabled, busy }: { name: string; icon: IconName; label: string; detail?: string | null; onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      data-header-action={name}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left text-base hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
    >
      <span className="text-zinc-500 dark:text-zinc-400">
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        {label}
        {detail && <span className="block truncate text-sm text-zinc-600 dark:text-zinc-400">{detail}</span>}
      </span>
    </button>
  );
}

/** What the model row of the wider layouts shows and opens, for which a phone's has no room. */
interface PhoneAnalysis {
  usage: SessionUsage;
  onAnalyse: () => void;
}

const GROUP = "px-4 pb-1 pt-3.5 text-sm font-medium text-zinc-600 dark:text-zinc-400";
const GRAPH = "py-1 [--tree-off:#e4e4e7] dark:[--tree-off:#3f3f46]";
const PREFERENCE = { light: "Light", dark: "Dark", system: "Same as the system" } as const;

function Actions({ header, usage, onAnalyse, onOpen, onClose }: PhoneAnalysis & { header: HeaderProps; onOpen: (sheet: PhoneSheet) => void; onClose: () => void }) {
  const hidden = hiddenCount(header.filters);
  const repository = header.gitAvailable ? currentRepository(header.gitStatus, header.gitSelectedPath) : null;
  const statuses = shownStatuses(header.statuses);
  const then = (act: () => void) => () => {
    onClose();
    act();
  };
  return (
    <Sheet title="Actions" onClose={onClose}>
      <h3 className={GROUP}>Conversation</h3>
      <Action name="new-session" icon="add" label="Start a new session" onClick={then(header.onNewSession)} />
      <Action name="tree" icon="tree" label="Go back to an earlier point" onClick={() => onOpen("tree")} />
      <Action name="outcome" icon="outcome" label="Review the outcome" detail={header.workspace?.activity === "ready-for-review" ? "Ready for review" : null} onClick={then(header.onToggleOutcome)} />
      <Action name="analysis" icon="analysis" label="Analyse the session" detail={usage.totalTokens > 0 ? `${formatTokens(usage.totalTokens)} tokens used` : null} onClick={then(onAnalyse)} />
      {header.onExportConversation && (
        // Stays open: the export takes a while, and says where it is here.
        <Action name="export" icon="export" label="Export as HTML" detail={header.exportProgress} busy={Boolean(header.exportProgress)} disabled={Boolean(header.exportProgress)} onClick={header.onExportConversation} />
      )}
      {repository && (
        <Action
          name="commits"
          icon="commits"
          label="Browse commits"
          detail={repository.current ? `${repository.prefix}${repository.label}${repository.counts}` : "Open a file or folder of a repository first"}
          disabled={repository.current === null}
          onClick={() => onOpen("commits")}
        />
      )}
      <h3 className={GROUP}>Display</h3>
      <Action name="filter" icon="filter" label="Choose what is shown" detail={hidden > 0 ? `${hidden} hidden` : null} onClick={() => onOpen("filter")} />
      {header.showThemeToggle && <Action name="theme" icon="theme" label="Change the theme" detail={PREFERENCE[header.themePreference ?? header.theme]} onClick={() => onOpen("theme")} />}
      <Action name="settings" icon="settings" label="Open settings" onClick={() => onOpen("settings")} />
      {statuses.length > 0 && (
        <div data-header-action="statuses">
          <h3 className={GROUP}>From extensions</h3>
          <ul aria-label="Extension statuses" className="px-4 pb-2 text-sm text-zinc-700 dark:text-zinc-300">
            {statuses.map(([key, text]) => (
              <li key={key} className="break-words py-1.5">
                <AnsiText text={text} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="h-3" />
    </Sheet>
  );
}

/** Whichever sheet is open. Settings is always mounted: its dialogs outlive its own page. */
export function PhoneSheets({ header, sheet, usage, onAnalyse, onOpen, onClose }: PhoneAnalysis & { header: HeaderProps; sheet: PhoneSheet | null; onOpen: (sheet: PhoneSheet) => void; onClose: () => void }) {
  const repository = sheet === "commits" ? currentRepository(header.gitStatus, header.gitSelectedPath).current : null;
  return (
    <RowHeightContext.Provider value={44}>
      {sheet === "actions" && <Actions header={header} usage={usage} onAnalyse={onAnalyse} onOpen={onOpen} onClose={onClose} />}
      {sheet === "projects" && header.workspace && (
        <Sheet title="Projects" onClose={onClose}>
          <div role="menu" aria-label="Projects" className="p-2">
            <ProjectList workspace={header.workspace} workspaces={header.workspaces} onSwitch={header.onSwitchWorkspace} onOpen={header.onOpenProject} onClose={header.onCloseProject} onOpenSide={header.onOpenSideSession} onDone={onClose} />
          </div>
        </Sheet>
      )}
      {sheet === "tree" && (
        <Sheet title="Go back to an earlier point" onClose={onClose} onBack={() => onOpen("actions")}>
          <div className={GRAPH}>
            <TreeList tree={header.tree} isStreaming={header.isStreaming} onListTree={header.onListTree} onNavigate={header.onNavigateTree} onFork={header.onForkSession} onDone={onClose} />
          </div>
        </Sheet>
      )}
      {sheet === "commits" && (
        <Sheet title="Commits" onClose={onClose} onBack={() => onOpen("actions")}>
          <div className={GRAPH}>
            {repository ? (
              <GitLogList current={repository} log={header.gitLog} onFetchLog={header.onFetchGitLog} onCloseLog={header.onCloseGitLog} onShowCommit={header.onShowCommit} onDone={onClose} />
            ) : (
              <p className="px-4 py-3 text-sm text-zinc-600 dark:text-zinc-400">No repository is selected.</p>
            )}
          </div>
        </Sheet>
      )}
      {sheet === "filter" && (
        <Sheet title="Choose what is shown" onClose={onClose} onBack={() => onOpen("actions")}>
          <div role="menu" aria-label="Shown in the conversation" className="phone-menu py-1">
            <FilterChoices filters={header.filters} onFilterChange={header.onFilterChange} />
          </div>
        </Sheet>
      )}
      {sheet === "theme" && (
        <Sheet title="Theme" onClose={onClose} onBack={() => onOpen("actions")}>
          <div role="menu" aria-label="Theme" className="phone-menu py-1">
            <ThemeChoices theme={header.theme} preference={header.themePreference} onToggle={header.onToggleTheme} onSetTheme={header.onSetTheme} onDone={onClose} />
          </div>
        </Sheet>
      )}
      <HeaderSettings {...header} page={{ open: sheet === "settings", onClose }} />
    </RowHeightContext.Provider>
  );
}
