import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import type { SessionSummary, WorkPlan } from "@pi-outpost/shared";
import { Header } from "./Header";

function session(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    path: "/sessions/a.jsonl",
    id: "a",
    firstMessage: "how do I start?",
    modified: "2026-08-01T10:00:00.000Z",
    messageCount: 4,
    ...overrides,
  };
}

const SESSIONS = [
  session(),
  session({ path: "/sessions/b.jsonl", id: "b", name: "refactor the parser", firstMessage: "split it up", messageCount: 12 }),
];

type Props = React.ComponentProps<typeof Header>;

function setup(overrides: Partial<Props> = {}) {
  const handlers = {
    onUpdateConfig: vi.fn(),
    onSuggestAgentResourceClonePath: vi.fn(),
    onCloneAgentResourceRepository: vi.fn(),
    onEnrollAgentResourceRepository: vi.fn(),
    onRefreshAgentResourceRepositories: vi.fn(),
    onUpdateAgentResourceRepository: vi.fn(),
    onBrowseServerPath: vi.fn(),
    onCloseServerBrowser: vi.fn(),
    onToggleSidebar: vi.fn(),
    onTogglePlan: vi.fn(),
    onFilterChange: vi.fn(),
    onToggleTheme: vi.fn(),
    onNewSession: vi.fn(),
    onSwitchSession: vi.fn(),
    onDeleteSession: vi.fn(),
    onListSessions: vi.fn(),
    onRenameSession: vi.fn(),
    onSearchSessions: vi.fn(),
    onClearSessionSearch: vi.fn(),
    onListTree: vi.fn(),
    onNavigateTree: vi.fn(),
    onForkSession: vi.fn(),
    onFetchGitLog: vi.fn(),
    onCloseGitLog: vi.fn(),
    onShowCommit: vi.fn(),
  };
  const props: Props = {
    sessions: SESSIONS,
    sessionSearch: null,
    sessionId: "a",
    tree: null,
    isStreaming: false,
    connected: true,
    workspace: null,
    workspaces: [],
    workspaceLocked: false,
    workspaceControl: "projects",
    gitSelectedPath: null,
    onSwitchWorkspace: vi.fn(),
    onOpenProject: vi.fn(),
    onCloseProject: vi.fn(),
    theme: "light",
    showThemeToggle: true,
    statuses: {},
    sidebarOpen: false,
    workPlan: null,
    planOpen: false,
    filters: { tools: true, reasoning: true, steps: false },
    gitAvailable: false,
    gitStatus: null,
    gitUnavailable: null,
    gitLog: null,
    extensionPaths: [],
    configuredExtensionPaths: [],
    userExtensionPaths: [],
    extensionLock: false,
    sandbox: null,
    userSkillPaths: [],
    serverBrowse: null,
    settingsApply: null,
    agentResources: null,
    agentResourceOperations: { clonePath: null, preview: null, enrollment: null, refresh: null, updates: {}, skills: {}, removals: {} },
    ...handlers,
    ...overrides,
  };
  const view = render(<Header {...props} />);
  const rerenderWith = (next: Partial<Props>) => view.rerender(<Header {...props} {...next} />);
  return { ...handlers, ...view, rerenderWith };
}

const openSessions = () => fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
const searchBox = () => screen.getByRole("searchbox", { name: "Search sessions" });
const entry = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
/** Opens the ⋯ menu, and one of its choices when named. */
function openMore(choice?: string) {
  fireEvent.click(screen.getByRole("button", { name: /^More actions/ }));
  if (choice) fireEvent.click(entry(choice));
}

