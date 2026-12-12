import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { hiddenCount } from "../conversationFilters";
import { useClickOutside } from "../util/clickOutside";
import { keepInViewport } from "../util/keepInViewport";
import { currentRepository, GitLogList } from "./GitMenu";
import { FilterChoices, ThemeChoices, type HeaderProps } from "./Header";
import { HEADER_CONTROL } from "./headerControl";
import { Icon, type IconName } from "./Icon";
import { TreeMenu } from "./TreeMenu";

type View = "menu" | "tree" | "filter" | "theme" | "commits";

const TITLE = {
  tree: "Go back to an earlier point",
  filter: "Choose what is shown",
  theme: "Change the theme",
  commits: "Browse commits",
} as const;

const THEME = { light: "Light", dark: "Dark", system: "System" } as const;

function Item({ action, icon, label, detail, onClick, disabled, busy, narrowOnly }: { action: string; icon: IconName; label: string; detail?: string | null; onClick: () => void; disabled?: boolean; busy?: boolean; narrowOnly?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      data-header-action={action}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:opacity-60 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800 ${narrowOnly ? "sm:hidden" : ""}`}
    >
      <span className="text-zinc-500 dark:text-zinc-400">
        <Icon name={icon} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      {detail && <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{detail}</span>}
    </button>
  );
}

/**
 * The conversation's less frequent actions, under the names the phone layout gives them.
 * A choice opens in place of the list, with the way back to it.
 */
export function HeaderMore(props: HeaderProps) {
  const [view, setView] = useState<View | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ref = useClickOutside(() => setView(null));
  const hidden = hiddenCount(props.filters);
  const repository = props.gitAvailable ? currentRepository(props.gitStatus, props.gitSelectedPath).current : null;
  const close = () => {
    setView(null);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (view === null) return;
    const panel = ref.current;
    (panel?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? panel?.querySelector<HTMLElement>("[data-first]") ?? panel?.querySelector<HTMLElement>('[role="menuitem"]'))?.focus();
  }, [view, ref]);

  function onKeyDown(event: KeyboardEvent) {
    if (view === null) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    if (view === "tree" || view === "commits" || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? []).filter((item) => getComputedStyle(item).display !== "none");
    const at = items.findIndex((item) => item.matches(":focus"));
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (at + (event.key === "ArrowDown" ? 1 : at === -1 ? 0 : -1) + items.length) % items.length;
    items[next]?.focus();
  }

  const choice: Record<Exclude<View, "menu">, ReactNode> = {
    tree: <TreeMenu tree={props.tree} isStreaming={props.isStreaming} onListTree={props.onListTree} onNavigate={props.onNavigateTree} onFork={props.onForkSession} onDone={close} />,
    filter: <FilterChoices filters={props.filters} onFilterChange={props.onFilterChange} />,
    theme: <ThemeChoices theme={props.theme} preference={props.themePreference} onToggle={props.onToggleTheme} onSetTheme={props.onSetTheme} onDone={close} />,
    commits: repository && <GitLogList current={repository} log={props.gitLog} onFetchLog={props.onFetchGitLog} onCloseLog={props.onCloseGitLog} onShowCommit={props.onShowCommit} onDone={close} />,
  };
  const wide = view === "tree" || view === "commits";

  return (
    <div ref={ref} data-header-action="more" className="relative" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setView((current) => (current === null ? "menu" : null))}
        aria-haspopup="menu"
        aria-expanded={view !== null}
        aria-busy={Boolean(props.exportProgress) || undefined}
        aria-label={hidden > 0 ? `More actions, ${hidden} hidden in the conversation` : "More actions"}
        title={props.exportProgress ? `Exporting: ${props.exportProgress}` : "More actions"}
        className={`${HEADER_CONTROL} ${
          view !== null || hidden > 0
            ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
            : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
        }`}
      >
        <Icon name="more" className="h-4 w-4" />
        {/* Readable while closed: "am I looking at all of it?" must not need the menu. */}
        {hidden > 0 && <span>{hidden} hidden</span>}
      </button>
      {view === "menu" && (
        <div role="menu" aria-label="More actions" ref={keepInViewport} className="absolute right-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-1rem)] rounded-lg border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <Item action="tree" icon="tree" label={TITLE.tree} onClick={() => setView("tree")} />
          {repository && <Item action="commits" icon="commits" label={TITLE.commits} onClick={() => setView("commits")} narrowOnly />}
          <Item action="filter" icon="filter" label={TITLE.filter} detail={hidden > 0 ? `${hidden} hidden` : null} onClick={() => setView("filter")} />
          {props.onExportConversation && (
            // Stays open: the export takes a while, and says where it is here.
            <Item action="export" icon="export" label="Export as HTML" detail={props.exportProgress} busy={Boolean(props.exportProgress)} disabled={Boolean(props.exportProgress)} onClick={props.onExportConversation} />
          )}
          {props.showThemeToggle && <Item action="theme" icon="theme" label={TITLE.theme} detail={THEME[props.themePreference ?? props.theme]} onClick={() => setView("theme")} />}
        </div>
      )}
      {view !== null && view !== "menu" && (
        <div ref={keepInViewport} className={`absolute right-0 top-full z-40 mt-1 flex max-h-[70vh] max-w-[calc(100vw-1rem)] flex-col rounded-lg border border-zinc-200 bg-white shadow-xl [--tree-off:#e4e4e7] dark:border-zinc-700 dark:bg-zinc-900 dark:[--tree-off:#3f3f46] ${wide ? "w-[32rem]" : "w-72"}`}>
          <div className="flex shrink-0 items-center gap-1 border-b border-zinc-200 p-1 dark:border-zinc-800">
            <button type="button" data-first="" onClick={() => setView("menu")} aria-label="Back to more actions" className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100">
              <Icon name="back" className="h-4 w-4" />
            </button>
            <span className="text-[13px] font-medium text-zinc-800 dark:text-zinc-200">{TITLE[view]}</span>
          </div>
          {wide ? choice[view] : <div role="menu" aria-label={TITLE[view]} className="p-1">{choice[view]}</div>}
        </div>
      )}
    </div>
  );
}
