import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import type { SessionSummary } from "@pi-outpost/shared";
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
    onToggleOutcome: vi.fn(),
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
    outcomeOpen: false,
    filters: { tools: true, reasoning: true },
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

const openSessions = () => fireEvent.click(screen.getByRole("button", { name: "sessions" }));
const searchBox = () => screen.getByRole("searchbox", { name: "Search sessions" });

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
      expect(controls.length).toBeGreaterThanOrEqual(12);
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
      fireEvent.click(screen.getByRole("button", { name: "Theme: System" }));
      expect(screen.getByRole("menuitemradio", { name: "System" })).toHaveAttribute("aria-checked", "true");
      fireEvent.click(screen.getByRole("menuitemradio", { name: "System" }));
      expect(onSetTheme).toHaveBeenCalledWith("system");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("offers the theme toggle only when branding allows it", () => {
      const { rerenderWith, onToggleTheme } = setup({ theme: "light" });
      fireEvent.click(screen.getByRole("button", { name: "Theme: Light" }));
      fireEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));
      expect(onToggleTheme).toHaveBeenCalled();
      rerenderWith({ showThemeToggle: false });
      expect(screen.queryByRole("button", { name: /Theme:/ })).not.toBeInTheDocument();
    });

    it("names the theme control after the current preference", () => {
      setup({ theme: "dark" });
      expect(screen.getByRole("button", { name: "Theme: Dark" })).toBeInTheDocument();
    });

    it("shows the branch chip only when git is available", () => {
      const { rerenderWith } = setup({ gitAvailable: false });
      expect(screen.queryByRole("button", { name: /⎇/ })).not.toBeInTheDocument();
      rerenderWith({ gitAvailable: true, gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: {} } });
      expect(screen.getByRole("button", { name: /main/ })).toBeInTheDocument();
    });

    it("starts a new session", () => {
      const { onNewSession } = setup();
      fireEvent.click(screen.getByRole("button", { name: /new/ }));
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
    const trigger = () => screen.getByRole("button", { name: /^Filter/ });
    const openMenu = () => fireEvent.click(trigger());

    it("reports the kind that was toggled rather than holding the state", () => {
      const { onFilterChange, rerenderWith } = setup({ filters: { tools: true, reasoning: true } });
      openMenu();
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ }));
      expect(onFilterChange).toHaveBeenCalledWith("tools", false);

      // The header did not decide anything on its own: it still shows both kinds
      // until its consumer says otherwise.
      expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "true");
      rerenderWith({ filters: { tools: false, reasoning: true } });
      expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "false");
    });

    it("says on the closed trigger whether the conversation is filtered", () => {
      const { rerenderWith } = setup({ filters: { tools: true, reasoning: true } });
      expect(trigger()).toHaveTextContent(/^Filter$/);

      rerenderWith({ filters: { tools: false, reasoning: true } });
      expect(trigger()).toHaveTextContent(/1 hidden/);
      rerenderWith({ filters: { tools: false, reasoning: false } });
      expect(trigger()).toHaveTextContent(/2 hidden/);
    });

    it("exposes each entry as a checkbox carrying whether that kind is shown", () => {
      setup({ filters: { tools: true, reasoning: false } });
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
    fireEvent.click(screen.getByRole("button", { name: /files/ }));
    expect(onToggleSidebar).toHaveBeenCalled();
  });

  it("keeps Outcome available and emphasizes review readiness", () => {
    const { onToggleOutcome, rerenderWith } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Outcome" }));
    expect(onToggleOutcome).toHaveBeenCalled();
    rerenderWith({ workspace: { root: "/work", name: "work", activity: "ready-for-review", needsAttention: true } });
    expect(screen.getByRole("button", { name: /Outcome/ })).toHaveTextContent("•");
  });

  it("reports the connection state", () => {
    const { rerenderWith } = setup({ connected: true });
    expect(screen.getByTitle("connected")).toBeInTheDocument();
    rerenderWith({ connected: false });
    expect(screen.getByTitle(/disconnected|connecting/i)).toBeInTheDocument();
  });

  it("keeps the tree menu out of the way until asked", () => {
    const { onListTree } = setup();
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "tree" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tree" }));
    expect(onListTree).toHaveBeenCalled();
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

// jsdom applies no media query: these check the classes that put the secondary
// controls behind ⋯ below lg (sessions below sm), and that ⋯ lifts them.
describe("Header — controls behind ⋯ on narrow screens", () => {
  const wrapperOf = (element: HTMLElement) => element.closest("span.contents") as HTMLElement;

  it("keeps the secondary controls behind ⋯ until it is opened, then shows them", () => {
    setup();
    const more = screen.getByRole("button", { name: "More controls" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveClass("lg:hidden");
    const outcome = screen.getByRole("button", { name: /Outcome/ });
    const sessions = screen.getByRole("button", { name: "sessions" });
    expect(wrapperOf(outcome)).toHaveClass("max-lg:hidden");
    expect(wrapperOf(sessions)).toHaveClass("max-sm:hidden");
    // The primary controls are never behind it.
    expect(screen.getByRole("button", { name: /\+ new/ }).closest("span.contents")).toBeNull();

    fireEvent.click(more);

    expect(screen.getByRole("button", { name: "Fewer controls" })).toHaveAttribute("aria-expanded", "true");
    expect(wrapperOf(outcome)).not.toHaveClass("max-lg:hidden");
    expect(wrapperOf(sessions)).not.toHaveClass("max-sm:hidden");
  });
});