describe("Header", () => {
  let confirmSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    confirmSpy.mockRestore();
  });

  describe("chrome", () => {
    it("shows the title when one is branded", () => {
      setup({ title: "π dev" });
      expect(screen.getByText("π dev")).toBeInTheDocument();
    });

    it("renders extension statuses verbatim", () => {
      setup({ statuses: { omni: "OmniRoute ✓", other: "2 jobs" } });
      expect(screen.getByText("OmniRoute ✓")).toBeInTheDocument();
      expect(screen.getByText("2 jobs")).toBeInTheDocument();
    });

    it("renders ANSI status colours and resets while keeping the tooltip plain", () => {
      const { container } = setup({ statuses: { lint: "\u001b[32;1mReady\u001b[0m plain", empty: "\u001b[31m\u001b[0m" } });
      expect(screen.getByText("Ready")).toHaveStyle({ color: "#16a34a", fontWeight: 600 });
      expect(screen.getByText("plain").style.color).toBe("");
      expect(screen.getByTitle("Ready plain")).toBeInTheDocument();
      expect(container.querySelectorAll("[data-status-text]")).toHaveLength(1);
      expect(container.textContent).not.toContain("\u001b");
    });

    // openlore: scenario=EveryControlIsOneHeight spec=components
    it("EveryControlIsOneHeight: every control in the bar is one height and never wraps", () => {
      const { container } = setup({
        title: "π dev",
        statuses: { omni: "OmniRoute ✓", other: "2 jobs" },
        gitAvailable: true,
        gitStatus: { repos: [{ repo: "", branch: "feat/a-long-branch", ahead: 0, behind: 0 }], files: {} },
        workspaceControl: "projects",
        workspace: { root: "/srv/alpha", name: "a-project-with-a-long-name", activity: "idle", needsAttention: false },
        workspaces: [{ root: "/srv/alpha", name: "a-project-with-a-long-name", activity: "idle", needsAttention: false }],
        onExportConversation: vi.fn(),
        onToggleTerminal: vi.fn(),
      } as Partial<Props>);
      const header = container.querySelector("header")!;
      // Everything the bar itself shows: its buttons, and the statuses' boxes — not the
      // items of a menu, which open below it.
      const controls = [...header.querySelectorAll<HTMLElement>("button, [data-status-text]")]
        .map((element) => (element.matches("[data-status-text]") ? element.parentElement! : element))
        .filter((element) => element.closest('[role="menu"], ul, [role="dialog"]') === null);
      expect(controls.length).toBeGreaterThanOrEqual(11);
      // Named by their labels, so a failure says which control broke the row.
      const offRow = controls.filter((control) => !control.className.includes("h-7") || !control.className.includes("whitespace-nowrap")).map((control) => control.textContent);
      expect(offRow).toEqual([]);
    });

    // openlore: scenario=ALongLabelIsCutNotWrapped spec=components
    it("ALongLabelIsCutNotWrapped: a project or branch too long is cut, with its full name on hover", () => {
      const { container } = setup({
        gitAvailable: true,
        gitStatus: { repos: [{ repo: "", branch: "feat/a-long-branch", ahead: 0, behind: 0 }], files: {} },
        workspaceControl: "projects",
        workspace: { root: "/srv/alpha", name: "a-project-with-a-long-name", activity: "idle", needsAttention: false },
        workspaces: [{ root: "/srv/alpha", name: "a-project-with-a-long-name", activity: "idle", needsAttention: false }],
      } as Partial<Props>);
      const project = screen.getByRole("button", { name: /a-project-with-a-long-name/ });
      expect(project.title).toContain("a-project-with-a-long-name");
      expect(within(project).getByText("a-project-with-a-long-name").className).toContain("truncate");
      const branch = [...container.querySelectorAll("header button")].find((button) => button.textContent?.includes("feat/a-long-branch"))!;
      expect(branch.querySelector(".truncate")?.textContent).toContain("feat/a-long-branch");
    });

    describe("statuses that do not fit", () => {
      // jsdom lays nothing out: the bar's widths are given, and the observer that
      // watches it is driven by hand.
      let barWidth = 800;
      let contentWidth = 1200;
      let resized: (() => void) | undefined;
      beforeEach(() => {
        barWidth = 800;
        contentWidth = 1200;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
          return this.tagName === "HEADER" ? barWidth : 0;
        });
        vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
          return this.tagName === "HEADER" ? contentWidth : 0;
        });
        vi.stubGlobal(
          "ResizeObserver",
          class {
            constructor(callback: () => void) {
              resized = callback;
            }
            observe() {}
            disconnect() {}
          },
        );
      });
      afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
      });

      // openlore: scenario=StatusesFoldWhenTheyDoNotFit spec=components
      it("StatusesFoldWhenTheyDoNotFit: fold into one control that lists them in full, closed by Escape", () => {
        setup({ statuses: { omni: "OmniRoute: falling back to the secondary provider", other: "2 jobs" } });
        expect(screen.queryByText("2 jobs")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /2 statuses/ }));
        const list = screen.getByRole("list", { name: "Extension statuses" });
        expect(within(list).getByText("OmniRoute: falling back to the secondary provider")).toBeInTheDocument();
        expect(within(list).getByText("2 jobs")).toBeInTheDocument();
        fireEvent.keyDown(list, { key: "Escape" });
        expect(screen.queryByRole("list", { name: "Extension statuses" })).toBeNull();
      });

      // openlore: scenario=StatusesUnfoldWhenRoomReturns spec=components
      it("StatusesUnfoldWhenRoomReturns: come back inline once the bar has grown well past where they folded, with the list closed", () => {
        setup({ statuses: { omni: "OmniRoute ✓", other: "2 jobs" } });
        fireEvent.click(screen.getByRole("button", { name: /2 statuses/ }));
        // A few pixels more is not enough: a bar on the edge must not flicker.
        barWidth = 820;
        act(() => resized?.());
        expect(screen.getByRole("button", { name: /2 statuses/ })).toBeInTheDocument();
        barWidth = 1400;
        contentWidth = 1400;
        act(() => resized?.());
        expect(screen.getByText("OmniRoute ✓")).toBeInTheDocument();
        expect(screen.queryByRole("list", { name: "Extension statuses" })).toBeNull();
      });

      // openlore: scenario=FoldedStatusesStayOpenWhileTheyUpdate spec=components
      it("FoldedStatusesStayOpenWhileTheyUpdate: an open list survives a status ticking, being set and being cleared", () => {
        const { rerenderWith } = setup({ statuses: { omni: "OmniRoute ✓", timer: "0:01" } });
        fireEvent.click(screen.getByRole("button", { name: /2 statuses/ }));
        const list = () => screen.getByRole("list", { name: "Extension statuses" });

        rerenderWith({ statuses: { omni: "OmniRoute ✓", timer: "0:02" } });
        expect(within(list()).getByText("0:02")).toBeInTheDocument();

        rerenderWith({ statuses: { omni: "OmniRoute ✓", timer: "0:03", jobs: "2 jobs" } });
        expect(within(list()).getByText("2 jobs")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /3 statuses/ })).toHaveAttribute("aria-expanded", "true");

        rerenderWith({ statuses: { omni: "OmniRoute ✓", timer: "0:04", jobs: "" } });
        expect(within(list()).queryByText("2 jobs")).toBeNull();
        expect(within(list()).getByText("0:04")).toBeInTheDocument();
      });
    });

    it("ChooseSystemTheme: offers Light, Dark and System with the current preference marked", () => {
      const onSetTheme = vi.fn();
      setup({ theme: "dark", themePreference: "system", onSetTheme });
      openMore("Change the theme");
      expect(screen.getByRole("menuitemradio", { name: "System" })).toHaveAttribute("aria-checked", "true");
      fireEvent.click(screen.getByRole("menuitemradio", { name: "System" }));
      expect(onSetTheme).toHaveBeenCalledWith("system");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("offers the theme only when branding allows it, with the current one on its entry", () => {
      const { rerenderWith, onToggleTheme } = setup({ theme: "light" });
      openMore();
      expect(entry("Change the theme")).toHaveTextContent("Light");
      fireEvent.click(entry("Change the theme"));
      fireEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));
      expect(onToggleTheme).toHaveBeenCalled();
      rerenderWith({ showThemeToggle: false });
      openMore();
      expect(screen.queryByRole("menuitem", { name: /theme/ })).toBeNull();
    });

    it("shows the branch chip only when git is available", () => {
      const { rerenderWith } = setup({ gitAvailable: false });
      expect(screen.queryByRole("button", { name: /⎇/ })).not.toBeInTheDocument();
      rerenderWith({ gitAvailable: true, gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: {} } });
      expect(screen.getByRole("button", { name: /main/ })).toBeInTheDocument();
    });

    it("starts a new session", () => {
      const { onNewSession } = setup();
      fireEvent.click(screen.getByRole("button", { name: "New session" }));
      expect(onNewSession).toHaveBeenCalled();
    });
  });

  describe("the session menu", () => {
    it("says where a conversation open in another session is, and offers no delete for it", () => {
      const held = session({ path: "/sessions/c.jsonl", id: "c", name: "held elsewhere", liveIn: "fix typo (alpha)" });
      const { onSwitchSession } = setup({ sessions: [...SESSIONS, held] });
      openSessions();
      const row = screen.getByText("held elsewhere").closest("div.group") as HTMLElement;
      expect(within(row).getByTestId("session-live-in")).toHaveTextContent("open in fix typo (alpha)");
      expect(within(row).queryByRole("button", { name: "Delete session" })).toBeNull();
      // Still clickable: the server refuses it and says where it is open.
      fireEvent.click(within(row).getByText("held elsewhere"));
      expect(onSwitchSession).toHaveBeenCalledWith("/sessions/c.jsonl", "held elsewhere");
    });

    it("asks for the list when it opens, from a clean slate", () => {
      const { onListSessions, onClearSessionSearch } = setup();
      openSessions();
      expect(onListSessions).toHaveBeenCalled();
      expect(onClearSessionSearch).toHaveBeenCalled();
    });

    it("lists sessions by name, falling back to the first message", () => {
      setup();
      openSessions();
      expect(screen.getByText("refactor the parser")).toBeInTheDocument();
      expect(screen.getByText("how do I start?")).toBeInTheDocument();
    });

    it("marks the current session", () => {
      setup({ sessionId: "b" });
      openSessions();
      expect(screen.getByText(/· current/)).toBeInTheDocument();
    });

    it("switches session and closes, naming the conversation for the wait", () => {
      const { onSwitchSession } = setup();
      openSessions();
      fireEvent.click(screen.getByText("refactor the parser"));
      expect(onSwitchSession).toHaveBeenCalledWith("/sessions/b.jsonl", "refactor the parser");
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    });

    // openlore: scenario=TheCurrentSessionIsNotReopened spec=session-change-feedback
    it("TheCurrentSessionIsNotReopened: closes on the current session without opening it again", () => {
      // Opening it again would rebuild the session, every extension reloaded, for nothing.
      const { onSwitchSession } = setup({ sessionId: "b" });
      openSessions();
      fireEvent.click(screen.getByText("refactor the parser"));
      expect(onSwitchSession).not.toHaveBeenCalled();
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    });

    it("says when there is nothing saved", () => {
      setup({ sessions: [] });
      openSessions();
      expect(screen.getByText("no saved sessions")).toBeInTheDocument();
    });

    it("says it is loading rather than claiming there is nothing", () => {
      setup({ sessions: null });
      openSessions();
      expect(screen.getByText("loading…")).toBeInTheDocument();
    });

    it("closes when the pointer goes down outside", () => {
      setup();
      openSessions();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    });
  });

  describe("deleting", () => {
    it("asks before deleting", () => {
      const { onDeleteSession } = setup();
      openSessions();
      fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
      expect(confirmSpy).toHaveBeenCalled();
      expect(onDeleteSession).toHaveBeenCalledWith("/sessions/b.jsonl");
    });

    it("does nothing when the prompt is declined", () => {
      confirmSpy.mockReturnValue(false);
      const { onDeleteSession } = setup();
      openSessions();
      fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
      expect(onDeleteSession).not.toHaveBeenCalled();
    });

    it("offers no delete for the session you are in", () => {
      setup({ sessionId: "a" });
      openSessions();
      // Only the other session can be deleted
      expect(screen.getAllByRole("button", { name: "Delete session" })).toHaveLength(1);
    });
  });

  describe("renaming", () => {
    it("commits a new name on Enter", () => {
      const { onRenameSession } = setup();
      openSessions();
      fireEvent.click(screen.getAllByRole("button", { name: "Rename session" })[0]);
      const field = screen.getByRole("textbox", { name: "Session name" });
      fireEvent.change(field, { target: { value: "onboarding notes" } });
      fireEvent.keyDown(field, { key: "Enter" });
      expect(onRenameSession).toHaveBeenCalledWith("/sessions/a.jsonl", "onboarding notes");
    });

    it("starts from the existing name", () => {
      setup();
      openSessions();
      fireEvent.click(screen.getAllByRole("button", { name: "Rename session" })[1]);
      expect(screen.getByRole("textbox", { name: "Session name" })).toHaveValue("refactor the parser");
    });

    it("clears the name when committed empty", () => {
      const { onRenameSession } = setup();
      openSessions();
      fireEvent.click(screen.getAllByRole("button", { name: "Rename session" })[1]);
      const field = screen.getByRole("textbox", { name: "Session name" });
      fireEvent.change(field, { target: { value: "" } });
      fireEvent.keyDown(field, { key: "Enter" });
      expect(onRenameSession).toHaveBeenCalledWith("/sessions/b.jsonl", "");
    });

    it("abandons the rename on Escape", () => {
      const { onRenameSession } = setup();
      openSessions();
      fireEvent.click(screen.getAllByRole("button", { name: "Rename session" })[0]);
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Session name" }), { key: "Escape" });
      expect(onRenameSession).not.toHaveBeenCalled();
      expect(screen.queryByRole("textbox", { name: "Session name" })).not.toBeInTheDocument();
    });
  });

  describe("searching sessions", () => {
    it("ignores a query too short to be worth a server scan", () => {
      const { onSearchSessions } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "a" } });
      act(() => void vi.advanceTimersByTime(500));
      expect(onSearchSessions).not.toHaveBeenCalled();
    });

    it("searches after a pause, not on every keystroke", () => {
      const { onSearchSessions } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      expect(onSearchSessions).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(500));
      expect(onSearchSessions).toHaveBeenCalledWith("par");
    });

    it("keeps waiting rather than calling a query a miss mid-flight", () => {
      setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      act(() => void vi.advanceTimersByTime(500));
      expect(screen.getByText("loading…")).toBeInTheDocument();
      expect(screen.queryByText("no matches")).not.toBeInTheDocument();
    });

    it("ignores results belonging to an older query", () => {
      const { rerenderWith } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      rerenderWith({ sessionSearch: { status: "loaded", query: "old", requestId: "s0", results: [] } });
      expect(screen.getByText("loading…")).toBeInTheDocument();
    });

    it("shows matches with the excerpt that explains them", () => {
      const { rerenderWith } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      const hit = session({ path: "/sessions/b.jsonl", id: "b", name: "refactor the parser", snippet: "…split the parser…" });
      rerenderWith({ sessionSearch: { status: "loaded", query: "par", requestId: "s1", results: [hit] } });
      expect(screen.getByText("…split the parser…")).toBeInTheDocument();
    });

    it("says a search found nothing, distinctly from an empty library", () => {
      const { rerenderWith } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "zzz" } });
      rerenderWith({ sessionSearch: { status: "loaded", query: "zzz", requestId: "s1", results: [] } });
      expect(screen.getByText("no matches")).toBeInTheDocument();
    });

    it("re-runs the search after a rename, since results are a server snapshot", () => {
      const { rerenderWith, onSearchSessions } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      const hit = session({ path: "/sessions/b.jsonl", id: "b", name: "refactor the parser" });
      rerenderWith({ sessionSearch: { status: "loaded", query: "par", requestId: "s1", results: [hit] } });
      act(() => void vi.advanceTimersByTime(500));
      onSearchSessions.mockClear();

      fireEvent.click(screen.getByRole("button", { name: "Rename session" }));
      const field = screen.getByRole("textbox", { name: "Session name" });
      fireEvent.change(field, { target: { value: "parser work" } });
      fireEvent.keyDown(field, { key: "Enter" });
      expect(onSearchSessions).toHaveBeenCalledWith("par");
    });

    it("drops the search when the box is emptied", () => {
      const { onClearSessionSearch } = setup();
      openSessions();
      fireEvent.change(searchBox(), { target: { value: "par" } });
      onClearSessionSearch.mockClear();
      fireEvent.change(searchBox(), { target: { value: "" } });
      expect(onClearSessionSearch).toHaveBeenCalled();
    });
  });

  describe("conversation filters", () => {
    const trigger = () => screen.getByRole("button", { name: /^More actions/ });
    const openMenu = () => openMore("Choose what is shown");

    it("reports the kind that was toggled rather than holding the state", () => {
      const { onFilterChange, rerenderWith } = setup({ filters: { tools: true, reasoning: true, steps: false } });
      openMenu();
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ }));
      expect(onFilterChange).toHaveBeenCalledWith("tools", false);

      // The header did not decide anything on its own: it still shows both kinds
      // until its consumer says otherwise.
      expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "true");
      rerenderWith({ filters: { tools: false, reasoning: true, steps: false } });
      expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "false");
    });

    it("says on the closed trigger whether the conversation is filtered", () => {
      const { rerenderWith } = setup({ filters: { tools: true, reasoning: true, steps: false } });
      expect(trigger()).toHaveTextContent(/^$/);

      rerenderWith({ filters: { tools: false, reasoning: true, steps: false } });
      expect(trigger()).toHaveTextContent(/1 hidden/);
      rerenderWith({ filters: { tools: false, reasoning: false, steps: false } });
      expect(trigger()).toHaveTextContent(/2 hidden/);
    });

    it("exposes each entry as a checkbox carrying whether that kind is shown", () => {
      setup({ filters: { tools: true, reasoning: false, steps: false } });
      openMenu();
      expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("menuitemcheckbox", { name: /Reasoning/ })).toHaveAttribute("aria-checked", "false");
    });

    it("closes on an outside click without changing anything", () => {
      const { onFilterChange } = setup();
      openMenu();
      expect(screen.getByRole("menu")).toBeInTheDocument();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(onFilterChange).not.toHaveBeenCalled();
    });

    it("closes on Escape without changing anything", () => {
      const { onFilterChange } = setup();
      openMenu();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(onFilterChange).not.toHaveBeenCalled();
    });
  });

  it("toggles the sidebar", () => {
    const { onToggleSidebar } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(onToggleSidebar).toHaveBeenCalled();
  });

  it("reports the connection state", () => {
    const { rerenderWith } = setup({ connected: true });
    expect(screen.getByTitle("connected")).toBeInTheDocument();
    rerenderWith({ connected: false });
    expect(screen.getByTitle(/disconnected|connecting/i)).toBeInTheDocument();
  });

  describe("the sandbox in Settings", () => {
    const sandbox = { root: "/projects/alpha", allowWrite: false, allowBash: false, projectRoot: "/projects/alpha", rootEditable: true };
    const project = (root: string) => ({ root, name: root.split("/").pop()!, activity: "idle" as const });
    const openSettings = () => fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    it("with several projects open in the standalone app, shows the agent's permissions and no root", () => {
      // SeveralProjectsShowPermissionsOnly
      setup({ workspaceControl: "projects", sandbox, workspaces: [project("/projects/alpha"), project("/projects/beta")] });
      openSettings();
      expect(screen.getByText("Agent permissions")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Browse for sandbox root/ })).not.toBeInTheDocument();
    });

    it("with one project open, keeps the full section", () => {
      // ASingleProjectKeepsTheFullSection
      setup({ workspaceControl: "projects", sandbox, workspaces: [project("/projects/alpha")] });
      openSettings();
      expect(screen.getByRole("button", { name: /Browse for sandbox root/ })).toBeInTheDocument();
    });

    it("in a widget bound to one project, keeps the root even while the server holds others", () => {
      // AWidgetBoundToOneProjectKeepsItsRoot
      setup({ workspaceControl: "none", sandbox, workspaces: [project("/projects/alpha"), project("/projects/beta")] });
      openSettings();
      expect(screen.getByRole("button", { name: /Browse for sandbox root/ })).toBeInTheDocument();
    });
  });
});

const task = (id: string, status: WorkPlan["tasks"][number]["status"], parentId?: string): WorkPlan["tasks"][number] => ({ id, title: id, status, parentId, evidence: [], dependsOn: [], resources: [] });
const plan = (tasks: WorkPlan["tasks"]): WorkPlan => ({ version: 1, id: "p", title: "Ship", updatedAt: "2026-12-12T00:00:00Z", tasks });

describe("Header — more actions", () => {
  // openlore: scenario=EveryIconHasAName spec=components
  it("EveryIconHasAName: each control in the bar has a name, and an icon alone a title", () => {
    const { container } = setup({ onExportConversation: vi.fn(), onToggleTerminal: vi.fn(), terminalOpen: false, workPlan: plan([task("a", "done")]) });
    const controls = [...container.querySelectorAll<HTMLElement>("header button")];
    expect(controls.length).toBeGreaterThanOrEqual(7);
    for (const control of controls) {
      expect(control).toHaveAccessibleName(/[A-Za-z]{3}/);
      if (!control.textContent?.trim()) expect(control, control.outerHTML).toHaveAttribute("title", expect.stringMatching(/\w/));
    }
  });

  // openlore: scenario=SecondaryActionsWaitInOneMenu spec=components
  it("SecondaryActionsWaitInOneMenu: the conversation's less frequent actions, named in full", () => {
    const onExportConversation = vi.fn();
    const { onListTree } = setup({ onExportConversation });
    expect(screen.queryByRole("menu")).toBeNull();
    openMore();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Go back to an earlier point", "Choose what is shown", "Export as HTML", "Change the themeLight"]);
    expect(onListTree).not.toHaveBeenCalled();
    fireEvent.click(entry("Go back to an earlier point"));
    expect(onListTree).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Back to more actions" }));
    fireEvent.click(entry("Export as HTML"));
    expect(onExportConversation).toHaveBeenCalledOnce();
  });

  // openlore: scenario=TheClosedMenuSaysWhatIsHidden spec=components
  it("TheClosedMenuSaysWhatIsHidden: the number of hidden kinds shows on the button and in its name", () => {
    const { rerenderWith } = setup();
    expect(screen.getByRole("button", { name: "More actions" })).toHaveTextContent(/^$/);
    rerenderWith({ filters: { tools: false, reasoning: true, steps: false } });
    expect(screen.getByRole("button", { name: "More actions, 1 hidden in the conversation" })).toHaveTextContent("1 hidden");
  });

  it("says how far an export is, on its entry and on the closed button", () => {
    setup({ onExportConversation: vi.fn(), exportProgress: "3 of 9" });
    expect(screen.getByRole("button", { name: "More actions" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "More actions" })).toHaveAttribute("title", "Exporting: 3 of 9");
    openMore();
    expect(entry("Export as HTML")).toHaveTextContent("3 of 9");
    expect(entry("Export as HTML")).toBeDisabled();
  });

  // openlore: scenario=MoreActionsFromTheKeyboard spec=components
  it("MoreActionsFromTheKeyboard: arrows move, Escape closes and hands the focus back", () => {
    setup();
    openMore();
    expect(entry("Go back to an earlier point")).toHaveFocus();
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    press("ArrowDown");
    expect(entry("Choose what is shown")).toHaveFocus();
    press("End");
    expect(entry("Change the theme")).toHaveFocus();
    press("ArrowDown");
    expect(entry("Go back to an earlier point")).toHaveFocus();
    press("ArrowUp");
    expect(entry("Change the theme")).toHaveFocus();
    press("Home");
    expect(entry("Go back to an earlier point")).toHaveFocus();
    press("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toHaveFocus();
  });

  it("leaves the commits to the menu on the narrowest bar, where the branch has no room", () => {
    const git = { gitAvailable: true, gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: {} } };
    const { onFetchGitLog } = setup(git as Partial<Props>);
    openMore("Browse commits");
    expect(onFetchGitLog).toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("button", { name: "Back to more actions" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Back to more actions" })).toBeNull();
  });
});

describe("Header — plan", () => {
  // openlore: scenario="Toggle the panel from the header" spec=work-plan
  it("Toggle the panel from the header: the button carries the progress, and whether the panel is open", () => {
    const { onTogglePlan, rerenderWith } = setup();
    const button = () => screen.getByRole("button", { name: /^Plan/ });
    expect(button()).toHaveAccessibleName("Plan");
    fireEvent.click(button());
    expect(onTogglePlan).toHaveBeenCalledOnce();
    rerenderWith({ workPlan: plan([task("a", "done"), task("b", "todo")]), planOpen: true });
    expect(button()).toHaveAccessibleName("Plan, 1 of 2 done");
    expect(button()).toHaveTextContent("Plan 1/2");
    expect(button()).toHaveAttribute("aria-pressed", "true");
  });

  // openlore: scenario="Review readiness shows on the plan" spec=workspace-outcome
  it("Review readiness shows on the plan: in the button's name, with or without a plan", () => {
    const { rerenderWith } = setup({ workspace: { root: "/work", name: "work", activity: "ready-for-review", needsAttention: true } });
    expect(screen.getByRole("button", { name: "Plan, ready for review" })).toBeInTheDocument();
    rerenderWith({ workPlan: plan([task("a", "done")]) });
    expect(screen.getByRole("button", { name: "Plan, 1 of 1 done, ready for review" })).toBeInTheDocument();
  });

  // openlore: scenario="Preview a collapsed plan" spec=work-plan
  it("Preview a collapsed plan: its first tasks on hover, gone on Escape, on click and while the panel is open", () => {
    const tasks = [task("parent", "in_progress"), task("child", "done", "parent"), ...Array.from({ length: 8 }, (_, index) => task(`more ${index}`, "todo"))];
    const { rerenderWith } = setup({ workPlan: plan(tasks) });
    const button = screen.getByRole("button", { name: /^Plan/ });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(button.parentElement!);
    const preview = screen.getByRole("tooltip");
    expect(button).toHaveAttribute("aria-describedby", preview.id);
    expect(within(preview).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["☐parent", "☑child", ...Array.from({ length: 6 }, (_, index) => `☐more ${index}`)]);
    expect(preview).toHaveTextContent("+2 more");
    expect(within(preview).getByLabelText("Done")).toHaveTextContent("☑");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseLeave(button.parentElement!);
    fireEvent.mouseEnter(button.parentElement!);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(button.parentElement!);
    rerenderWith({ planOpen: true });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
